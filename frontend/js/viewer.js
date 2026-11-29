// Przeglądarka stron/zdjęć na całym ekranie: powiększanie (szczypanie, podwójne stuknięcie), przesuwanie, przełączanie stron, transkrypcja.
import { renderDom } from "./md.js";

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid.nodeType ? kid : document.createTextNode(kid));
  return e;
};

// opts: { getMaterials(), index, urlFor(blob,key), transcriptionFor(m) -> string|null, rotate(m) -> Promise, remove(m) -> Promise<boolean> }
export function openViewer(opts) {
  let i = opts.index, scale = 1, tx = 0, ty = 0, showText = false;
  const mats = () => opts.getMaterials();
  const img = el("img", { class: "v-img", alt: "Strona", draggable: "false" });
  const stage = el("div", { class: "v-stage" }, img);
  const title = el("span", { class: "v-title" });
  const panel = el("div", { class: "v-trans" });
  const prev = el("button", { class: "v-nav prev", "aria-label": "Poprzednia strona", onclick: () => go(-1) }, "‹");
  const next = el("button", { class: "v-nav next", "aria-label": "Następna strona", onclick: () => go(1) }, "›");
  const txtBtn = el("button", { class: "v-btn", id: "v-text", onclick: () => { showText = !showText; paintPanel(); } }, "📝 Tekst");
  const root = el("div", { class: "viewer", role: "dialog", "aria-modal": "true", "aria-label": "Podgląd strony" },
    el("div", { class: "v-top" }, el("button", { class: "v-btn", id: "v-close", onclick: close }, "✕ Zamknij"), title),
    stage, prev, next, panel,
    el("div", { class: "v-bottom" },
      el("button", { class: "v-btn", id: "v-rot", onclick: async () => { const m = mats()[i]; await opts.rotate(m); reset(); paint(); } }, "↻ Obróć"),
      txtBtn,
      el("button", { class: "v-btn danger", id: "v-del", onclick: async () => { const ok = await opts.remove(mats()[i]); if (ok) close(); } }, "🗑 Usuń")));

  const apply = () => { img.style.transform = `translate(${tx}px,${ty}px) scale(${scale})`; };
  const reset = () => { scale = 1; tx = 0; ty = 0; apply(); };
  function paintPanel() {
    panel.hidden = !showText;
    txtBtn.classList.toggle("on", showText);
    if (!showText) return;
    const m = mats()[i], t = opts.transcriptionFor(m);
    panel.replaceChildren(t ? renderDom(t, {}) : el("p", { class: "cap" }, "Transkrypcja pojawi się po wygenerowaniu notatki z tych materiałów."));
  }
  function paint() {
    const list = mats();
    if (!list.length) return close();
    i = Math.max(0, Math.min(list.length - 1, i));
    const m = list[i];
    img.src = opts.urlFor(m.blob, "full" + m.id + (m.rv || 0));
    title.textContent = `Strona ${i + 1} z ${list.length}`;
    prev.hidden = i === 0; next.hidden = i === list.length - 1;
    paintPanel();
  }
  function go(d) { const n = i + d; if (n < 0 || n >= mats().length) return; i = n; reset(); paint(); }
  function close() { document.removeEventListener("keydown", onKey); root.remove(); document.body.style.overflow = ""; opts.onClose?.(); }
  function onKey(e) { if (e.key === "Escape") close(); else if (e.key === "ArrowLeft") go(-1); else if (e.key === "ArrowRight") go(1); }

  // gesty
  const ptrs = new Map();
  let startDist = 0, startScale = 1, last = null, swipeStart = null, lastTap = 0;
  stage.addEventListener("pointerdown", (e) => {
    stage.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; startDist = Math.hypot(a.x - b.x, a.y - b.y); startScale = scale; }
    else { last = { x: e.clientX, y: e.clientY }; swipeStart = { x: e.clientX, t: Date.now() }; const now = Date.now(); if (now - lastTap < 300) { scale = scale > 1 ? 1 : 2.5; if (scale === 1) { tx = 0; ty = 0; } apply(); } lastTap = now; }
  });
  stage.addEventListener("pointermove", (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; scale = Math.max(1, Math.min(6, startScale * (Math.hypot(a.x - b.x, a.y - b.y) / (startDist || 1)))); if (scale === 1) { tx = 0; ty = 0; } apply(); }
    else if (scale > 1 && last) { tx += e.clientX - last.x; ty += e.clientY - last.y; last = { x: e.clientX, y: e.clientY }; apply(); }
  });
  const up = (e) => {
    ptrs.delete(e.pointerId);
    if (scale === 1 && swipeStart && ptrs.size === 0) { const dx = e.clientX - swipeStart.x; if (Math.abs(dx) > 70 && Date.now() - swipeStart.t < 600) go(dx < 0 ? 1 : -1); }
    if (!ptrs.size) swipeStart = null;
  };
  stage.addEventListener("pointerup", up); stage.addEventListener("pointercancel", up);
  stage.addEventListener("wheel", (e) => { e.preventDefault(); scale = Math.max(1, Math.min(6, scale * (e.deltaY < 0 ? 1.15 : 0.87))); if (scale === 1) { tx = 0; ty = 0; } apply(); }, { passive: false });

  document.addEventListener("keydown", onKey);
  document.body.style.overflow = "hidden";
  document.body.appendChild(root);
  paint();
  return { close, refresh: paint };
}
