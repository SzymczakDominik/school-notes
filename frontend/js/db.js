// IndexedDB: przedmioty, notatki, materiały (obrazy). Wszystko lokalnie na urządzeniu.
const DB_NAME = "trycho-notes";
let dbp;

export function openDB() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("subjects")) {
        db.createObjectStore("subjects", { keyPath: "id" });
        const n = db.createObjectStore("notes", { keyPath: "id" });
        n.createIndex("subjectId", "subjectId");
        const m = db.createObjectStore("materials", { keyPath: "id" });
        m.createIndex("noteId", "noteId");
      }
      if (!db.objectStoreNames.contains("exports")) {
        const e = db.createObjectStore("exports", { keyPath: "id" }); // id = id notatki (zachowujemy ostatni eksport każdej notatki)
        e.createIndex("subjectId", "subjectId");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

async function run(store, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const st = tx.objectStore(store);
    let out;
    const r = fn(st);
    if (r) r.onsuccess = () => (out = r.result);
    tx.oncomplete = () => resolve(out);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export const put = (store, v) => run(store, "readwrite", (s) => s.put(v));
export const get = (store, id) => run(store, "readonly", (s) => s.get(id));
export const del = (store, id) => run(store, "readwrite", (s) => s.delete(id));
export const all = (store) => run(store, "readonly", (s) => s.getAll());
export const byIndex = (store, idx, key) => run(store, "readonly", (s) => s.index(idx).getAll(key));

export async function listSubjects() {
  const [s, notes] = await Promise.all([all("subjects"), all("notes")]);
  s.forEach((x) => (x.count = notes.filter((n) => n.subjectId === x.id).length));
  return s.sort((a, b) => a.created - b.created);
}
export async function addSubject(name) {
  const s = { id: uid(), name, created: Date.now() };
  await put("subjects", s);
  return s;
}
export async function renameSubject(id, name) {
  const s = await get("subjects", id);
  s.name = name;
  await put("subjects", s);
}
export async function deleteSubject(id) {
  for (const n of await byIndex("notes", "subjectId", id)) await deleteNote(n.id);
  for (const x of await byIndex("exports", "subjectId", id)) await del("exports", x.id);
  await del("subjects", id);
}

export async function listNotes(subjectId) {
  const notes = await byIndex("notes", "subjectId", subjectId);
  return notes.sort((a, b) => (b.lectureDate || "").localeCompare(a.lectureDate || "") || b.updated - a.updated);
}
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

export async function createNote(subjectId) {
  const now = Date.now();
  const n = { id: uid(), subjectId, title: "Nowa notatka", body: "", pages: [], figures: [], toVerify: [], status: "draft", gen: null, created: now, updated: now, titleSet: false, lectureDate: todayStr(), font: "serif" };
  await put("notes", n);
  return n;
}
export async function saveNote(n) {
  n.updated = Date.now();
  await put("notes", n);
}
export async function deleteNote(id) {
  for (const m of await byIndex("materials", "noteId", id)) await del("materials", m.id);
  await del("exports", id);
  await del("notes", id);
}

export async function saveExport(note, name, blob) {
  const rec = { id: note.id, subjectId: note.subjectId, noteId: note.id, title: note.title, lectureDate: note.lectureDate || "", name, blob, size: blob.size, created: Date.now() };
  await put("exports", rec);
  return rec;
}
export async function listExports(subjectId) {
  return (await byIndex("exports", "subjectId", subjectId)).sort((a, b) => b.created - a.created);
}
export const deleteExport = (id) => del("exports", id);

export async function listMaterials(noteId) {
  const m = await byIndex("materials", "noteId", noteId);
  return m.sort((a, b) => a.order - b.order);
}
export async function addMaterial(noteId, data) {
  const existing = await listMaterials(noteId);
  const m = { id: uid(), noteId, order: existing.length ? existing[existing.length - 1].order + 1 : 0, ...data };
  await put("materials", m);
  return m;
}
export async function saveMaterial(m) {
  await put("materials", m);
}
export async function deleteMaterial(id) {
  await del("materials", id);
}
export async function reorderMaterials(list) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("materials", "readwrite");
    const st = tx.objectStore("materials");
    list.forEach((m, i) => {
      m.order = i;
      st.put(m);
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
