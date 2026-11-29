// Komunikacja z backendem (Cloud Run). Frontend NIE ma żadnych kluczy Vertex AI — tylko token logowania Google.
import { blobToBase64 } from "./imaging.js";

const cfg = () => window.APP_CONFIG || {};
const TOKEN_KEY = "trycho.idtoken";

export const apiConfigured = () => !!cfg().API_URL;

function decodeJwt(t) {
  try {
    const p = t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(decodeURIComponent(escape(atob(p))));
  } catch (_) { return null; }
}

function cachedToken() {
  try {
    const t = localStorage.getItem(TOKEN_KEY);
    const d = t && decodeJwt(t);
    if (d && d.exp * 1000 > Date.now() + 60000) return t;
  } catch (_) {}
  return null;
}

let gsiPromise;
function loadGsi() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!gsiPromise) {
    gsiPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.onload = resolve;
      s.onerror = () => { gsiPromise = null; reject(new Error("Nie udało się załadować logowania Google (brak internetu?).")); };
      document.head.appendChild(s);
    });
  }
  return gsiPromise;
}

// mountButton(el) – UI renderuje kontener, do którego Google wstawia przycisk
export async function signIn(mountButton) {
  await loadGsi();
  return new Promise((resolve, reject) => {
    google.accounts.id.initialize({
      client_id: cfg().GOOGLE_CLIENT_ID,
      callback: (resp) => {
        try { localStorage.setItem(TOKEN_KEY, resp.credential); } catch (_) {}
        resolve(resp.credential);
      },
      auto_select: true,
      cancel_on_tap_outside: false,
      use_fedcm_for_prompt: true,
    });
    const host = mountButton();
    google.accounts.id.renderButton(host, { theme: "outline", size: "large", text: "signin_with", locale: "pl", width: 280 });
    google.accounts.id.prompt();
    host.addEventListener("trycho-cancel", () => reject(new Error("Anulowano logowanie.")), { once: true });
  });
}

export function signedInEmail() {
  const t = cachedToken();
  return t ? decodeJwt(t)?.email : null;
}
export function signOut() { try { localStorage.removeItem(TOKEN_KEY); } catch (_) {} }

export async function getToken(mountButton) {
  if (cfg().DEV_AUTH) return null;
  return cachedToken() || signIn(mountButton);
}

export class ApiError extends Error {
  constructor(msg, status) { super(msg); this.status = status; }
}

async function post(path, body, token) {
  let res;
  try {
    res = await fetch(cfg().API_URL.replace(/\/$/, "") + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
      body: JSON.stringify(body),
    });
  } catch (_) {
    throw new ApiError("Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.", 0);
  }
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json()).detail || ""; } catch (_) {}
    if (res.status === 401) { signOut(); throw new ApiError("Sesja wygasła — zaloguj się ponownie. " + detail, 401); }
    if (res.status === 403) throw new ApiError("To konto nie ma dostępu do aplikacji. " + detail, 403);
    throw new ApiError(detail || `Błąd serwera (${res.status}).`, res.status);
  }
  return res.json();
}

const lectureLabel = (n) => (n.lectureDate ? n.lectureDate.split('-').reverse().join('.') : '');
const CHUNK = 4; // stron w jednym żądaniu

export function planChunks(materials) {
  const chunks = [];
  for (let i = 0; i < materials.length; i += CHUNK) chunks.push(materials.slice(i, i + CHUNK).map((m, j) => ({ id: m.id, n: i + j + 1 })));
  return chunks;
}

export const signature = (materials) => materials.map((m) => m.id + ":" + m.w + "x" + m.h).join("|");

// Przetwarza fragmenty po kolei; ukończone fragmenty są zapamiętane, więc ponowienie wznawia od błędnego.
// note.gen = {sig, chunks:[{ids:[{id,n}], status, result, error}]}
export async function generate(note, materials, subject, { getToken: gt, onUpdate, save }) {
  const sig = signature(materials);
  if (!note.gen || note.gen.sig !== sig) {
    note.gen = { sig, chunks: planChunks(materials).map((ids) => ({ ids, status: "pending" })) };
  }
  const byId = new Map(materials.map((m) => [m.id, m]));
  const token = await gt();
  for (let ci = 0; ci < note.gen.chunks.length; ci++) {
    const ch = note.gen.chunks[ci];
    if (ch.status === "done") continue;
    ch.status = "running"; ch.error = null;
    onUpdate(note.gen);
    const headings = note.gen.chunks.slice(0, ci).flatMap((c) => (c.result?.note_markdown || "").split("\n").filter((l) => /^#{1,3}\s/.test(l)).map((l) => l.replace(/^#+\s*/, "")));
    try {
      const pages = [];
      for (const { id, n } of ch.ids) pages.push({ n, mime: "image/jpeg", data: await blobToBase64(byId.get(id).blob) });
      let tk = token;
      const payload = () => ({
        subject, title: note.titleSet ? note.title : "", pages,
        previous_headings: headings.slice(-40), chunk_index: ci, chunk_total: note.gen.chunks.length, lecture_date: lectureLabel(note),
      });
      const MAX_TRIES = 12;
      for (let attempt = 1; ; attempt++) {
        try {
          try { ch.result = await post("/api/process", payload(), tk); }
          catch (e) { if (e.status === 401) { tk = await gt(); ch.result = await post("/api/process", payload(), tk); } else throw e; }
          ch.retry = 0;
          break;
        } catch (e) {
          const fatal = e.status === 400 || e.status === 401 || e.status === 413 || e.status === 404 || navigator.onLine === false || attempt >= MAX_TRIES;
          if (fatal) throw e;
          // sporadyczne błędy (403/429/5xx/sieć): ponawiaj automatycznie z rosnącym opóźnieniem
          ch.retry = attempt; ch.error = null; ch.lastError = e.message;
          onUpdate(note.gen);
          const quota = /403|PERMISSION_DENIED|billing|429|RESOURCE_EXHAUSTED/i.test(e.message || "");
          await new Promise((r) => setTimeout(r, quota ? Math.min(20000 * attempt, 90000) : Math.min(4000 * attempt, 30000)));
        }
      }
      ch.status = "done";
    } catch (e) {
      ch.status = "error"; ch.error = e.message;
      await save(); onUpdate(note.gen);
      throw e;
    }
    await save();
    onUpdate(note.gen);
    if (ci < note.gen.chunks.length - 1) await new Promise((r) => setTimeout(r, 6000)); // odstęp między fragmentami (limity konta próbnego)
  }
  return mergeResults(note);
}

// Scala wyniki fragmentów w jedną notatkę. Identyfikatory ilustracji dostają prefiks fragmentu.
export function mergeResults(note) {
  const pageToMat = {};
  note.gen.chunks.forEach((c) => c.ids.forEach(({ id, n }) => (pageToMat[n] = id)));
  const body = [], pages = [], figures = [], toVerify = [];
  let title = "";
  note.gen.chunks.forEach((c, ci) => {
    const r = c.result;
    if (!r) return;
    if (!title) title = r.title;
    const pref = (id) => `c${ci}.${id}`;
    body.push((r.note_markdown || "").replace(/\{\{fig:([\w.\-]+)\}\}/g, (_, id) => `{{fig:${pref(id)}}}`).trim());
    (r.pages || []).forEach((p) => pages.push({ page: p.page, materialId: pageToMat[p.page], transcription: p.transcription }));
    (r.figures || []).forEach((f) => {
      const x = Math.max(0, Math.min(1, f.xmin / 1000)), y = Math.max(0, Math.min(1, f.ymin / 1000));
      const x2 = Math.max(x + 0.02, Math.min(1, f.xmax / 1000)), y2 = Math.max(y + 0.02, Math.min(1, f.ymax / 1000));
      figures.push({ id: pref(f.id), page: f.page, materialId: pageToMat[f.page], rect: { x, y, w: Math.min(1 - x, x2 - x), h: Math.min(1 - y, y2 - y) }, caption: f.caption, ai: true });
    });
    (r.to_verify || []).forEach((v) => toVerify.push(v));
  });
  pages.sort((a, b) => a.page - b.page);
  return { title, body: body.join("\n\n"), pages, figures, toVerify };
}


// Dopisuje na końcu notatki tabelę „Wartości do zapamiętania” i „Do sprawdzenia na oryginale”.
export async function finalizeNote(merged, getTokenFn) {
  const token = await getTokenFn();
  const out = await post("/api/finalize", { note_markdown: merged.body, to_verify: merged.toVerify || [] }, token);
  const extra = [out.values_markdown, out.check_markdown].map((x) => (x || "").trim()).filter(Boolean);
  return extra.length ? merged.body + "\n\n" + extra.join("\n\n") : merged.body;
}
