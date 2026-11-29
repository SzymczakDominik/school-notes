// Test: eksport notatki w jednym kontekście przeglądarki i import w drugim (symulacja iPhone -> iPad)
const { chromium, devices } = require("playwright");
const fs = require("fs");
const BASE = "http://localhost:8099/trycho-notes/";
const cfg = (r) => r.fulfill({ contentType: "text/javascript", body: 'window.APP_CONFIG={API_URL:"http://localhost:8080",DEV_AUTH:true};' });
let bad = 0; const ok = (n, c) => { console.log(c ? "✓" : "✗", n); if (!c) bad = 1; };
(async () => {
  const b = await chromium.launch();
  const a = await b.newContext({ ...devices["iPhone 13"], acceptDownloads: true }); await a.route("**/config.js", cfg);
  const p = await a.newPage(); await p.goto(BASE);
  await p.click("#add-subject"); await p.fill(".sheet input", "Dietetyka"); await p.click(".sheet .btn:not(.sec)");
  await p.click("#new-note"); await p.waitForSelector("#in-gallery", { state: "attached" });
  await p.setInputFiles("#in-gallery", ["/tmp/samples/diet-01.jpg", "/tmp/samples/diet-02.jpg"]); await p.waitForSelector(".thumb:nth-child(2)");
  await p.click("#generate"); await p.click("text=Rozumiem, generuj"); await p.waitForSelector("#toggle-edit", { timeout: 60000 });
  await p.fill(".titleinput", "Witaminy — żółć"); await p.press(".titleinput", "Tab");
  await p.click('button[aria-label="Więcej"]'); await p.click("text=Eksportuj notatkę do pliku");
  await p.waitForSelector("#file-download", { timeout: 30000 });
  const dl = p.waitForEvent("download"); await p.click("#file-download"); const d = await dl;
  await d.saveAs("/tmp/samples/export.trycho.json");
  ok("wyeksportowano plik notatki", fs.statSync("/tmp/samples/export.trycho.json").size > 10000);
  const c = await b.newContext({ ...devices["iPad (gen 7)"] }); await c.route("**/config.js", cfg);
  const q = await c.newPage(); await q.goto(BASE); await q.waitForSelector("#menu-btn");
  await q.setInputFiles("#in-import", []).catch(() => {});
  const [fc] = await Promise.all([q.waitForEvent("filechooser"), (async()=>{await q.click("#menu-btn");await q.click("#import-file");})()]);
  await fc.setFiles("/tmp/samples/export.trycho.json");
  await q.waitForSelector("#subject-name"); ok("import tworzy przedmiot na drugim urządzeniu", (await q.textContent("#subject-name")) === "Dietetyka");
  await q.click(".row"); await q.waitForSelector(".titleinput");
  ok("tytuł notatki zachowany", (await q.inputValue(".titleinput")) === "Witaminy — żółć");
  await q.waitForSelector(".doc figure img"); await q.waitForFunction(() => [...document.querySelectorAll(".doc figure img")].every((i) => i.complete && i.naturalWidth > 0));
  ok("ilustracje (wycięte ze zdjęć) działają po imporcie", (await q.locator(".doc figure").count()) === 1);
  await q.click('[data-tab="materials"]'); await q.waitForSelector(".thumb");
  ok("zdjęcia (2 strony) zaimportowane", (await q.locator(".thumb").count()) === 2);
  // ponowny import -> kopia
  await q.goto(BASE); await q.waitForSelector("#menu-btn");
  const [fc2] = await Promise.all([q.waitForEvent("filechooser"), (async()=>{await q.click("#menu-btn");await q.click("#import-file");})()]); await fc2.setFiles("/tmp/samples/export.trycho.json");
  await q.waitForSelector("#subject-name"); await q.waitForFunction(() => document.querySelectorAll(".row").length === 2);
  ok("ponowny import dodaje kopię, nie nadpisuje", (await q.locator(".row .t", { hasText: "(kopia)" }).count()) === 1);
  await b.close(); process.exit(bad);
})().catch((e) => { console.error("PRZERWANO", e); process.exit(1); });
