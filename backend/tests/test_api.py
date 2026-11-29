import base64
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ["MOCK_AI"] = "1"
os.environ["ALLOWED_EMAIL"] = "Owner@Example.com"
os.environ["GOOGLE_CLIENT_ID"] = "cid"
os.environ.pop("K_SERVICE", None)
os.environ.pop("DEV_AUTH", None)

import auth  # noqa: E402
import main  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

client = TestClient(main.app)
PNG = base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 50).decode()
BODY = {"subject": "Dieta", "title": "Test", "pages": [{"n": 1, "mime": "image/png", "data": PNG}]}


def fake_verify(email, verified=True):
    def _v(token, req, cid):
        assert cid == "cid"
        return {"email": email, "email_verified": verified}
    return _v


def test_no_token_401():
    assert client.post("/api/process", json=BODY).status_code == 401


def test_bad_token_401(monkeypatch):
    def boom(*a, **k):
        raise ValueError("bad")
    monkeypatch.setattr(auth.id_token, "verify_oauth2_token", boom)
    r = client.post("/api/process", json=BODY, headers={"Authorization": "Bearer x"})
    assert r.status_code == 401


def test_other_account_403(monkeypatch):
    monkeypatch.setattr(auth.id_token, "verify_oauth2_token", fake_verify("intruder@example.com"))
    r = client.post("/api/process", json=BODY, headers={"Authorization": "Bearer x"})
    assert r.status_code == 403


def test_unverified_email_403(monkeypatch):
    monkeypatch.setattr(auth.id_token, "verify_oauth2_token", fake_verify("owner@example.com", False))
    r = client.post("/api/process", json=BODY, headers={"Authorization": "Bearer x"})
    assert r.status_code == 403


def test_owner_ok_and_schema(monkeypatch):
    monkeypatch.setattr(auth.id_token, "verify_oauth2_token", fake_verify("owner@example.com"))
    main._hits.clear()
    r = client.post("/api/process", json=BODY, headers={"Authorization": "Bearer x"})
    assert r.status_code == 200
    d = r.json()
    assert d["pages"][0]["page"] == 1 and "{{fig:f1}}" in d["note_markdown"] and d["figures"][0]["id"] == "f1"


def test_limits(monkeypatch):
    monkeypatch.setattr(auth.id_token, "verify_oauth2_token", fake_verify("owner@example.com"))
    main._hits.clear()
    h = {"Authorization": "Bearer x"}
    many = {**BODY, "pages": [{"n": i + 1, "mime": "image/png", "data": PNG} for i in range(main.MAX_PAGES + 1)]}
    assert client.post("/api/process", json=many, headers=h).status_code == 413
    bad = {**BODY, "pages": [{"n": 1, "mime": "application/pdf", "data": PNG}]}
    assert client.post("/api/process", json=bad, headers=h).status_code == 415


def test_dev_auth_disabled_on_cloud_run(monkeypatch):
    monkeypatch.setenv("DEV_AUTH", "1")
    monkeypatch.setenv("K_SERVICE", "x")
    assert client.post("/api/process", json=BODY).status_code == 401


def test_prompt_contains_context():
    import prompts
    s = prompts.build_system_instruction()
    assert "Uzupełnienie AI" in s and "[do weryfikacji]" in s


def test_model_fallback_on_404(monkeypatch):
    import types as _t, json as _j
    monkeypatch.setenv("MOCK_AI", "0")
    monkeypatch.setenv("GEMINI_MODEL", "old-model,new-model")
    monkeypatch.setattr(main.time, "sleep", lambda s: None)
    calls = []

    class NotFound(Exception):
        code = 404

    class Models:
        def generate_content(self, model, contents, config):
            calls.append(model)
            if model == "old-model":
                raise NotFound("404")
            return _t.SimpleNamespace(text=_j.dumps({"title": "t", "pages": [{"page": 1, "transcription": "x"}], "note_markdown": "n", "figures": [], "to_verify": []}))

    monkeypatch.setattr(main, "_vertex", lambda: _t.SimpleNamespace(models=Models()))
    monkeypatch.setattr(auth.id_token, "verify_oauth2_token", fake_verify("owner@example.com"))
    main._hits.clear()
    r = client.post("/api/process", json=BODY, headers={"Authorization": "Bearer x"})
    assert r.status_code == 200 and calls == ["old-model", "new-model"]
