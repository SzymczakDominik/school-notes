"""Backend aplikacji: Cloud Run + Vertex AI (Gemini). Frontend wywołuje wyłącznie to API."""
import base64
import json
import logging
import os
import time
from collections import defaultdict, deque

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from auth import require_owner
from prompts import build_finalize_system, build_system_instruction, build_user_intro
from schemas import FinalizeIn, FinalizeOut, ProcessIn, ProcessOut

log = logging.getLogger("trycho")
logging.basicConfig(level=logging.INFO)

MAX_PAGES = int(os.getenv("MAX_PAGES_PER_REQUEST", "6"))
MAX_BYTES_PER_PAGE = int(os.getenv("MAX_BYTES_PER_PAGE", str(6 * 1024 * 1024)))
RATE_PER_MIN = int(os.getenv("RATE_PER_MIN", "20"))
ALLOWED_MIME = {"image/jpeg", "image/png", "image/webp"}

app = FastAPI(title="Uczelnia Domi — API notatek", docs_url=None, redoc_url=None, openapi_url=None)

origins = [o.strip() for o in os.getenv("ALLOWED_ORIGINS", "").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,  # np. https://nazwa.github.io (bez ścieżki repozytorium)
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["authorization", "content-type"],
    max_age=3600,
)

_hits: dict[str, deque] = defaultdict(deque)


def _rate_limit(user: str):
    now = time.time()
    q = _hits[user]
    while q and now - q[0] > 60:
        q.popleft()
    if len(q) >= RATE_PER_MIN:
        raise HTTPException(429, "Zbyt wiele żądań. Spróbuj ponownie za chwilę.")
    q.append(now)


@app.get("/health")
def healthz():
    return {"ok": True, "mock": os.getenv("MOCK_AI") == "1"}


@app.get("/api/me")
def me(user: str = Depends(require_owner)):
    return {"email": user}


def _mock(body: ProcessIn) -> ProcessOut:
    pages = [
        {"page": p.n, "transcription": f"## Strona {p.n}\n\n[MOCK] Transkrypcja strony {p.n}. Witamina D3 — 2000 IU/dobę [do weryfikacji]."}
        for p in body.pages
    ]
    first = body.pages[0].n
    note = (
        f"## {body.title or 'Notatka testowa'}\n\n"
        "**Witamina D** wspiera cykl wzrostu włosa (str. %d).\n\n"
        "{{fig:f1}}\n\nRys. (str. %d): schemat testowy\n\n"
        "| Witamina | Rola | Źródła |\n|---|---|---|\n| D3 | receptor VDR w mieszku | tran, ryby |\n| B7 | biotyna | żółtko |\n\n"
        "> **Uzupełnienie AI:** VDR — receptor witaminy D.\n" % (first, first)
    )
    return ProcessOut.model_validate(
        {
            "title": body.title or "Notatka testowa",
            "pages": pages,
            "note_markdown": note,
            "figures": [
                {"id": "f1", "page": first, "caption": "schemat testowy", "ymin": 100, "xmin": 100, "ymax": 600, "xmax": 900}
            ],
            "to_verify": [{"page": first, "fragment": "2000 IU/dobę", "reason": "[MOCK] weryfikacja dawki"}],
        }
    )


_client = None


def _vertex():
    global _client
    if _client is None:
        from google import genai

        # Opcjonalnie: klucz Gemini API (z Secret Managera) zamiast Vertex AI — gdy rozliczenia Vertex są ograniczone.
        if os.getenv("GEMINI_API_KEY"):
            _client = genai.Client(api_key=os.environ["GEMINI_API_KEY"])
            return _client
        _client = genai.Client(
            vertexai=True,
            project=os.environ["GOOGLE_CLOUD_PROJECT"],
            location=os.getenv("VERTEX_LOCATION", "global"),
        )
    return _client


def _call_gemini(body: ProcessIn) -> ProcessOut:
    from google.genai import types

    contents: list = [build_user_intro(body.subject, body.title, body.chunk_index, body.chunk_total, body.previous_headings, body.lecture_date)]
    for p in body.pages:
        contents.append(f"Strona {p.n}:")
        contents.append(types.Part.from_bytes(data=base64.b64decode(p.data), mime_type=p.mime))
    cfg = types.GenerateContentConfig(
        system_instruction=build_system_instruction(),
        response_mime_type="application/json",
        response_schema=ProcessOut,
        temperature=0.2,
        max_output_tokens=int(os.getenv("MAX_OUTPUT_TOKENS", "32768")),
    )
    # Lista modeli po przecinku: gdy pierwszy zwróci 404 (wycofany/niedostępny w regionie), próbujemy kolejny.
    models = [m.strip() for m in os.getenv("GEMINI_MODEL", "gemini-3.5-flash,gemini-3.8-flash").split(",") if m.strip()]
    model_idx = 0
    model = models[0]
    last = None
    for attempt in range(6 + 2 * len(models)):
        try:
            model = models[model_idx]
            resp = _vertex().models.generate_content(model=model, contents=contents, config=cfg)
            data = json.loads(resp.text)
            return ProcessOut.model_validate(data)
        except Exception as e:  # 429/503/niepoprawny JSON -> ponów z opóźnieniem
            last = e
            ecode = getattr(e, "code", None)
            if ecode in (403, 404) and len(models) > 1 and not (ecode == 404 and attempt + 1 >= 2 * len(models)):
                # odmowa/brak modelu: przełącz na kolejny z listy (cyklicznie 3.5 <-> 3.8), z krótką przerwą
                model_idx = (model_idx + 1) % len(models)
                log.warning("Model %s odrzucony (%s), próbuję %s", model, ecode, models[model_idx])
                if attempt >= len(models):
                    time.sleep(min(2 * (attempt - len(models) + 1), 10))
                continue
            log.warning("Vertex AI próba %d nieudana: %s: %s", attempt + 1, type(e).__name__, str(e)[:800])
            code = getattr(e, "code", None)
            if code in (400, 401, 404):  # błędy konfiguracji/modelu — ponawianie nic nie da
                break
            # 403 (np. sporadyczna odmowa rozliczeń): ponów kilka razy z opóźnieniem
            time.sleep(2 * (attempt + 1))
    model = models[model_idx]
    msg = str(last)[:300].replace("\n", " ")
    raise HTTPException(502, f"Vertex AI: {type(last).__name__} — {msg} (model: {model}, region: {os.getenv('VERTEX_LOCATION', 'europe-west4')}).")


@app.post("/api/process", response_model=ProcessOut)
def process(body: ProcessIn, request: Request, user: str = Depends(require_owner)):
    _rate_limit(user)
    if not body.pages:
        raise HTTPException(400, "Brak stron do przetworzenia.")
    if len(body.pages) > MAX_PAGES:
        raise HTTPException(413, f"Maksymalnie {MAX_PAGES} stron w jednym żądaniu.")
    for p in body.pages:
        if p.mime not in ALLOWED_MIME:
            raise HTTPException(415, f"Nieobsługiwany typ obrazu: {p.mime}")
        if len(p.data) * 3 // 4 > MAX_BYTES_PER_PAGE:
            raise HTTPException(413, f"Strona {p.n} jest zbyt duża.")
    log.info("process: %d stron (chunk %d/%d)", len(body.pages), body.chunk_index + 1, body.chunk_total)
    if os.getenv("MOCK_AI") == "1" and not os.getenv("K_SERVICE"):
        return _mock(body)
    return _call_gemini(body)


@app.post("/api/finalize", response_model=FinalizeOut)
def finalize(body: FinalizeIn, user: str = Depends(require_owner)):
    """Tekstowe podsumowanie całej notatki: tabela wartości do zapamiętania i lista rzeczy do sprawdzenia."""
    _rate_limit(user)
    if os.getenv("MOCK_AI") == "1" and not os.getenv("K_SERVICE"):
        return FinalizeOut(
            values_markdown="## Wartości do zapamiętania\n\n| Temat | Wartość |\n|---|---|\n| Witamina D3 | 2000 IU/dobę [do weryfikacji] |",
            check_markdown="## Do sprawdzenia na oryginale\n\nstr. 1: dawka witaminy D3 [MOCK].",
        )
    from google.genai import types

    verify = "\n".join(f"- str. {v.page}: {v.fragment} ({v.reason})" for v in body.to_verify) or "(brak)"
    contents = f"NOTATKA:\n{body.note_markdown}\n\nFRAGMENTY DO WERYFIKACJI:\n{verify}"
    cfg = types.GenerateContentConfig(
        system_instruction=build_finalize_system(),
        response_mime_type="application/json",
        response_schema=FinalizeOut,
        temperature=0.1,
        max_output_tokens=8192,
    )
    models = [m.strip() for m in os.getenv("GEMINI_MODEL", "gemini-3.5-flash,gemini-3.8-flash").split(",") if m.strip()]
    last = None
    for model in models:
        try:
            resp = _vertex().models.generate_content(model=model, contents=contents, config=cfg)
            return FinalizeOut.model_validate(json.loads(resp.text))
        except Exception as e:
            last = e
            log.warning("finalize: %s nieudane: %s: %s", model, type(e).__name__, str(e)[:500])
    raise HTTPException(502, f"Vertex AI: {type(last).__name__} — {str(last)[:300]}")
