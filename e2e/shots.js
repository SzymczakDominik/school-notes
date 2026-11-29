const { chromium, devices } = require("playwright");
(async () => {
  const b = await chromium.launch(); const c = await b.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 2 }); const p = await c.newPage();
  await p.goto("http://localhost:8099/trycho-notes/"); await p.waitForSelector("#add-subject");
  await p.screenshot({ path: "/tmp/h0.png" });
  for (const n of ["Dietetyka i suplementacja", "Anatomia skóry i włosa", "Trychologia kosmetologiczna", "Biochemia"]) {
    await p.click("#add-subject"); await p.fill("input", n); await p.click("#layer .btn"); await p.waitForSelector("#new-note");
    if (n.startsWith("Dietet")) { await p.click("#new-note"); await p.waitForSelector(".seg"); await p.screenshot({ path: "/tmp/h2.png" }); }
    await p.goto("http://localhost:8099/trycho-notes/#/"); await p.waitForSelector("#add-subject");
  }
  await p.screenshot({ path: "/tmp/h1.png" });
  await p.click(".tile >> nth=0"); await p.waitForSelector("#new-note"); await p.screenshot({ path: "/tmp/h3.png" });
  await b.close();
})();
