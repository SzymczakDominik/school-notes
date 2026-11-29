// Eksport PDF (jsPDF + czcionka Liberation Serif (zamiennik Times New Roman) z polskimi znakami). Układ wielostronicowy A4.
import { parse } from "./md.js";
import { cropBlob } from "./imaging.js";

const FONT_SETS = {
  serif: { family: "LibSerif", scale: 1, files: [
    ["LiberationSerif-Regular.ttf", "normal"], ["LiberationSerif-Bold.ttf", "bold"], ["LiberationSerif-Italic.ttf", "italic"], ["LiberationSerif-BoldItalic.ttf", "bolditalic"]] },
  hand: { family: "LibHand", scale: 1.0, files: [
    ["Kalam-Regular.ttf", "normal"], ["Kalam-Bold.ttf", "bold"], ["Kalam-Regular.ttf", "italic"], ["Kalam-Bold.ttf", "bolditalic"]] },
};
const fontCache = {};

async function loadFonts(kind) {
  if (fontCache[kind]) return fontCache[kind];
  fontCache[kind] = await Promise.all(FONT_SETS[kind].files.map(async ([file, style]) => {
    const buf = new Uint8Array(await (await fetch(new URL("../fonts/" + file, import.meta.url))).arrayBuffer());
    let s = "";
    for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return [file, style, btoa(s)];
  }));
  return fontCache[kind];
}

const blobToDataUrl = (b) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });

// opts: {subject, title, body, figureFor(id) -> Promise<{blob, w, h, caption}|null>, date}
export async function buildPdf(opts) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "mm", format: "a4", compress: true });
  const kind = opts.font === "hand" ? "hand" : "serif";
  const SC = FONT_SETS[kind].scale, SERIF = FONT_SETS.serif.family, BODY = FONT_SETS[kind].family;
  // Tytuł, nagłówki i tabele zawsze w Times (Liberation Serif); treść w wybranej czcionce.
  for (const k of new Set(["serif", kind])) {
    for (const [file, style, b64] of await loadFonts(k)) {
      const vfs = k + style + "-" + file;
      doc.addFileToVFS(vfs, b64);
      doc.addFont(vfs, FONT_SETS[k].family, style);
    }
  }
  let cur = SERIF;
  const PW = 210, PH = 297, M = 18, TOP = 22, BOT = 20, CW = PW - 2 * M;
  let y = TOP;
  const font = (b, i) => doc.setFont(cur, b && i ? "bolditalic" : b ? "bold" : i ? "italic" : "normal");
  const newPage = () => { doc.addPage(); y = TOP; };
  const need = (h) => { if (y + h > PH - BOT) newPage(); };
  const COLOR = { text: [28, 28, 30], warn: [176, 96, 0], muted: [110, 110, 115], blue: [10, 102, 214] };

  // Zawija ciąg runów do szerokości; zwraca linie = tablice tokenów {t,b,i,w}
  function wrap(runs, size, width) {
    doc.setFontSize(size);
    const toks = [];
    for (const r of runs) for (const part of r.t.replace(/⁺/g, "+").replace(/⁻/g, "−").replace(/✓/g, "+").split(/(\s+)/)) if (part !== "") toks.push({ ...r, t: part });
    const lines = [[]];
    let x = 0;
    for (const tk of toks) {
      font(tk.b, tk.i);
      const w = doc.getTextWidth(tk.t);
      const isSpace = /^\s+$/.test(tk.t);
      if (x + w > width && !isSpace && lines[lines.length - 1].length) { lines.push([]); x = 0; }
      if (isSpace && x === 0) continue;
      // bardzo długie słowa — łam znakami
      if (w > width && !isSpace) {
        let chunk = "";
        for (const ch of tk.t) {
          if (doc.getTextWidth(chunk + ch) > width - x) { lines[lines.length - 1].push({ ...tk, t: chunk }); lines.push([]); x = 0; chunk = ""; }
          chunk += ch;
        }
        if (chunk) { lines[lines.length - 1].push({ ...tk, t: chunk }); x += doc.getTextWidth(chunk); }
        continue;
      }
      lines[lines.length - 1].push(tk);
      x += w;
    }
    return lines.filter((l) => l.length);
  }
  function drawLine(line, x0, baseY, size, base = {}) {
    let x = x0;
    doc.setFontSize(size);
    for (const tk of line) {
      font(tk.b || base.b, tk.i || base.i);
      const c = tk.w ? COLOR.warn : base.color || COLOR.text;
      doc.setTextColor(...c);
      doc.text(tk.t, x, baseY);
      x += doc.getTextWidth(tk.t);
    }
  }
  function paragraph(runs, { size = 11.5 * SC, x = M, width = CW, gap = 2.2, base = {}, lh = 1.45 } = {}) {
    const lines = wrap(runs, size, width);
    const step = (size * 0.3528) * lh;
    for (const ln of lines) { need(step); drawLine(ln, x, y + size * 0.3528, size, base); y += step; }
    y += gap;
  }

  // Nagłówek dokumentu
  doc.setTextColor(...COLOR.muted); font(true, false); doc.setFontSize(9);
  doc.text(String(opts.subject || "").toUpperCase(), M, y); y += 6;
  doc.setTextColor(...COLOR.text);
  paragraph([{ t: opts.title || "Notatka", b: true }], { size: 22, gap: 1, lh: 1.25 });
  doc.setTextColor(...COLOR.muted); font(false, false); doc.setFontSize(9);
  doc.text((opts.lecture ? "Zajęcia: " + opts.lecture + "  ·  " : "") + "Wygenerowano: " + (opts.date || new Date().toLocaleDateString("pl-PL")), M, y + 1.5); y += 7;
  doc.setDrawColor(210); doc.line(M, y, PW - M, y); y += 5;

  cur = BODY;
  for (const b of parse(opts.body)) {
    if (b.type === "h") {
      const size = [0, 17, 15, 13, 12][b.level] || 12;
      y += b.level <= 2 ? 3 : 1.5;
      need(size * 0.3528 * 2.5);
      cur = SERIF; paragraph(b.runs.map((r) => ({ ...r, b: true })), { size, gap: 1.5, lh: 1.3 }); cur = BODY;
    } else if (b.type === "p") {
      paragraph(b.runs, b.caption ? { size: 9 * SC, base: { i: true, color: COLOR.muted }, gap: 3 } : {});
    } else if (b.type === "quote") {
      const QS = 10 * SC;
      const lines = wrap(b.runs, QS, CW - 8);
      const step = QS * 0.3528 * 1.4;
      need(Math.min(lines.length, 3) * step + 4);
      let top = y;
      for (const ln of lines) {
        if (y + step > PH - BOT) { doc.setDrawColor(...COLOR.blue); doc.setLineWidth(0.8); doc.line(M + 1, top, M + 1, y); newPage(); top = y; }
        drawLine(ln, M + 5, y + QS * 0.3528, QS); y += step;
      }
      doc.setDrawColor(...COLOR.blue); doc.setLineWidth(0.8); doc.line(M + 1, top, M + 1, y); doc.setLineWidth(0.2);
      y += 3;
    } else if (b.type === "hr") {
      need(4); doc.setDrawColor(210); doc.line(M, y + 1, PW - M, y + 1); y += 4;
    } else if (b.type === "list") {
      let n = 0;
      for (const it of b.items) {
        n = it.n || n + 1;
        const ind = 6 + it.level * 5;
        const marker = b.ordered ? n + "." : it.level ? "–" : "•";
        const LS = 11.5 * SC;
        const lines = wrap(it.runs, LS, CW - ind);
        const step = LS * 0.3528 * 1.4;
        need(step);
        doc.setTextColor(...COLOR.text); font(false, false); doc.setFontSize(LS);
        doc.text(marker, M + ind - 5, y + LS * 0.3528);
        for (const ln of lines) { need(step); drawLine(ln, M + ind, y + LS * 0.3528, LS); y += step; }
        y += 0.8;
      }
      y += 1.5;
    } else if (b.type === "table") {
      cur = SERIF; drawTable(b); cur = BODY;
    } else if (b.type === "fig") {
      const f = await opts.figureFor(b.id);
      if (!f) { paragraph([{ t: `[brak ilustracji ${b.id} — do sprawdzenia]`, w: true }], { size: 9 * SC }); continue; }
      let w = Math.min(CW, f.w * 0.2646 * (f.w > 1200 ? 0.6 : 0.8)), h = (w * f.h) / f.w;
      const maxH = PH - TOP - BOT - 12;
      if (h > maxH) { h = maxH; w = (h * f.w) / f.h; }
      w = Math.min(w, CW);
      h = (w * f.h) / f.w;
      need(h + 2);
      doc.addImage(await blobToDataUrl(f.blob), "JPEG", M + (CW - w) / 2, y, w, h, undefined, "FAST");
      doc.setDrawColor(215); doc.rect(M + (CW - w) / 2, y, w, h);
      y += h + 2.5;
    }
  }

  function drawTable(t) {
    const cols = t.head.length;
    const size = 9.5, pad = 1.6, step = size * 0.3528 * 1.35;
    // szerokości kolumn proporcjonalne do długości tekstu (z ograniczeniem)
    const len = Array.from({ length: cols }, (_, c) => Math.max(6, Math.min(40, Math.max(t.head[c].map((r) => r.t).join("").length, ...t.rows.map((r) => (r[c] || []).map((x) => x.t).join("").length)))));
    const sum = len.reduce((a, b) => a + b, 0);
    const widths = len.map((l) => Math.max(14, (l / sum) * CW));
    const k = CW / widths.reduce((a, b) => a + b, 0);
    for (let i = 0; i < widths.length; i++) widths[i] *= k;
    const drawRow = (cells, head) => {
      const wrapped = cells.map((c, i) => wrap(head ? c.map((r) => ({ ...r, b: true })) : c, size, widths[i] - 2 * pad));
      const h = Math.max(...wrapped.map((l) => l.length), 1) * step + 2 * pad;
      if (y + h > PH - BOT) newPage();
      let x = M;
      wrapped.forEach((lines, i) => {
        if (head) { doc.setFillColor(238, 240, 245); doc.rect(x, y, widths[i], h, "F"); }
        doc.setDrawColor(190); doc.rect(x, y, widths[i], h);
        lines.forEach((ln, li) => drawLine(ln, x + pad, y + pad + size * 0.3528 + li * step, size));
        x += widths[i];
      });
      y += h;
    };
    y += 1;
    drawRow(t.head, true);
    t.rows.forEach((r) => drawRow(Array.from({ length: cols }, (_, i) => r[i] || []), false));
    y += 4;
  }

  cur = SERIF;
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p); doc.setFontSize(8); font(false, false); doc.setTextColor(...COLOR.muted);
    { const ft = `${opts.subject} · ${opts.title}`; doc.text(ft.length > 70 ? ft.slice(0, 69) + "…" : ft, M, PH - 10); }
    doc.text(`Str. ${p}/${total}`, PW - M, PH - 10, { align: "right" });
  }
  return doc.output("blob");
}

export async function figureCrop(material, rect) {
  const c = await cropBlob(material.blob, rect, 1600);
  return c;
}
