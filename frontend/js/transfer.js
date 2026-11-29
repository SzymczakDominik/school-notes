// Eksport/import notatek do pliku (przenoszenie iPhone ⇄ iPad oraz kopia zapasowa). Format: JSON ze zdjęciami w base64.
import * as db from "./db.js";

const FORMAT = "trycho-notes";
const VERSION = 1;

const blobToB64 = (b) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(",")[1]);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(b);
});
const b64ToBlob = async (b64, type) => {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type });
};

async function packNote(note) {
  const mats = await db.listMaterials(note.id);
  const { gen, ...rest } = note;
  const packed = [];
  for (const m of mats) {
    packed.push({ id: m.id, order: m.order, w: m.w, h: m.h, name: m.name, source: m.source, blob: await blobToB64(m.blob), thumb: await blobToB64(m.thumb) });
  }
  return { note: rest, materials: packed };
}

// Zwraca {file, name, notes}; subject: obiekt przedmiotu, notes: lista notatek do zapisania
export async function exportBundle(subject, notes, label) {
  const items = [];
  for (const n of notes) items.push(await packNote(n));
  const json = JSON.stringify({ format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), subject: { id: subject.id, name: subject.name, created: subject.created }, items });
  const safe = (label || subject.name).replace(/[\\/:*?"<>|]+/g, " ").trim();
  const name = `${safe}.trycho.json`;
  return { file: new File([json], name, { type: "application/json" }), name, count: notes.length };
}

export async function importBundle(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (_) { throw new Error("To nie jest poprawny plik z notatkami."); }
  if (data.format !== FORMAT || !data.items) throw new Error("To nie jest plik wyeksportowany z tej aplikacji.");
  if (data.version > VERSION) throw new Error("Plik pochodzi z nowszej wersji aplikacji. Odśwież aplikację i spróbuj ponownie.");
  let subject = await db.get("subjects", data.subject.id);
  if (!subject) { subject = { id: data.subject.id, name: data.subject.name, created: data.subject.created || Date.now() }; await db.put("subjects", subject); }
  let added = 0, copies = 0;
  for (const it of data.items) {
    const n = { ...it.note, subjectId: subject.id, gen: null };
    if (await db.get("notes", n.id)) { n.id = db.uid(); n.title = n.title + " (kopia)"; copies++; }
    const idMap = {};
    for (const m of it.materials) {
      const nid = db.uid();
      idMap[m.id] = nid;
      await db.put("materials", { id: nid, noteId: n.id, order: m.order, w: m.w, h: m.h, name: m.name, source: m.source, blob: await b64ToBlob(m.blob, "image/jpeg"), thumb: await b64ToBlob(m.thumb, "image/jpeg") });
    }
    n.pages = (n.pages || []).map((p) => ({ ...p, materialId: idMap[p.materialId] }));
    n.figures = (n.figures || []).map((f) => ({ ...f, materialId: idMap[f.materialId] }));
    await db.put("notes", n);
    added++;
  }
  return { subjectId: subject.id, subjectName: subject.name, added, copies };
}
