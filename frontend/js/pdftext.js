// Import PDF „do edycji”: tekst wyciągany lokalnie (bez AI i bez wysyłania na serwer) i zamieniany na Markdown.
import { loadPdfjs } from "./imaging.js";

const BULLET = /^[•●▪◦·∙‣▶►■□\-–—]\s+/;

export async function extractPdfMarkdown(file, onProgress) {
  const lib = await loadPdfjs();
  const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages = [];
  const sizes = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress && onProgress(p, pdf.numPages);
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const items = tc.items.filter((it) => it.str && it.str.trim()).map((it) => ({ s: it.str, x: it.transform[4], y: it.transform[5], h: Math.abs(it.transform[3]) || it.height || 10, w: it.width || 0 }));
    // grupowanie w wiersze
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const it of items) {
      const ln = lines.find((l) => Math.abs(l.y - it.y) < Math.max(2, it.h * 0.35));
      if (ln) ln.items.push(it); else lines.push({ y: it.y, items: [it] });
    }
    const out = lines.map((l) => {
      l.items.sort((a, b) => a.x - b.x);
      let t = "", end = null;
      for (const it of l.items) { if (end != null && it.x - end > it.h * 0.15 && !/\s$/.test(t)) t += " "; t += it.s; end = it.x + it.w; }
      const size = Math.max(...l.items.map((i) => i.h));
      sizes.push([size, t.length]);
      return { y: l.y, text: t.replace(/\s+/g, " ").trim(), size };
    }).filter((l) => l.text);
    pages.push(out);
    page.cleanup();
  }
  await pdf.destroy();

  // rozmiar tekstu podstawowego = mediana ważona długością
  const bySize = new Map();
  sizes.forEach(([s, n]) => bySize.set(Math.round(s * 2) / 2, (bySize.get(Math.round(s * 2) / 2) || 0) + n));
  const body = [...bySize.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 11;

  // powtarzające się nagłówki/stopki (po usunięciu cyfr) odrzucamy
  const norm = (t) => t.replace(/\d+/g, "#").toLowerCase();
  const freq = new Map();
  pages.forEach((ls) => new Set([ls[0], ls[ls.length - 1]].filter(Boolean).map((l) => norm(l.text))).forEach((k) => freq.set(k, (freq.get(k) || 0) + 1)));
  const junk = (t) => pages.length > 2 && (freq.get(norm(t)) || 0) >= Math.max(3, pages.length * 0.5);

  const result = [];
  let title = "";
  pages.forEach((ls, pi) => {
    const lines = ls.filter((l, i) => !((i === 0 || i === ls.length - 1) && junk(l.text)));
    const md = [];
    let para = null, prevY = null, prevSize = body;
    const flush = () => { if (para) { md.push(para); para = null; } };
    for (const l of lines) {
      const ratio = l.size / body;
      const gap = prevY == null ? 0 : prevY - l.y;
      if (ratio >= 1.25 && l.text.length < 110) {
        flush();
        const level = ratio >= 1.6 ? "##" : "###";
        if (!title && level === "##") title = l.text;
        md.push(`${level} ${l.text}`);
      } else if (BULLET.test(l.text)) { flush(); md.push("- " + l.text.replace(BULLET, "")); }
      else if (/^\d+[.)]\s/.test(l.text)) { flush(); md.push(l.text.replace(/^(\d+)\)/, "$1.")); }
      else if (para && gap < prevSize * 1.9 && !/^(- |\d+\. )/.test(md[md.length - 1] || "")) para = para.replace(/-$/, "") + (/-$/.test(para) ? "" : " ") + l.text;
      else { flush(); para = l.text; }
      prevY = l.y; prevSize = l.size;
    }
    flush();
    // sąsiednie punkty łączymy w jedną listę (bez pustej linii)
    let text = "";
    md.forEach((b, k) => { text += k ? (b.startsWith("- ") && md[k - 1].startsWith("- ") ? "\n" : "\n\n") : ""; text += b; });
    result.push({ text, chars: lines.reduce((n, l) => n + l.text.length, 0) });
  });
  return { title, pages: result };
}
