// Edytor blokowy notatki: sekcje, akapity, listy, tabele, ilustracje (szerokość), schematy SVG, komentarze.
// Źródłem prawdy pozostaje Markdown (note.body); edytor parsuje go na bloki i serializuje z powrotem.
import { parse, blocksToMd, runsToMd, inline } from "./md.js";
import { diagramSvg } from "./diagram.js";

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v === true) e.setAttribute(k, ""); else e.setAttribute(k, v); }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(kid));
  return e;
};

function domToRuns(root) {
  const out = [];
  const walk = (n, st) => {
    if (n.nodeType === 3) { if (n.nodeValue) out.push({ ...st, t: n.nodeValue.replace(/ /g, " ") }); return; }
    if (n.nodeType !== 1) return;
    const tag = n.tagName;
    if (tag === "BR") { out.push({ ...st, t: " " }); return; }
    const s2 = { ...st };
    if (tag === "STRONG" || tag === "B" || /bold|[6-9]00/.test(n.style?.fontWeight || "")) s2.b = true;
    if (tag === "EM" || tag === "I" || n.style?.fontStyle === "italic") s2.i = true;
    const block = tag === "DIV" || tag === "P";
    if (block && out.length) out.push({ ...st, t: " " });
    for (const c of n.childNodes) walk(c, s2);
  };
  for (const c of root.childNodes) walk(c, {});
  return inline(runsToMd(out));
}

function runsToDom(runs, parent) {
  for (const r of runs) {
    let node = document.createTextNode(r.t);
    if (r.w) { const m = document.createElement("mark"); m.append(node); node = m; }
    if (r.b) { const b = document.createElement("strong"); b.append(node); node = b; }
    if (r.i) { const i = document.createElement("em"); i.append(node); node = i; }
    parent.append(node);
  }
}

const TYPES = [
  ["p", "Akapit"], ["label", "Akapit z etykietą"], ["h2", "Sekcja (nagłówek)"], ["h3", "Podsekcja"], ["ul", "Punkty"], ["ol", "Numeracja"], ["quote", "Cytat"], ["comment", "Komentarz"],
];

// ctx: { md, figure(id)->Promise, askFigure(posMd, cb), sheet(title, items), confirm, onChange(md), layout, toast }
export function mountEditor(ctx) {
  let blocks = parse(ctx.md);
  if (!blocks.length) blocks = [{ type: "p", runs: [] }];
  let active = -1, hist = [], lastSnap = 0, timer;
  const md = () => blocksToMd(blocks);
  const root = el("div", { class: "doc editor-doc" + (ctx.layout === "hand" ? " hand" : "") + (ctx.layout === "study" ? " study" : "") });
  const wrap = el("div", { class: "ed" });

  const emit = () => { clearTimeout(timer); timer = setTimeout(() => ctx.onChange(md()), 300); };
  const flush = () => { clearTimeout(timer); ctx.onChange(md()); };
  const snap = (force) => { const now = Date.now(); if (force || now - lastSnap > 1500) { const m = md(); if (hist[hist.length - 1] !== m) hist.push(m); if (hist.length > 60) hist.shift(); lastSnap = now; } };
  snap(true);
  const structural = (focusIdx, atEnd = true) => { snap(true); draw(); flush(); if (focusIdx != null) focusBlock(focusIdx, atEnd); };

  function focusBlock(i, atEnd = true) {
    i = Math.max(0, Math.min(blocks.length - 1, i));
    const host = root.children[i]; if (!host) return;
    setActive(i);
    const ed = host.querySelector("[contenteditable=true]");
    if (ed) { ed.focus(); const r = document.createRange(); r.selectNodeContents(ed); r.collapse(!atEnd); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    host.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function setActive(i) { active = i; [...root.children].forEach((c, k) => c.classList.toggle("active", k === i)); }

  const newBlock = (t) => ({
    p: () => ({ type: "p", runs: [] }),
    label: () => ({ type: "p", runs: inline("**Etykieta.** ") }),
    h2: () => ({ type: "h", level: 2, runs: [] }), h3: () => ({ type: "h", level: 3, runs: [] }),
    ul: () => ({ type: "list", ordered: false, items: [{ level: 0, runs: [], n: null }] }), ol: () => ({ type: "list", ordered: true, items: [{ level: 0, runs: [], n: 1 }] }),
    quote: () => ({ type: "quote", runs: [] }), comment: () => ({ type: "quote", runs: inline("**Komentarz:** ") }),
    table: () => ({ type: "table", head: [inline("Kolumna 1"), inline("Kolumna 2")], rows: [[[], []], [[], []]] }),
    flow: () => ({ type: "svg", kind: "flow", width: 85, labels: ["Krok 1", "Krok 2", "Krok 3"] }),
    cycle: () => ({ type: "svg", kind: "cycle", width: 70, labels: ["Faza 1", "Faza 2", "Faza 3"] }),
    hub: () => ({ type: "svg", kind: "hub", width: 80, labels: ["Pojęcie", "Element 1", "Element 2", "Element 3"] }),
  }[t]());

  function insertAt(i, b) { blocks.splice(i, 0, b); structural(i); }

  function addMenu(after) {
    ctx.sheet("Dodaj", [
      ...TYPES.map(([k, l]) => ({ label: l, run: () => insertAt(after + 1, newBlock(k)) })),
      { label: "Tabela", run: () => insertAt(after + 1, newBlock("table")) },
      { label: "Ilustracja ze zdjęcia", run: () => { const pos = blocksToMd(blocks.slice(0, after + 1)).length; ctx.askFigure(blocksToMd(blocks), pos); } },
      { label: "Schemat: przepływ (strzałki)", run: () => insertAt(after + 1, newBlock("flow")) },
      { label: "Schemat: cykl", run: () => insertAt(after + 1, newBlock("cycle")) },
      { label: "Schemat: pojęcie i elementy", run: () => insertAt(after + 1, newBlock("hub")) },
    ]);
  }

  function toType(i, t) {
    const b = blocks[i];
    const runs = b.runs || (b.items ? b.items.flatMap((x) => x.runs) : []);
    const nb = newBlock(t === "label" || t === "comment" ? "p" : t);
    if (nb.type === "list") nb.items = b.items ? b.items : [{ level: 0, runs, n: t === "ol" ? 1 : null }];
    else if (t === "label") nb.runs = /^\*\*/.test(runsToMd(runs)) ? runs : inline("**Etykieta.** " + runsToMd(runs));
    else if (t === "comment") nb.runs = inline("**Komentarz:** " + runsToMd(runs).replace(/^\*\*Komentarz:\*\*\s*/, ""));
    else nb.runs = runs;
    if (nb.type === "list") nb.ordered = t === "ol";
    blocks[i] = nb; structural(i);
  }
  function sectionRange(i) { let j = i + 1; while (j < blocks.length && !(blocks[j].type === "h" && blocks[j].level <= blocks[i].level)) j++; return [i, j]; }
  function move(i, dir) {
    if (dir < 0 && i > 0) { [blocks[i - 1], blocks[i]] = [blocks[i], blocks[i - 1]]; structural(i - 1); }
    else if (dir > 0 && i < blocks.length - 1) { [blocks[i + 1], blocks[i]] = [blocks[i], blocks[i + 1]]; structural(i + 1); }
  }
  function moveSection(i, dir) {
    const [a, b] = sectionRange(i);
    if (dir < 0) { let p = a - 1; while (p > 0 && !(blocks[p].type === "h" && blocks[p].level <= blocks[a].level)) p--; if (a === 0 || p < 0) return; const seg = blocks.splice(a, b - a); blocks.splice(p, 0, ...seg); structural(p); }
    else { if (b >= blocks.length) return; const [, e] = sectionRange(b); const seg = blocks.splice(a, b - a); blocks.splice(a + (e - b), 0, ...seg); structural(a + (e - b)); }
  }
  async function remove(i) {
    const b = blocks[i];
    const hasContent = !(b.runs && !runsToMd(b.runs).trim());
    if (hasContent && !(await ctx.confirm({ title: "Usunąć blok?", text: "Tego bloku nie będzie w notatce.", ok: "Usuń", danger: true }))) return;
    blocks.splice(i, 1); if (!blocks.length) blocks.push({ type: "p", runs: [] }); structural(Math.min(i, blocks.length - 1));
  }
  function blockMenu(i) {
    const b = blocks[i];
    const items = [
      { label: "Przenieś w górę", run: () => move(i, -1) }, { label: "Przenieś w dół", run: () => move(i, 1) },
    ];
    if (b.type === "h") items.push({ label: "Przenieś całą sekcję w górę", run: () => moveSection(i, -1) }, { label: "Przenieś całą sekcję w dół", run: () => moveSection(i, 1) });
    if (b.runs && b.type !== "table" || b.type === "list") items.push(...TYPES.map(([k, l]) => ({ label: "Zmień na: " + l, run: () => toType(i, k) })));
    items.push({ label: "Duplikuj", run: () => { blocks.splice(i + 1, 0, JSON.parse(JSON.stringify(b))); structural(i + 1); } },
      { label: "Usuń", danger: true, run: () => remove(i) });
    ctx.sheet("Blok", items);
  }

  const editable = (tag, runs, i, extra = {}) => {
    const e = el(tag, { contenteditable: "true", spellcheck: "true", lang: "pl", class: "ce", ...extra });
    runsToDom(runs, e);
    e.addEventListener("input", () => { snap(); emit(); });
    e.addEventListener("focus", () => setActive(i));
    return e;
  };
  const caretAtStart = (e) => { const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return false; const r = s.getRangeAt(0).cloneRange(); r.selectNodeContents(e); r.setEnd(s.getRangeAt(0).startContainer, s.getRangeAt(0).startOffset); return r.toString() === ""; };

  function textBlock(b, i) {
    const tag = b.type === "h" ? "h" + Math.min(4, b.level) : b.type === "quote" ? "blockquote" : "p";
    const e = editable(tag, b.runs, i, { "data-ph": b.type === "h" ? "Tytuł sekcji" : "Pisz tutaj…", class: "ce" + (b.type === "p" && /^(Rys|Fot)\./i.test(runsToMd(b.runs)) ? " cap" : "") });
    const sync = () => { b.runs = domToRuns(e); };
    e.addEventListener("input", sync); e.addEventListener("blur", sync);
    e.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); sync(); blocks.splice(i + 1, 0, { type: "p", runs: [] }); structural(i + 1); }
      else if (ev.key === "Backspace" && !runsToMd(domToRuns(e)).trim() && blocks.length > 1) { ev.preventDefault(); blocks.splice(i, 1); structural(Math.max(0, i - 1)); }
    });
    return e;
  }
  function listBlock(b, i) {
    const l = el(b.ordered ? "ol" : "ul");
    const build = () => {
      l.replaceChildren();
      b.items.forEach((it, k) => {
        const li = editable("li", it.runs, i, { "data-ph": "Punkt" });
        if (it.level) li.style.marginLeft = it.level * 18 + "px";
        const sync = () => { it.runs = domToRuns(li); };
        li.addEventListener("input", sync); li.addEventListener("blur", sync);
        li.addEventListener("keydown", (ev) => {
          if (ev.key === "Enter") { ev.preventDefault(); sync(); if (!runsToMd(it.runs).trim()) { b.items.splice(k, 1); if (!b.items.length) blocks.splice(i, 1, { type: "p", runs: [] }); else blocks.splice(i + 1, 0, { type: "p", runs: [] }); structural(i + (b.items.length ? 1 : 0)); return; } b.items.splice(k + 1, 0, { level: it.level, runs: [], n: null }); snap(true); build(); emit(); l.children[k + 1].focus(); }
          else if (ev.key === "Tab") { ev.preventDefault(); it.level = Math.max(0, Math.min(2, it.level + (ev.shiftKey ? -1 : 1))); li.style.marginLeft = it.level * 18 + "px"; emit(); }
          else if (ev.key === "Backspace" && !runsToMd(domToRuns(li)).trim() && b.items.length > 1) { ev.preventDefault(); b.items.splice(k, 1); build(); emit(); (l.children[Math.max(0, k - 1)]).focus(); }
        });
        l.append(li);
      });
    };
    build();
    return l;
  }
  function tableBlock(b, i) {
    const t = el("table", { class: "etable" });
    const cell = (tag, runs, r, c) => { const e = editable(tag, runs, i); const sync = () => { const v = domToRuns(e); if (r < 0) b.head[c] = v; else b.rows[r][c] = v; }; e.addEventListener("input", sync); e.addEventListener("blur", sync); return e; };
    const build = () => {
      t.replaceChildren();
      const hr = t.createTHead().insertRow(); b.head.forEach((h, c) => hr.append(cell("th", h, -1, c)));
      const tb = t.createTBody(); b.rows.forEach((row, r) => { const tr = tb.insertRow(); b.head.forEach((_, c) => tr.append(cell("td", row[c] || [], r, c))); });
    };
    build();
    const btn = (label, fn) => el("button", { class: "mini", type: "button", onclick: () => { fn(); snap(true); build(); emit(); } }, label);
    const tools = el("div", { class: "eb-extra" },
      btn("+ wiersz", () => b.rows.push(b.head.map(() => []))), btn("− wiersz", () => { if (b.rows.length > 1) b.rows.pop(); }),
      btn("+ kolumna", () => { if (b.head.length < 6) { b.head.push(inline("Kolumna")); b.rows.forEach((r) => r.push([])); } }), btn("− kolumna", () => { if (b.head.length > 1) { b.head.pop(); b.rows.forEach((r) => r.pop()); } }));
    return [el("div", { class: "tscroll" }, t), tools];
  }
  function figBlock(b, i) {
    const f = el("figure"); f.style.width = (b.width || 100) + "%"; f.style.marginInline = "auto";
    const img = el("img", { alt: "Ilustracja" }); f.append(img);
    Promise.resolve(ctx.figure(b.id)).then((r) => { if (r) img.src = r.url; else f.textContent = "[brak ilustracji " + b.id + "]"; });
    const rng = el("input", { type: "range", min: 20, max: 100, step: 5, value: b.width || 100, "aria-label": "Szerokość ilustracji" });
    const lab = el("span", { class: "m" }, (b.width || 100) + "%");
    rng.addEventListener("input", () => { b.width = +rng.value; f.style.width = b.width + "%"; lab.textContent = b.width + "%"; emit(); });
    return [f, el("div", { class: "eb-extra" }, el("span", {}, "Szerokość"), rng, lab)];
  }
  function svgBlock(b, i) {
    const f = el("figure", { class: "dg" }); f.style.marginInline = "auto";
    const paint = () => { f.style.width = b.width + "%"; f.innerHTML = diagramSvg(b.kind, b.labels).svg; };
    paint();
    const ta = el("textarea", { class: "field dgtext", rows: Math.min(8, b.labels.length + 1), "aria-label": "Etykiety schematu, jedna w wierszu" });
    ta.value = b.labels.join("\n");
    ta.addEventListener("input", () => { b.labels = ta.value.split("\n").map((x) => x.replace(/[;|{}]/g, " ").trim()).filter(Boolean); paint(); emit(); });
    ta.addEventListener("focus", () => setActive(i));
    const sel = el("select", { class: "field mini-sel", "aria-label": "Rodzaj schematu" }, ...[["flow", "Przepływ"], ["cycle", "Cykl"], ["hub", "Pojęcie + elementy"]].map(([k, l]) => el("option", { value: k, selected: k === b.kind }, l)));
    sel.addEventListener("change", () => { b.kind = sel.value; paint(); emit(); });
    const rng = el("input", { type: "range", min: 30, max: 100, step: 5, value: b.width, "aria-label": "Szerokość schematu" });
    rng.addEventListener("input", () => { b.width = +rng.value; paint(); emit(); });
    return [f, el("div", { class: "eb-extra col" }, el("div", { class: "m" }, "Etykiety (jedna w wierszu" + (b.kind === "hub" ? ", pierwsza = pojęcie główne" : "") + ")"), ta, el("div", { class: "eb-extra" }, sel, el("span", {}, "Szerokość"), rng))];
  }

  function draw() {
    root.replaceChildren();
    blocks.forEach((b, i) => {
      let inner;
      if (b.type === "h" || b.type === "p" || b.type === "quote") inner = [textBlock(b, i)];
      else if (b.type === "list") inner = [listBlock(b, i)];
      else if (b.type === "table") inner = tableBlock(b, i);
      else if (b.type === "fig") inner = figBlock(b, i);
      else if (b.type === "svg") inner = svgBlock(b, i);
      else inner = [el("hr")];
      const strip = el("div", { class: "eb-strip" },
        el("button", { class: "mini", type: "button", "aria-label": "W górę", onclick: () => move(i, -1) }, "↑"),
        el("button", { class: "mini", type: "button", "aria-label": "W dół", onclick: () => move(i, 1) }, "↓"),
        el("button", { class: "mini", type: "button", "aria-label": "Dodaj blok poniżej", onclick: () => addMenu(i) }, "＋"),
        el("button", { class: "mini", type: "button", "aria-label": "Więcej", onclick: () => blockMenu(i) }, "⋯"));
      const host = el("div", { class: "eb eb-" + b.type + (b.type === "h" ? " eb-h" + b.level : "") + (i === active ? " active" : "") }, ...inner, strip);
      host.addEventListener("focusin", () => setActive(i));
      host.addEventListener("pointerdown", () => setActive(i));
      root.append(host);
    });
    const add = el("button", { class: "eb-add", type: "button", onclick: () => addMenu(blocks.length - 1) }, "＋ Dodaj blok");
    root.append(add);
  }
  draw();

  const fmt = (cmd) => { const s = getSelection(); if (s.rangeCount && root.contains(s.anchorNode)) { document.execCommand(cmd); const ed = s.anchorNode.parentElement?.closest("[contenteditable=true]"); if (ed) ed.dispatchEvent(new Event("input", { bubbles: true })); } };
  const hold = (e) => e.preventDefault();
  const tool = (label, title, fn, id) => el("button", { class: "tbtn", type: "button", id, title, "aria-label": title, onpointerdown: hold, onclick: fn }, label);
  const bar = el("div", { class: "etools" },
    tool(el("b", {}, "B"), "Pogrubienie (zakreślacz w układzie Zeszyt)", () => fmt("bold"), "fmt-b"),
    tool(el("i", {}, "I"), "Kursywa", () => fmt("italic"), "fmt-i"),
    tool("↶", "Cofnij", () => { if (hist.length > 1) { hist.pop(); blocks = parse(hist[hist.length - 1]); if (!blocks.length) blocks = [{ type: "p", runs: [] }]; draw(); flush(); } else ctx.toast("Nie ma czego cofnąć"); }, "ed-undo"),
    tool("＋", "Dodaj blok", () => addMenu(active >= 0 ? active : blocks.length - 1), "ed-add"),
    tool("🖼", "Wstaw ilustrację", () => { const pos = blocksToMd(blocks.slice(0, (active >= 0 ? active : blocks.length - 1) + 1)).length; ctx.askFigure(blocksToMd(blocks), pos); }, "ed-fig"));
  wrap.append(bar, root);
  return { el: wrap, flush, markdown: md };
}
