import * as db from "./db.js";
import { renderDom } from "./md.js";
import { imageFileToMaterial, rotateMaterial, importPdf, cropBlob, rotateRect90 } from "./imaging.js";
import * as api from "./api.js";
import { buildPdf } from "./pdfexport.js";
import { exportBundle, importBundle } from "./transfer.js";
import { mountEditor } from "./editor.js";
import { openViewer } from "./viewer.js";
import { extractPdfMarkdown } from "./pdftext.js";

const app = document.getElementById("app");
const layer = document.getElementById("layer");

/* ---------- pomocnicze ---------- */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else if (v === true) el.setAttribute(k, "");
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
}
const pl = (n, one, few, many) => (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many);
const fmtDate = (t) => new Date(t).toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" });
const lectureOf = (n) => n.lectureDate || db.todayStr();
const fmtLecture = (str) => { const [y, m, d] = str.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("pl-PL", { day: "numeric", month: "long", year: "numeric" }); };
const online = () => navigator.onLine !== false;

let toastTimer;
function toast(msg, ms = 2600) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

const urls = new Map();
let routeUrls = [];
function urlFor(blob, key) {
  if (key && urls.has(key)) return urls.get(key);
  const u = URL.createObjectURL(blob);
  routeUrls.push(u);
  if (key) urls.set(key, u);
  return u;
}
function clearUrls() { routeUrls.forEach((u) => URL.revokeObjectURL(u)); routeUrls = []; urls.clear(); }

function openSheet(build) {
  const close = () => { backdrop.remove(); };
  const sheet = h("div", { class: "sheet", role: "dialog", "aria-modal": "true" });
  const backdrop = h("div", { class: "backdrop", onclick: (e) => e.target === backdrop && close() }, sheet);
  const nativeAppend = sheet.append.bind(sheet);
  sheet.append = (...kids) => nativeAppend(...kids.flat().filter((k) => k != null && k !== false)); // bez „null" w treści okna
  build(sheet, close);
  layer.appendChild(backdrop);
  return close;
}
function confirmSheet({ title, text, ok = "OK", danger = false }) {
  return new Promise((resolve) => {
    openSheet((s, close) => {
      s.append(h("h3", {}, title), text ? h("p", {}, text) : null,
        h("div", { class: "btns" },
          h("button", { class: "btn" + (danger ? " danger" : ""), onclick: () => { close(); resolve(true); } }, ok),
          h("button", { class: "btn sec", onclick: () => { close(); resolve(false); } }, "Anuluj")));
    });
  });
}
function promptSheet({ title, text, value = "", ok = "Zapisz", placeholder = "" }) {
  return new Promise((resolve) => {
    openSheet((s, close) => {
      const inp = h("input", { class: "field", value, placeholder, enterkeyhint: "done", autocomplete: "off" });
      const done = () => { const v = inp.value.trim(); if (!v) return; close(); resolve(v); };
      inp.addEventListener("keydown", (e) => e.key === "Enter" && done());
      s.append(h("h3", {}, title), text ? h("p", {}, text) : null, inp,
        h("div", { class: "btns" }, h("button", { class: "btn", onclick: done }, ok), h("button", { class: "btn sec", onclick: () => { close(); resolve(null); } }, "Anuluj")));
      setTimeout(() => { inp.focus(); inp.select(); }, 60);
    });
  });
}
function actionSheet(title, actions) {
  openSheet((s, close) => {
    s.append(h("h3", {}, title), h("div", { class: "btns" },
      ...actions.map((a) => h("button", { class: "btn " + (a.danger ? "danger" : "sec"), onclick: () => { close(); a.run(); } }, a.label)),
      h("button", { class: "btn sec", onclick: close }, "Zamknij")));
  });
}

async function offerFile(file, title, hint) {
  const link = URL.createObjectURL(file);
  routeUrls.push(link);
  openSheet((s, close) => s.append(h("h3", {}, title), h("p", {}, `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB. ${hint}`),
    h("div", { class: "btns" },
      h("button", { class: "btn", id: "file-share", onclick: async () => {
        try {
          if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: file.name });
          else { const a = h("a", { href: link, download: file.name }); document.body.appendChild(a); a.click(); a.remove(); }
        } catch (e) { if (e.name !== "AbortError") toast("Nie udało się udostępnić: " + e.message); }
      } }, "Zapisz / wyślij (AirDrop, Pliki)"),
      h("a", { class: "btn sec", id: "file-download", href: link, download: file.name, style: "text-decoration:none" }, "Pobierz plik"),
      h("button", { class: "btn sec", onclick: close }, "Zamknij"))));
}
async function runExport(subject, notes, label) {
  const stop = openSheet((s) => s.append(h("h3", {}, "Przygotowuję plik…"), h("div", { class: "progress" }, h("i", { style: "width:60%" }))));
  try {
    const b = await exportBundle(subject, notes, label);
    stop();
    await offerFile(b.file, "Plik gotowy ✓", "Na drugim urządzeniu otwórz aplikację i użyj „Importuj z pliku” na ekranie głównym.");
  } catch (e) { stop(); console.error(e); toast("Eksport nie powiódł się: " + e.message, 5000); }
}
function importPicker(onDone) {
  const input = h("input", { type: "file", accept: ".json,application/json,.trycho.json", style: "display:none", id: "in-import" });
  input.addEventListener("change", async () => {
    const f = input.files[0]; input.remove();
    if (!f) return;
    const stop = openSheet((s) => s.append(h("h3", {}, "Importuję…"), h("div", { class: "progress" }, h("i", { style: "width:60%" }))));
    try {
      const r = await importBundle(f);
      stop();
      toast(`Zaimportowano ${r.added} ${pl(r.added, "notatkę", "notatki", "notatek")} do „${r.subjectName}”` + (r.copies ? ` (${r.copies} jako kopie)` : ""), 4500);
      onDone(r);
    } catch (e) { stop(); toast(e.message, 5000); }
  });
  document.body.appendChild(input);
  input.click();
}

function pdfEditPicker(subjectId) {
  const input = h("input", { type: "file", accept: "application/pdf,.pdf", style: "display:none", id: "in-pdf-edit" });
  input.addEventListener("change", async () => {
    const file = input.files[0]; input.remove();
    if (!file) return;
    const status = h("p", {}, "Wczytuję…");
    const stop = openSheet((s) => s.append(h("h3", {}, "Wczytuję PDF do edycji"), status, h("div", { class: "progress" }, h("i", { id: "pdfedit-bar", style: "width:5%" }))));
    try {
      const note = await db.createNote(subjectId);
      const idsByPage = [];
      const total = await importPdf(file, async (out) => { const m = await db.addMaterial(note.id, out); idsByPage.push(m.id); }, (i, n) => { status.textContent = `Strona ${i} z ${n}…`; const b = document.getElementById("pdfedit-bar"); if (b) b.style.width = Math.round((i / n) * 50) + "%"; });
      const ex = await extractPdfMarkdown(file, (i, n) => { status.textContent = `Odczytuję tekst: strona ${i} z ${n}…`; const b = document.getElementById("pdfedit-bar"); if (b) b.style.width = 50 + Math.round((i / n) * 50) + "%"; });
      const parts = [], figures = [];
      ex.pages.forEach((p, i) => {
        if (p.text) parts.push(p.text);
        if (p.chars < 40 && idsByPage[i]) { // strona bez tekstu (skan/grafika): wstaw ją jako ilustrację
          const fid = "p" + (i + 1);
          figures.push({ id: fid, materialId: idsByPage[i], page: i + 1, rect: { x: 0, y: 0, w: 1, h: 1 }, caption: "", ai: false });
          parts.push(`{{fig:${fid}|90}}\n\nRys. (str. ${i + 1})`);
        }
      });
      note.title = ex.title || file.name.replace(/\.pdf$/i, "") || "Importowany PDF"; note.titleSet = true;
      note.body = parts.join("\n\n") + "\n"; note.figures = figures; note.status = "ready"; note.edited = true; note.font = "serif";
      await db.saveNote(note);
      stop(); editing = true; rawMode = false; noteTab = "note";
      toast(`Wczytano ${total} ${pl(total, "stronę", "strony", "stron")}. Możesz edytować.`);
      go("#/n/" + note.id);
    } catch (e) { console.error(e); stop(); toast("Nie udało się wczytać PDF: " + e.message, 5000); }
  });
  document.body.appendChild(input);
  input.click();
}

/* ---------- blokada wygaszania ekranu na czas generowania ---------- */
let wakeLock = null, wantAwake = false;
async function keepAwake(on) {
  wantAwake = on;
  try {
    if (on) { if (!wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => { wakeLock = null; }); } }
    else if (wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (_) { /* brak wsparcia lub odmowa — generowanie i tak działa */ }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && wantAwake) keepAwake(true); });

/* ---------- stan ---------- */
let noteTab = null;      // 'materials' | 'note' | 'transcription'
let editing = false;
let rawMode = false;
let currentEditor = null;
const COLORS = ["#0a84ff", "#30b0c7", "#34c759", "#ff9f0a", "#bf5af2", "#ff375f", "#5e5ce6", "#8e8e93"];
const ICONS = ["🧴", "💧", "🧬", "🥗", "🔬", "🌿", "💊", "📚"];

/* ---------- routing ---------- */
async function render() {
  try { currentEditor?.flush(); } catch (_) {}
  currentEditor = null;
  clearUrls();
  const [, kind, id] = location.hash.split("/");
  app.replaceChildren();
  window.scrollTo(0, 0);
  document.querySelectorAll(".bar").forEach((b) => b.remove());
  try {
    if (kind === "s") await viewSubject(id);
    else if (kind === "n") await viewNote(id);
    else await viewHome();
  } catch (e) {
    console.error(e);
    app.replaceChildren(h("div", { class: "notice err" }, "Wystąpił błąd: " + e.message));
  }
}
window.addEventListener("hashchange", render);
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
function bar(...kids) {
  const b = h("div", { class: "bar" }, h("div", { class: "inner" }, ...kids));
  document.body.appendChild(b);
  return b;
}

/* ---------- ekran główny ---------- */
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;

function installSheet() {
  openSheet((s, close) => {
    s.append(h("h3", {}, "Dodaj do ekranu początkowego"),
      h("p", {}, "Aplikacja działa jak zwykła aplikacja, w pełnym ekranie i bez paska Safari."),
      h("ol", { style: "padding-left:1.2em;line-height:1.7;margin:0 0 8px" },
        h("li", {}, "Otwórz tę stronę w ", h("b", {}, "Safari"), " (nie w innej przeglądarce)."),
        h("li", {}, "Stuknij ikonę ", h("b", {}, "Udostępnij"), " (kwadrat ze strzałką w górę) na dolnym pasku."),
        h("li", {}, "Przewiń listę i wybierz ", h("b", {}, "Dodaj do ekranu początkowego"), "."),
        h("li", {}, "Stuknij ", h("b", {}, "Dodaj"), ". Ikona pojawi się na ekranie początkowym.")),
      h("div", { class: "btns" }, h("button", { class: "btn", onclick: () => { try { localStorage.setItem("trycho.hideInstall", "1"); } catch (_) {} close(); render(); } }, "Rozumiem")));
  });
}

async function viewHome() {
  const subjects = await db.listSubjects();
  app.append(h("div", { class: "nav" }, h("span"), h("span", { class: "eyebrow" }, "Studia podyplomowe"), h("button", { class: "icon-btn", id: "menu-btn", "aria-label": "Menu", onclick: accountSheet }, "⋯")),
    h("h1", { class: "large-title" }, "Trychologia"),
    h("p", { class: "lead" }, "Twoje notatki do nauki."));
  if (!subjects.length) {
    app.append(h("div", { class: "empty" }, h("div", { class: "big" }, "📚"), h("p", {}, "Dodaj pierwszy przedmiot, np. „Dietetyka i suplementacja”.")));
  } else {
    app.append(h("div", { class: "grid" }, ...subjects.map((s, i) =>
      h("button", { class: "tile", onclick: () => go("#/s/" + s.id) },
        h("div", { class: "ico" }, ICONS[i % ICONS.length]),
        h("div", {}, h("div", { class: "name" }, s.name), h("div", { class: "cnt" }, `${s.count} ${pl(s.count, "notatka", "notatki", "notatek")}`))))));
  }
  bar(h("button", { class: "btn", id: "add-subject", onclick: async () => {
    const name = await promptSheet({ title: "Nowy przedmiot", placeholder: "Nazwa przedmiotu", ok: "Dodaj" });
    if (name) { const s = await db.addSubject(name); go("#/s/" + s.id); }
  } }, "＋ Dodaj przedmiot"));
}

function accountSheet() {
  const email = api.signedInEmail();
  openSheet((s, close) => {
    s.append(h("h3", {}, "Menu"),
      email ? h("p", {}, "Zalogowano: " + email) : null,
      h("div", { class: "btns" },
        h("button", { class: "btn sec", id: "import-file", onclick: () => { close(); importPicker((r) => go("#/s/" + r.subjectId)); } }, "Importuj z pliku"),
        isStandalone() ? null : h("button", { class: "btn sec", onclick: () => { close(); installSheet(); } }, "Dodaj do ekranu początkowego"),
        email ? h("button", { class: "btn sec", onclick: () => { api.signOut(); close(); toast("Wylogowano"); } }, "Wyloguj") : null,
        h("button", { class: "btn", onclick: close }, "Zamknij")),
      h("p", { class: "fine" }, "Notatki i zdjęcia są zapisane tylko na tym urządzeniu."));
  });
}

/* ---------- przedmiot ---------- */
async function viewSubject(id) {
  const subject = await db.get("subjects", id);
  if (!subject) return go("#/");
  const notes = await db.listNotes(id);
  app.append(h("div", { class: "nav" },
    h("button", { class: "btn-text", onclick: () => go("#/") }, "‹ Przedmioty"),
    h("button", { class: "btn-text", "aria-label": "Więcej", onclick: () => actionSheet(subject.name, [
      { label: "Eksportuj przedmiot do pliku", run: () => runExport(subject, notes, subject.name) },
      { label: "Importuj z pliku", run: () => importPicker((r) => go("#/s/" + r.subjectId)) },
      { label: "Zmień nazwę przedmiotu", run: async () => { const n = await promptSheet({ title: "Zmień nazwę", value: subject.name }); if (n) { await db.renameSubject(id, n); render(); } } },
      { label: "Usuń przedmiot", danger: true, run: async () => { if (await confirmSheet({ title: "Usunąć przedmiot?", text: `Zostanie usunięty przedmiot „${subject.name}” razem z ${notes.length} ${pl(notes.length, "notatką", "notatkami", "notatkami")} i materiałami. Tej operacji nie można cofnąć.`, ok: "Usuń", danger: true })) { await db.deleteSubject(id); go("#/"); } } },
    ]) }, "⋯")),
    h("h1", { class: "large-title", id: "subject-name" }, subject.name));
  if (!notes.length) app.append(h("div", { class: "empty" }, h("div", { class: "big" }, "📝"), h("p", {}, "Brak notatek. Stuknij „Nowa notatka”, aby dodać zdjęcia lub PDF z zajęć.")));
  else app.append(h("div", { class: "list" }, ...notes.map((n) =>
    h("button", { class: "row", onclick: () => { noteTab = null; go("#/n/" + n.id); } },
      h("div", { class: "grow" }, h("div", { class: "t" }, n.title), h("div", { class: "m" }, "Zajęcia: " + fmtLecture(lectureOf(n)))),
      h("span", { class: "pill" + (n.status === "ready" ? " ok" : "") }, n.status === "ready" ? "Gotowa" : "Szkic"), h("span", { class: "chev" }, "›")))));
  const exps = await db.listExports(id);
  if (exps.length) app.append(h("div", { class: "tile", id: "exports-tile" },
    h("div", { class: "tile-h" }, h("span", {}, "📄 Wyeksportowane PDF-y"), h("span", { class: "pill" }, String(exps.length))),
    h("div", { class: "list" }, ...exps.map((x) => h("button", { class: "row", "data-export": x.id, onclick: () => pdfSheet(x, false, async () => { await db.deleteExport(x.id); toast("Usunięto z listy"); render(); }) },
      h("div", { class: "grow" }, h("div", { class: "t" }, x.title), h("div", { class: "m" }, `Zajęcia: ${fmtLecture(x.lectureDate || db.todayStr())} · ${(x.size / 1024 / 1024).toFixed(1)} MB · ${fmtDate(x.created)}`)),
      h("span", { class: "chev" }, "›"))))));
  bar(h("button", { class: "btn sec", id: "pdf-edit", onclick: () => pdfEditPicker(id) }, "📄 PDF do edycji"),
    h("button", { class: "btn", id: "new-note", onclick: async () => { const n = await db.createNote(id); noteTab = "materials"; go("#/n/" + n.id); } }, "＋ Nowa notatka"));
}

/* ---------- PDF-y: okno akcji ---------- */
function pdfSheet(rec, fresh, onDelete) {
  const { blob, name } = rec;
  const file = new File([blob], name, { type: "application/pdf" });
  const link = URL.createObjectURL(blob);
  routeUrls.push(link);
  openSheet((s, close) => s.append(h("h3", {}, fresh ? "PDF gotowy ✓" : "PDF"), h("p", {}, `${name} · ${(blob.size / 1024 / 1024).toFixed(1)} MB`),
    h("div", { class: "btns" },
      h("button", { class: "btn", id: "pdf-share", onclick: async () => {
        try {
          if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: rec.title || name });
          else { const a = h("a", { href: link, download: name }); document.body.appendChild(a); a.click(); a.remove(); }
        } catch (e) { if (e.name !== "AbortError") toast("Nie udało się udostępnić: " + e.message); }
      } }, "Zapisz / udostępnij"),
      h("a", { class: "btn sec", id: "pdf-open", href: link, target: "_blank", rel: "noopener", style: "text-decoration:none" }, "Otwórz podgląd"),
      h("a", { class: "btn sec", id: "pdf-download", href: link, download: name, style: "text-decoration:none" }, "Pobierz plik"),
      onDelete ? h("button", { class: "btn sec", id: "pdf-delete", style: "color:var(--danger,#c0392b)", onclick: async () => { close(); await onDelete(); } }, "Usuń z listy") : null,
      h("button", { class: "btn sec", onclick: close }, "Zamknij"))));
}

/* ---------- notatka ---------- */
async function viewNote(id) {
  let note = await db.get("notes", id);
  if (!note) return go("#/");
  const subject = await db.get("subjects", note.subjectId);
  let materials = await db.listMaterials(id);
  const tab = noteTab || (note.body ? "note" : "materials");
  noteTab = tab;
  const matById = () => new Map(materials.map((m) => [m.id, m]));

  const reload = async () => { note = await db.get("notes", id); materials = await db.listMaterials(id); };
  const save = () => db.saveNote(note);

  app.append(h("div", { class: "nav" },
    h("button", { class: "btn-text", onclick: () => go("#/s/" + note.subjectId) }, "‹ " + (subject?.name || "Wstecz")),
    h("button", { class: "btn-text", "aria-label": "Więcej", onclick: () => actionSheet(note.title, [
      { label: "Zmień tytuł", run: async () => { const t = await promptSheet({ title: "Tytuł notatki", value: note.title }); if (t) { note.title = t; note.titleSet = true; await save(); render(); } } },
      { label: "Eksportuj notatkę do pliku (iPad/kopia)", run: () => runExport(subject, [note], note.title) },
      { label: "Usuń notatkę", danger: true, run: async () => { if (await confirmSheet({ title: "Usunąć notatkę?", text: "Notatka i jej materiały zostaną usunięte z tego urządzenia.", ok: "Usuń", danger: true })) { await db.deleteNote(id); go("#/s/" + note.subjectId); } } },
    ]) }, "⋯")));
  const titleInput = h("input", { class: "titleinput", value: note.title, "aria-label": "Tytuł notatki", enterkeyhint: "done",
    onchange: async (e) => { note.title = e.target.value.trim() || "Bez tytułu"; note.titleSet = true; await save(); } });
  app.append(titleInput);
  app.append(h("div", { class: "sub" }, `${subject?.name || ""}`));

  const dateInput = h("input", { type: "date", class: "field", id: "lecture-date", value: lectureOf(note), "aria-label": "Data zajęć", style: "width:auto;min-height:40px;padding:4px 10px",
    onchange: async (e) => { if (e.target.value) { note.lectureDate = e.target.value; await save(); toast("Data zajęć: " + fmtLecture(note.lectureDate)); } } });
  app.append(h("div", { style: "display:flex;align-items:center;gap:10px;margin:-4px 0 14px" }, h("span", { class: "m", style: "font-size:15px;color:var(--muted)" }, "📅 Data zajęć"), dateInput));

  const seg = h("div", { class: "seg", role: "tablist" },
    ...[["materials", "Materiały"], ["note", "Notatka"], ["transcription", "Transkrypcja"]].map(([k, label]) =>
      h("button", { role: "tab", "aria-selected": String(tab === k), "data-tab": k, onclick: () => { noteTab = k; editing = false; render(); } }, label)));
  app.append(seg);

  /* figury */
  const figCache = new Map();
  async function figureResolver(fid) {
    const f = (note.figures || []).find((x) => x.id === fid);
    const m = f && matById().get(f.materialId);
    if (!m) return null;
    const key = fid + JSON.stringify(f.rect);
    if (!figCache.has(key)) { const c = await cropBlob(m.blob, f.rect, 1400); figCache.set(key, { url: urlFor(c.blob, "fig" + key), blob: c.blob, w: c.w, h: c.h, caption: f.caption }); }
    return figCache.get(key);
  }

  if (tab === "materials") await materialsTab();
  else if (tab === "note") noteTabView();
  else transcriptionView();

  /* --- Materiały --- */
  async function materialsTab() {
    const importStatus = h("div");
    const mk = (emoji, label, attrs, handler) => {
      const input = h("input", { type: "file", ...attrs });
      input.addEventListener("change", async () => { const files = [...input.files]; input.value = ""; if (files.length) await handler(files); });
      return h("label", {}, h("span", { class: "em" }, emoji), label, input);
    };
    app.append(h("div", { class: "addrow" },
      mk("📷", "Zrób zdjęcie", { accept: "image/*", capture: "environment", id: "in-camera" }, (f) => addImages(f)),
      mk("🖼️", "Z galerii", { accept: "image/*", multiple: true, id: "in-gallery" }, (f) => addImages(f)),
      mk("📄", "Import PDF", { accept: "application/pdf,.pdf", multiple: true, id: "in-pdf" }, (f) => addPdfs(f))), importStatus);
    app.append(h("p", { class: "fine" }, "🔒 Nie dołączaj zdjęć z danymi pacjentów."));

    async function addImages(files) {
      let n = 0;
      for (const f of files) {
        importStatus.replaceChildren(h("div", { class: "notice" }, `Przygotowuję zdjęcie ${++n} z ${files.length}…`));
        try { await db.addMaterial(id, await imageFileToMaterial(f)); } catch (e) { toast("Nie udało się wczytać: " + f.name); }
      }
      await onMaterialsChanged();
    }
    async function addPdfs(files) {
      for (const f of files) {
        try {
          await importPdf(f, (m) => db.addMaterial(id, m), (i, t) => importStatus.replaceChildren(h("div", { class: "notice" }, `Import „${f.name}”: strona ${i} z ${t}…`)));
        } catch (e) { console.error(e); toast("Nie udało się zaimportować PDF: " + f.name); }
      }
      await onMaterialsChanged();
    }
    async function onMaterialsChanged() { await reload(); noteTab = "materials"; render(); }

    if (!materials.length) app.append(h("div", { class: "empty" }, h("div", { class: "big" }, "📷"), h("p", {}, "Dodaj zdjęcia notatek, slajdów lub plik PDF z prezentacją.")));
    else {
      app.append(h("div", { class: "thumbs", id: "thumbs" }, ...materials.map((m, i) =>
        h("div", { class: "thumb", "data-id": m.id },
          h("span", { class: "nr" }, String(i + 1)),
          h("img", { class: "img zoomable", src: urlFor(m.thumb, "t" + m.id + (m.rv || 0)), alt: `Strona ${i + 1}`, onclick: () => viewPage(i) }),
          h("div", { class: "acts" },
            h("button", { "aria-label": "Przesuń wcześniej", class: "mv-l", disabled: i === 0, onclick: () => move(i, -1) }, "◀"),
            h("button", { "aria-label": "Obróć", class: "rot", onclick: () => rotate(m) }, "↻"),
            h("button", { "aria-label": "Przesuń później", class: "mv-r", disabled: i === materials.length - 1, onclick: () => move(i, 1) }, "▶"),
            h("button", { "aria-label": "Usuń", class: "del", onclick: () => remove(m) }, "🗑"))))));
    }
    async function move(i, d) { const l = [...materials]; [l[i], l[i + d]] = [l[i + d], l[i]]; await db.reorderMaterials(l); await onMaterialsChanged(); }
    function viewPage(i) {
      openViewer({
        index: i, getMaterials: () => materials, urlFor,
        transcriptionFor: (m) => (note.pages || []).find((p) => p.materialId === m.id)?.transcription || null,
        rotate: (m) => rotate(m, true),
        remove: async (m) => { const ok = await remove(m); return ok; },
        onClose: () => {},
      });
    }
    async function rotate(m, keepView) {
      const r = await rotateMaterial(m);
      Object.assign(m, r, { rv: (m.rv || 0) + 1 });
      await db.saveMaterial(m);
      let ch = false;
      (note.figures || []).forEach((f) => { if (f.materialId === m.id && f.rect) { f.rect = rotateRect90(f.rect); ch = true; } });
      if (ch) await save();
      if (keepView) { await reload(); return; }
      await onMaterialsChanged();
    }
    async function remove(m) {
      if (!(await confirmSheet({ title: "Usunąć to zdjęcie?", text: "Zdjęcie zostanie usunięte z notatki.", ok: "Usuń", danger: true }))) return false;
      await db.deleteMaterial(m.id);
      note.figures = (note.figures || []).filter((f) => f.materialId !== m.id);
      await save();
      await onMaterialsChanged();
      return true;
    }

    /* generowanie */
    const prog = h("div", { id: "gen-progress" });
    app.append(prog);
    const paintProgress = (gen) => {
      if (!gen) return prog.replaceChildren();
      const done = gen.chunks.filter((c) => c.status === "done").length;
      const running = gen.chunks.some((c) => c.status === "running");
      const err = gen.chunks.find((c) => c.status === "error");
      if (!running && !err && done === 0) return prog.replaceChildren();
      if (!running && !err && done === gen.chunks.length) return prog.replaceChildren();
      prog.replaceChildren(h("div", { class: "card" },
        h("b", {}, running ? (gen.chunks.some((c) => c.retry) ? "Ponawiam próbę automatycznie…" : "Opracowuję materiały…") : err ? "Przetwarzanie przerwane" : "Wstrzymano"),
        h("div", { class: "progress" }, h("i", { style: `width:${Math.round((done / gen.chunks.length) * 100)}%` })),
        h("ul", { class: "steps" }, ...gen.chunks.map((c, i) => h("li", {}, c.status === "done" ? "✓" : c.status === "running" ? "⏳" : c.status === "error" ? "⚠️" : "○",
          `Część ${i + 1} (strony ${c.ids[0].n}–${c.ids[c.ids.length - 1].n})` + (c.retry && c.status === "running" ? ` · próba ${c.retry + 1}` : ""), c.error ? h("details", { class: "errd" }, h("summary", {}, "Nie udało się, szczegóły"), c.error) : null))),
        err ? h("div", { class: "notice err", style: "margin-top:10px" }, "Materiały są bezpieczne. Ukończone części nie zostaną wysłane ponownie.") : null));
    };
    if (note.gen && note.gen.sig === api.signature(materials)) paintProgress(note.gen);

    const genBtn = h("button", { class: "btn", id: "generate", onclick: runGenerate }, "");
    const setBtn = (busy) => {
      genBtn.replaceChildren(busy ? h("span", { class: "spin" }) : "", busy ? " Generowanie…" : !online() ? "Generowanie wymaga internetu" :
        note.gen?.chunks.some((c) => c.status === "error") ? "Ponów próbę" : note.status === "ready" ? "Wygeneruj ponownie" : "Generuj notatkę");
      genBtn.disabled = busy || !materials.length || !online();
    };
    setBtn(false);
    window.addEventListener("online", () => setBtn(false), { once: true });
    window.addEventListener("offline", () => setBtn(false), { once: true });
    bar(genBtn);

    async function runGenerate() {
      if (!online()) return toast("Brak internetu — generowanie wymaga połączenia.");
      if (!api.apiConfigured()) return openSheet((s, close) => s.append(h("h3", {}, "Backend nie jest skonfigurowany"), h("p", {}, "Ustaw API_URL (adres Cloud Run) w config.js lub w zmiennych repozytorium GitHub — patrz README."), h("div", { class: "btns" }, h("button", { class: "btn", onclick: close }, "OK"))));
      if (note.status === "ready" && note.edited && !(note.gen?.chunks.some((c) => c.status === "error")))
        if (!(await confirmSheet({ title: "Nadpisać notatkę?", text: "Ręczne poprawki w notatce i transkrypcji zostaną zastąpione nowym wynikiem.", ok: "Wygeneruj ponownie", danger: true }))) return;
      let consent = false; try { consent = localStorage.getItem("trycho.consent"); } catch (_) {}
      if (!consent) {
        const ok = await confirmSheet({ title: "Wysłać zdjęcia do AI?", text: "Zdjęcia zostaną wysłane do prywatnego opracowania przez AI. Upewnij się, że nie zawierają danych pacjentów.", ok: "Rozumiem, generuj" });
        if (!ok) return;
        try { localStorage.setItem("trycho.consent", "1"); } catch (_) {}
      }
      setBtn(true);
      keepAwake(true);
      toast("Ekran nie zgaśnie na czas generowania. Nie zamykaj aplikacji.", 4500);
      try {
        const merged = await api.generate(note, materials, subject.name, {
          getToken: () => api.getToken(() => loginMount()),
          onUpdate: paintProgress, save,
        });
        try { merged.body = await api.finalizeNote(merged, () => api.getToken(() => loginMount())); } catch (e) { console.warn("finalize", e); toast("Notatka gotowa, ale bez podsumowania wartości (" + e.message.slice(0, 60) + ")", 5000); }
        note.body = merged.body; note.pages = merged.pages; note.figures = merged.figures; note.toVerify = merged.toVerify;
        if (!note.titleSet && merged.title) note.title = merged.title;
        note.status = "ready"; note.edited = false; note.gen = { ...note.gen };
        await save();
        keepAwake(false);
        noteTab = "note"; toast("Notatka gotowa ✓"); render();
      } catch (e) {
        keepAwake(false);
        console.error(e);
        await reload();
        prog.append(h("div", { class: "notice err" }, e.message));
        paintProgress(note.gen);
        setBtn(false);
      }
    }
  }

  /* --- Notatka do nauki --- */
  function noteTabView() {
    const editBtn = h("button", { class: "btn sm" + (editing ? "" : " sec"), id: "toggle-edit", onclick: () => { editing = !editing; rawMode = false; render(); } }, editing ? "✓ Gotowe" : "✎ Edytuj");
    const tools = h("div", { style: "display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap" }, editBtn,
      h("button", { class: "btn sm sec", id: "font-toggle", onclick: () => actionSheet("Wygląd notatki i PDF", [
        { label: (note.font !== "hand" && note.font !== "study" ? "✓ " : "") + "Times (szeryfowa, domyślna)", run: async () => { note.font = "serif"; await save(); render(); } },
        { label: (note.font === "study" ? "✓ " : "") + "Zeszyt: Kalam, etykiety na marginesie, bordowe nagłówki", run: async () => { note.font = "study"; await save(); render(); } },
        { label: (note.font === "hand" ? "✓ " : "") + "Pismo odręczne (Kalam, tytuły i tabele Times)", run: async () => { note.font = "hand"; await save(); render(); } },
      ]) }, "Aa  Wygląd"),
      editing ? h("button", { class: "btn sm sec", id: "toggle-raw", onclick: () => { try { currentEditor?.flush(); } catch (_) {} rawMode = !rawMode; render(); } }, rawMode ? "▦ Bloki" : "</> Tekst") : null,
      editing && rawMode ? h("button", { class: "btn sm sec", id: "insert-fig", onclick: () => figureSheet(ta) }, "🖼 Ilustracja") : null);
    app.append(tools);
    let ta;
    if (editing && !rawMode) {
      const ed = mountEditor({
        md: note.body || "", layout: note.font, figure: figureResolver, toast,
        sheet: (title, items) => actionSheet(title, items), confirm: confirmSheet,
        askFigure: (mdText, pos) => figureSheet({ value: mdText, selectionStart: pos }),
        onChange: async (m) => { if (m === note.body) return; note.body = m; note.edited = true; await save(); },
      });
      currentEditor = ed;
      app.append(ed.el);
    } else if (editing) {
      ta = h("textarea", { class: "editor", id: "body-editor", spellcheck: "true", lang: "pl", "aria-label": "Treść notatki" });
      ta.value = note.body || "";
      let t;
      ta.addEventListener("input", () => { clearTimeout(t); t = setTimeout(async () => { note.body = ta.value; note.edited = true; await save(); }, 350); });
      ta.addEventListener("blur", async () => { note.body = ta.value; note.edited = true; await save(); });
      app.append(ta, h("div", { class: "sub", style: "margin-top:8px" }, "Markdown: ## nagłówek, **pogrubienie**, - lista, | tabela |, {{fig:…}} = ilustracja."));
    } else {
      { const dom = renderDom(note.body, { figure: figureResolver, layout: note.font }); if (note.font === "hand") dom.classList.add("hand"); if (note.font === "study") dom.classList.add("study"); app.append(dom); }
      if (note.toVerify?.length) {
        app.append(h("div", { class: "card verify", style: "margin-top:14px" }, h("b", {}, "⚠️ Do weryfikacji"),
          h("ul", { style: "padding-left:1.2em;margin:6px 0 0" }, ...note.toVerify.map((v) => h("li", {}, h("b", {}, `str. ${v.page}: `), v.fragment, h("span", { class: "m" }, " — " + v.reason))))));
      }
    }
    const bt = [h("button", { class: "btn", id: "export-pdf", disabled: !note.body, onclick: () => exportPdf() }, "⬇︎ Eksportuj PDF")];
    bar(...bt);
  }

  /* --- Transkrypcja --- */
  function transcriptionView() {
    const pages = note.pages || [];
    if (!pages.length) return app.append(h("div", { class: "empty" }, h("div", { class: "big" }, "🗒️"), h("p", {}, "Transkrypcja pojawi się po wygenerowaniu notatki.")));
    app.append(h("div", { style: "display:flex;gap:8px;margin-bottom:12px" }, h("button", { class: "btn sm sec", id: "toggle-edit", onclick: () => { editing = !editing; render(); } }, editing ? "✓ Gotowe" : "✎ Edytuj")));
    const mats = matById();
    for (const p of pages) {
      const idx = materials.findIndex((m) => m.id === p.materialId);
      app.append(h("div", { class: "pagehead" }, `Strona ${p.page}`, idx >= 0 && idx + 1 !== p.page ? ` (obecnie ${idx + 1})` : ""));
      if (editing) {
        const ta = h("textarea", { class: "editor", style: "min-height:30vh", "data-page": p.page });
        ta.value = p.transcription;
        ta.addEventListener("change", async () => { p.transcription = ta.value; note.edited = true; await save(); });
        app.append(ta);
      } else app.append(renderDom(p.transcription, {}));
    }
  }

  /* --- wstawianie ilustracji --- */
  function figureSheet(ta) {
    if (!materials.length) return toast("Najpierw dodaj zdjęcia w zakładce Materiały.");
    openSheet((s, close) => {
      let sel = materials[0], rect = null;
      const img = h("img", { alt: "Źródło" });
      const box = h("div", { class: "cropbox", id: "cropbox" }, img);
      const selEl = h("div", { class: "sel", hidden: true });
      box.append(selEl);
      const showImg = () => { img.src = urlFor(sel.blob, "full" + sel.id + (sel.rv || 0)); rect = null; selEl.hidden = true; };
      const pick = h("div", { class: "pickrow" }, ...materials.map((m, i) => h("button", { "aria-pressed": String(m === sel), "aria-label": `Strona ${i + 1}`, onclick: (e) => {
        sel = m; pick.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", "false")); e.currentTarget.setAttribute("aria-pressed", "true"); showImg();
      } }, h("img", { src: urlFor(m.thumb, "t" + m.id + (m.rv || 0)), alt: "" }))));
      let start = null;
      const rel = (e) => { const r = box.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
      const paint = () => { if (!rect) return (selEl.hidden = true); selEl.hidden = false; Object.assign(selEl.style, { left: rect.x * 100 + "%", top: rect.y * 100 + "%", width: rect.w * 100 + "%", height: rect.h * 100 + "%" }); };
      box.addEventListener("pointerdown", (e) => { box.setPointerCapture(e.pointerId); start = rel(e); rect = { x: start.x, y: start.y, w: 0, h: 0 }; paint(); });
      box.addEventListener("pointermove", (e) => { if (!start) return; const p = rel(e); rect = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }; paint(); });
      const end = () => { start = null; if (rect && (rect.w < 0.03 || rect.h < 0.03)) { rect = null; paint(); } };
      box.addEventListener("pointerup", end); box.addEventListener("pointercancel", end);
      const cap = h("input", { class: "field", id: "fig-caption", placeholder: "Podpis (opcjonalnie)" });
      const insert = async (whole) => {
        const r = whole || !rect ? { x: 0, y: 0, w: 1, h: 1 } : rect;
        const fid = "m" + db.uid().slice(0, 6);
        const pageNo = materials.indexOf(sel) + 1;
        note.figures = [...(note.figures || []), { id: fid, materialId: sel.id, page: pageNo, rect: r, caption: cap.value.trim(), ai: false }];
        const text = `\n\n{{fig:${fid}}}\n\nRys. (str. ${pageNo})${cap.value.trim() ? ": " + cap.value.trim() : ""}\n\n`;
        const cur = ta ? ta.value : note.body || "";
        const pos = ta ? ta.selectionStart : cur.length;
        note.body = cur.slice(0, pos) + text + cur.slice(pos);
        note.edited = true;
        currentEditor = null;
        await save(); close(); toast("Wstawiono ilustrację"); render();
      };
      s.append(h("h3", {}, "Wstaw ilustrację"), h("p", {}, "Wybierz zdjęcie, a potem przeciągnij palcem po obrazie, aby zaznaczyć fragment (schemat, wykres). Bez zaznaczenia zostanie wstawione całe zdjęcie."),
        pick, box, cap,
        h("div", { class: "btns" }, h("button", { class: "btn", id: "fig-insert", onclick: () => insert(false) }, "Wstaw zaznaczony fragment"), h("button", { class: "btn sec", id: "fig-whole", onclick: () => insert(true) }, "Wstaw całe zdjęcie"), h("button", { class: "btn sec", onclick: close }, "Anuluj")));
      showImg();
    });
  }

  /* --- eksport PDF --- */
  async function exportPdf() {
    const stop = openSheet((s) => s.append(h("h3", {}, "Przygotowuję PDF…"), h("p", {}, "To może chwilę potrwać przy wielu ilustracjach."), h("div", { class: "progress" }, h("i", { style: "width:60%" }))));
    try {
      const blob = await buildPdf({ subject: subject.name, title: note.title, body: note.body, date: fmtDate(Date.now()), lecture: fmtLecture(lectureOf(note)), lectureShort: lectureOf(note).split("-").reverse().join("."), font: note.font, figureFor: figureResolver });
      stop();
      const name = `${subject.name} - ${lectureOf(note)} - ${note.title}`.replace(/[\\/:*?"<>|]+/g, " ").trim() + ".pdf";
      let rec = { id: note.id, name, blob, size: blob.size, title: note.title };
      try { rec = await db.saveExport(note, name, blob); } catch (e) { console.warn("Nie zapisano kopii PDF", e); }
      pdfSheet(rec, true);
      window.__lastPdf = blob;
    } catch (e) { stop(); console.error(e); toast("Eksport PDF nie powiódł się: " + e.message, 5000); }
  }
}

/* ---------- logowanie Google ---------- */
function loginMount() {
  const host = h("div", { id: "g-btn", style: "display:flex;justify-content:center;min-height:44px;margin:12px 0" });
  openSheet((s, close) => {
    s.append(h("h3", {}, "Zaloguj się"), h("p", {}, "Generowanie notatek jest dostępne tylko dla właścicielki aplikacji. Zaloguj się kontem Google."), host,
      h("div", { class: "btns" }, h("button", { class: "btn sec", onclick: () => { close(); host.dispatchEvent(new Event("trycho-cancel")); } }, "Anuluj")));
    host.__close = close;
  });
  // zamknij okno po zalogowaniu
  const t = setInterval(() => { if (api.signedInEmail() || !host.isConnected) { clearInterval(t); host.__close && host.__close(); } }, 400);
  return host;
}

/* ---------- start ---------- */
function updateOffline() { document.getElementById("offline").hidden = online(); }
window.addEventListener("online", updateOffline);
window.addEventListener("offline", updateOffline);
updateOffline();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch((e) => console.warn("SW", e));
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
render();
