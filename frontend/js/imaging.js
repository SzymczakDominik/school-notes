// Obrazy: import zdjęć (z poprawną orientacją EXIF), obrót, import PDF (pdf.js), kadrowanie.
const MAX_SIDE = 2000;
const THUMB = 360;

function canvasToBlob(c, q = 0.86) {
  return new Promise((res) => c.toBlob((b) => res(b), "image/jpeg", q));
}

async function toBitmap(blob) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(blob, { imageOrientation: "from-image" }); } catch (_) { /* fallback */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); }
}

function drawScaled(src, w, h, maxSide, rotate = 0) {
  const s = Math.min(1, maxSide / Math.max(w, h));
  const tw = Math.round(w * s), th = Math.round(h * s);
  const c = document.createElement("canvas");
  const swap = rotate % 180 !== 0;
  c.width = swap ? th : tw;
  c.height = swap ? tw : th;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.drawImage(src, -tw / 2, -th / 2, tw, th);
  return c;
}

async function pack(c) {
  const blob = await canvasToBlob(c);
  const t = document.createElement("canvas");
  const s = Math.min(1, THUMB / Math.max(c.width, c.height));
  t.width = Math.round(c.width * s);
  t.height = Math.round(c.height * s);
  t.getContext("2d").drawImage(c, 0, 0, t.width, t.height);
  const thumb = await canvasToBlob(t, 0.75);
  return { blob, thumb, w: c.width, h: c.height };
}

export async function imageFileToMaterial(file) {
  const bmp = await toBitmap(file);
  const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
  const out = await pack(drawScaled(bmp, w, h, MAX_SIDE));
  if (bmp.close) bmp.close();
  return { ...out, name: file.name || "zdjęcie", source: "image" };
}

export async function rotateMaterial(m) {
  const bmp = await toBitmap(m.blob);
  const w = bmp.width, h = bmp.height;
  const out = await pack(drawScaled(bmp, w, h, MAX_SIDE, 90));
  if (bmp.close) bmp.close();
  return out;
}

let pdfjs;
export async function loadPdfjs() {
  if (!pdfjs) {
    pdfjs = await import("../vendor/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;
  }
  return pdfjs;
}

// onPage(material) wywoływane po każdej stronie, aby zapisać ją od razu (oszczędza pamięć)
export async function importPdf(file, onPage, onProgress) {
  const lib = await loadPdfjs();
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await lib.getDocument({ data }).promise;
  for (let i = 1; i <= pdf.numPages; i++) {
    onProgress && onProgress(i, pdf.numPages);
    const page = await pdf.getPage(i);
    const v1 = page.getViewport({ scale: 1 });
    const scale = Math.min(3, MAX_SIDE / Math.max(v1.width, v1.height));
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const out = await pack(c);
    page.cleanup();
    c.width = c.height = 0;
    await onPage({ ...out, name: `${file.name} — str. ${i}`, source: "pdf" });
  }
  await pdf.destroy();
  return pdf.numPages;
}

export async function blobToBase64(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
  return btoa(s);
}

// rect: {x,y,w,h} znormalizowane 0..1; zwraca Blob JPEG
export async function cropBlob(blob, rect, maxSide = 1600) {
  const bmp = await toBitmap(blob);
  const W = bmp.width, H = bmp.height;
  const r = rect || { x: 0, y: 0, w: 1, h: 1 };
  const sx = Math.round(r.x * W), sy = Math.round(r.y * H);
  const sw = Math.max(1, Math.round(r.w * W)), sh = Math.max(1, Math.round(r.h * H));
  const s = Math.min(1, maxSide / Math.max(sw, sh));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(sw * s));
  c.height = Math.max(1, Math.round(sh * s));
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, c.width, c.height);
  if (bmp.close) bmp.close();
  return { blob: await canvasToBlob(c, 0.88), w: c.width, h: c.height };
}

// obrót prostokąta o 90° w prawo wraz z obrazem
export const rotateRect90 = (r) => ({ x: 1 - r.y - r.h, y: r.x, w: r.h, h: r.w });
