import { diagramSvg } from "./diagram.js";
// Minimalny parser Markdown -> bloki. Używany do podglądu (DOM) i do eksportu PDF.
const MARK = /\[(?:do weryfikacji|nieczytelne|dane pominięte)\]/i;

export function inline(text, base = {}) {
  const out = [];
  const re = /(\*\*[^*]+?\*\*|\*[^*\s][^*]*?\*|\[(?:do weryfikacji|nieczytelne|dane pominięte)\])/gi;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ ...base, t: text.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith("**")) out.push(...inline(tok.slice(2, -2), { ...base, b: true }));
    else if (tok.startsWith("*")) out.push(...inline(tok.slice(1, -1), { ...base, i: true }));
    else out.push({ ...base, t: tok, w: true });
    last = m.index + tok.length;
  }
  if (last < text.length) out.push({ ...base, t: text.slice(last) });
  return out.filter((r) => r.t);
}

const splitRow = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function parse(md) {
  const lines = (md || "").replace(/\r/g, "").split("\n");
  const blocks = [];
  let para = [];
  const flush = () => {
    if (para.length) {
      const text = para.join(" ").trim();
      if (text) {
        const runs = inline(text), caption = /^(Rys|Fot)\./i.test(text);
        const blk = { type: "p", runs, caption };
        const f = runs[0];
        if (!caption && f && f.b && !f.i && f.t.length <= 60 && /[.:]\s*$/.test(f.t) && runs.length > 1) {
          blk.label = [{ ...f }];
          const rest = runs.slice(1).map((r) => ({ ...r }));
          rest[0].t = rest[0].t.replace(/^\s+/, "");
          blk.rest = rest.filter((r) => r.t);
        }
        blocks.push(blk);
      }
      para = [];
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const l = raw.trim();
    let m;
    if (!l) { flush(); continue; }
    if ((m = l.match(/^\{\{fig:([\w.\-]+)(?:\|(\d+))?\}\}$/))) { flush(); blocks.push({ type: "fig", id: m[1], width: m[2] ? +m[2] : null }); continue; }
    if ((m = l.match(/^\{\{svg:(flow|cycle|hub)\|(\d+)\|(.*)\}\}$/))) { flush(); blocks.push({ type: "svg", kind: m[1], width: +m[2], labels: m[3].split(";").map((x) => x.trim()).filter(Boolean) }); continue; }
    if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { flush(); blocks.push({ type: "h", level: m[1].length, runs: inline(m[2]) }); continue; }
    if (/^(-{3,}|\*{3,})$/.test(l)) { flush(); blocks.push({ type: "hr" }); continue; }
    if (l.startsWith("|") && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flush();
      const head = splitRow(l);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) { rows.push(splitRow(lines[i])); i++; }
      i--;
      blocks.push({ type: "table", head: head.map((c) => inline(c)), rows: rows.map((r) => r.map((c) => inline(c))) });
      continue;
    }
    if (l.startsWith(">")) {
      flush();
      const q = [l.replace(/^>\s?/, "")];
      while (i + 1 < lines.length && lines[i + 1].trim().startsWith(">")) { i++; q.push(lines[i].trim().replace(/^>\s?/, "")); }
      blocks.push({ type: "quote", runs: inline(q.join(" ").trim()) });
      continue;
    }
    if ((m = raw.match(/^(\s*)([-*•]|\d+[.)])\s+(.*)$/))) {
      flush();
      const ordered = /\d/.test(m[2]);
      const item = { level: Math.min(2, Math.floor(m[1].replace(/\t/g, "  ").length / 2)), runs: inline(m[3]), n: ordered ? parseInt(m[2], 10) : null };
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === "list" && prev.ordered === ordered) prev.items.push(item);
      else blocks.push({ type: "list", ordered, items: [item] });
      continue;
    }
    para.push(l);
  }
  flush();
  return blocks;
}

function runsToDom(runs, parent) {
  for (const r of runs) {
    let node = document.createTextNode(r.t);
    if (r.w) { const mk = document.createElement("mark"); mk.appendChild(node); node = mk; }
    if (r.b) { const b = document.createElement("strong"); b.appendChild(node); node = b; }
    if (r.i) { const e = document.createElement("em"); e.appendChild(node); node = e; }
    parent.appendChild(node);
  }
}

// ctx.figure(id) -> Promise<{url, caption}|null>
export function renderDom(md, ctx = {}) {
  const root = document.createElement("div");
  root.className = "doc";
  for (const b of parse(md)) {
    let el;
    if (b.type === "h") { el = document.createElement("h" + Math.min(4, b.level + 1 > 4 ? 4 : b.level)); runsToDom(b.runs, el); }
    else if (b.type === "p" && b.label && ctx.layout === "study") {
      el = document.createElement("div"); el.className = "row";
      const lab = document.createElement("div"); lab.className = "lab"; runsToDom(b.label, lab);
      const tx = document.createElement("p"); tx.className = "txt"; runsToDom(b.rest, tx);
      el.append(lab, tx);
    }
    else if (b.type === "p") { el = document.createElement("p"); if (b.caption) el.className = "cap"; runsToDom(b.runs, el); }
    else if (b.type === "quote") { el = document.createElement("blockquote"); runsToDom(b.runs, el); }
    else if (b.type === "hr") el = document.createElement("hr");
    else if (b.type === "list") {
      el = document.createElement(b.ordered ? "ol" : "ul");
      for (const it of b.items) { const li = document.createElement("li"); if (it.level) li.style.marginLeft = it.level * 16 + "px"; runsToDom(it.runs, li); el.appendChild(li); }
    } else if (b.type === "table") {
      el = document.createElement("table");
      const th = el.createTHead().insertRow();
      b.head.forEach((c) => { const x = document.createElement("th"); runsToDom(c, x); th.appendChild(x); });
      const tb = el.createTBody();
      b.rows.forEach((r) => { const tr = tb.insertRow(); r.forEach((c) => { const td = tr.insertCell(); runsToDom(c, td); }); });
    } else if (b.type === "svg") {
      el = document.createElement("figure"); el.className = "dg"; el.style.width = (b.width || 80) + "%"; el.style.marginInline = "auto";
      el.innerHTML = diagramSvg(b.kind, b.labels).svg;
    } else if (b.type === "fig") {
      el = document.createElement("figure");
      if (b.width) { el.style.width = b.width + "%"; el.style.marginInline = "auto"; }
      const img = document.createElement("img");
      img.alt = "Ilustracja ze źródła";
      el.appendChild(img);
      Promise.resolve(ctx.figure && ctx.figure(b.id)).then((f) => {
        if (f) img.src = f.url; else { img.remove(); el.textContent = "[brak ilustracji: " + b.id + " — do sprawdzenia]"; el.className = "cap"; }
      });
    }
    if (el) root.appendChild(el);
  }
  if (!root.childNodes.length) {
    const p = document.createElement("p");
    p.className = "cap";
    p.textContent = "Ta notatka jest jeszcze pusta.";
    root.appendChild(p);
  }
  return root;
}

/* ---------- serializacja bloków z powrotem do Markdown ---------- */
export function runsToMd(runs) {
  const merged = [];
  for (const r of runs || []) {
    const last = merged[merged.length - 1];
    if (last && !!last.b === !!r.b && !!last.i === !!r.i && !!last.w === !!r.w) last.t += r.t; else merged.push({ ...r });
  }
  let out = "";
  for (const r of merged) {
    const t = r.t.replace(/\s*\n\s*/g, " ");
    if (r.w || (!r.b && !r.i)) { out += t; continue; }
    const m = t.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const core = m[2].replace(/\*/g, "");
    out += m[1] + (core ? (r.b ? "**" + core + "**" : "*" + core + "*") : "") + m[3];
  }
  return out;
}
const cellMd = (c) => runsToMd(c).replace(/\|/g, "/");
export function blockToMd(b) {
  switch (b.type) {
    case "h": return "#".repeat(b.level) + " " + runsToMd(b.runs);
    case "p": return runsToMd(b.runs);
    case "quote": return "> " + runsToMd(b.runs);
    case "hr": return "---";
    case "list": { let n = 0; return b.items.map((it) => { n = it.n || n + 1; return "  ".repeat(it.level || 0) + (b.ordered ? n + ". " : "- ") + runsToMd(it.runs); }).join("\n"); }
    case "table": return ["| " + b.head.map(cellMd).join(" | ") + " |", "|" + b.head.map(() => "---").join("|") + "|", ...b.rows.map((r) => "| " + b.head.map((_, i) => cellMd(r[i] || [])).join(" | ") + " |")].join("\n");
    case "fig": return `{{fig:${b.id}${b.width ? "|" + b.width : ""}}}`;
    case "svg": return `{{svg:${b.kind}|${b.width || 80}|${(b.labels || []).join(";")}}}`;
  }
  return "";
}
const isEmptyBlock = (b) => (b.type === "p" || b.type === "h" || b.type === "quote") && !runsToMd(b.runs).trim();
export const blocksToMd = (blocks) => blocks.filter((b) => !isEmptyBlock(b)).map(blockToMd).join("\n\n") + "\n";
