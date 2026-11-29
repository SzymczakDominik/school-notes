const { chromium, devices } = require("playwright");
const BASE = "http://localhost:8099/trycho-notes/";
let fail = 0; const ok = (n, c) => { console.log((c ? "✓ " : "✗ ") + n); if (!c) fail++; };
(async () => {
  const b = await chromium.launch(); const c = await b.newContext({ ...devices["iPhone 13"] }); const p = await c.newPage();
  const errs = []; p.on("pageerror", (e) => errs.push(e.message));
  await p.goto(BASE); await p.click("#add-subject"); await p.fill("input", "Test"); await p.click("#layer .btn"); await p.waitForSelector("#pdf-edit");
  const [fc] = await Promise.all([p.waitForEvent("filechooser"), p.click("#pdf-edit")]);
  await fc.setFiles("/tmp/samples/probka.pdf");
  await p.waitForSelector(".editor-doc .eb", { timeout: 60000 });
  const n = await p.locator(".editor-doc .eb").count();
  const txt = await p.innerText(".editor-doc");
  ok("PDF wczytany do edytora blokowego (" + n + " bloków)", n > 8);
  ok("tekst wyciągnięty lokalnie (witamin, retinol)", /witamin/i.test(txt) && /retinol/i.test(txt));
  ok("nagłówki wykryte (h2/h3 w edytorze)", (await p.locator(".editor-doc h2, .editor-doc h3").count()) >= 2);
  await p.screenshot({ path: __dirname + "/out/pdfedit.png" });
  ok("brak błędów JS", errs.length === 0);
  await b.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("PRZERWANO:", e.message); process.exit(1); });
