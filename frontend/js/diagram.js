// Schematy SVG (przepływ, cykl, gwiazda) — skalują się proporcjonalnie (viewBox), edytowalne przez listę etykiet.
const BURG = "#7a1f3d", LIGHT = "#f3eef0", INK = "#241a1d";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function wrapText(t, max) {
  const words = String(t).split(/\s+/).filter(Boolean), lines = [];
  let cur = "";
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + " " + w).length <= max) cur += " " + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines.slice(0, 4) : [""];
}
function box(cx, cy, w, h, label, strong, fs = 20) {
  const lines = wrapText(label, Math.max(6, Math.floor((w - 16) / (fs * 0.5))));
  const lh = fs * 1.2, y0 = cy - ((lines.length - 1) * lh) / 2;
  const fill = strong ? BURG : LIGHT, col = strong ? "#fff" : INK;
  return `<rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="14" fill="${fill}" stroke="${BURG}" stroke-width="2.5"/>` +
    `<text x="${cx}" y="${y0}" text-anchor="middle" dominant-baseline="central" font-family="'Times New Roman','Liberation Serif',Times,serif" font-size="${fs}" font-weight="${strong ? 700 : 400}" fill="${col}">` +
    lines.map((l, i) => `<tspan x="${cx}" dy="${i ? lh : 0}">${esc(l)}</tspan>`).join("") + `</text>`;
}
const DEFS = `<defs><marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${BURG}"/></marker></defs>`;

export function diagramSvg(kind, labels) {
  const L = (labels || []).map((x) => x.trim()).filter(Boolean);
  if (!L.length) L.push("Etykieta");
  const n = L.length;
  let W, H, body = "";
  if (kind === "flow") {
    const bw = 200, bh = 84, gap = 56, pad = 14;
    if (n <= 4) {
      W = n * bw + (n - 1) * gap + 2 * pad; H = bh + 2 * pad;
      L.forEach((t, i) => {
        const cx = pad + bw / 2 + i * (bw + gap), cy = H / 2;
        body += box(cx, cy, bw, bh, t, false);
        if (i < n - 1) body += `<line x1="${cx + bw / 2 + 4}" y1="${cy}" x2="${cx + bw / 2 + gap - 4}" y2="${cy}" stroke="${BURG}" stroke-width="3" marker-end="url(#ah)"/>`;
      });
    } else {
      const g = 44; W = bw + 2 * pad + 40; H = n * bh + (n - 1) * g + 2 * pad;
      L.forEach((t, i) => {
        const cx = W / 2, cy = pad + bh / 2 + i * (bh + g);
        body += box(cx, cy, bw + 40, bh, t, false);
        if (i < n - 1) body += `<line x1="${cx}" y1="${cy + bh / 2 + 4}" x2="${cx}" y2="${cy + bh / 2 + g - 4}" stroke="${BURG}" stroke-width="3" marker-end="url(#ah)"/>`;
      });
    }
  } else if (kind === "cycle") {
    const R = 150 + Math.max(0, n - 4) * 14, bw = 170, bh = 70, pad = 16;
    W = 2 * (R + bw / 2) + 2 * pad; H = 2 * (R + bh / 2) + 2 * pad;
    const cx = W / 2, cy = H / 2, pos = (i) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / n; return [cx + R * Math.cos(a), cy + R * Math.sin(a), a]; };
    if (n > 1) for (let i = 0; i < n; i++) {
      const a0 = -Math.PI / 2 + (2 * Math.PI * i) / n, a1 = a0 + (2 * Math.PI) / n, d = Math.min(0.5, 1.7 / n + 0.12);
      const p0 = [cx + R * Math.cos(a0 + d), cy + R * Math.sin(a0 + d)], p1 = [cx + R * Math.cos(a1 - d), cy + R * Math.sin(a1 - d)];
      body += `<path d="M${p0[0].toFixed(1)} ${p0[1].toFixed(1)} A${R} ${R} 0 0 1 ${p1[0].toFixed(1)} ${p1[1].toFixed(1)}" fill="none" stroke="${BURG}" stroke-width="3" marker-end="url(#ah)"/>`;
    }
    L.forEach((t, i) => { const [x, y] = pos(i); body += box(x, y, bw, bh, t, false, 19); });
  } else { // hub
    const m = n - 1, R = 170 + Math.max(0, m - 5) * 12, bw = 170, bh = 66, pad = 16;
    W = 2 * (R + bw / 2) + 2 * pad; H = 2 * (R + bh / 2) + 2 * pad;
    const cx = W / 2, cy = H / 2;
    for (let i = 0; i < m; i++) { const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, m); body += `<line x1="${cx}" y1="${cy}" x2="${cx + R * Math.cos(a)}" y2="${cy + R * Math.sin(a)}" stroke="${BURG}" stroke-width="2.5" stroke-dasharray="2 6" stroke-linecap="round"/>`; }
    for (let i = 0; i < m; i++) { const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, m); body += box(cx + R * Math.cos(a), cy + R * Math.sin(a), bw, bh, L[i + 1], false, 19); }
    body += box(cx, cy, 190, 90, L[0], true, 22);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img">${DEFS}${body}</svg>`;
  return { svg, w: W, h: H };
}

export async function svgToJpeg(svg, w, h, scale = 2) {
  const img = new Image();
  const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
  const c = document.createElement("canvas");
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92));
  return { blob, w: c.width, h: c.height };
}
