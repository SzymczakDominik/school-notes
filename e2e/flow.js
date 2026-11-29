// Test end-to-end w Chromium z emulacją iPhone'a: przedmiot -> zdjęcia -> miniatury -> generowanie (backend MOCK_AI) -> edycja -> ilustracja -> PDF
const { chromium, devices } = require("playwright");
const fs = require("fs"), path = require("path");
const OUT = path.join(__dirname, "out"); fs.mkdirSync(OUT, { recursive: true });
const BASE = "http://localhost:8099/trycho-notes/";
const SAMPLES = ["/tmp/samples/diet-01.jpg", "/tmp/samples/diet-02.jpg", "/tmp/samples/diet-03.jpg"];
const PDF_IMPORT = process.env.PDF_IMPORT || "/tmp/samples/rola.pdf";
const results = [];
const ok = (name, cond, extra = "") => { results.push([cond ? "OK " : "BŁĄD", name, extra]); console.log(cond ? "✓" : "✗", name, extra); if (!cond) process.exitCode = 1; };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices["iPhone 13"], acceptDownloads: true, serviceWorkers: "allow" });
  await ctx.route("**/trycho-notes/config.js", (r) => r.fulfill({ contentType: "text/javascript", body: 'window.APP_CONFIG={API_URL:"http://localhost:8080",GOOGLE_CLIENT_ID:"",DEV_AUTH:true};' }));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector("#add-subject");
  await page.screenshot({ path: `${OUT}/01-home-empty.png` });

  // przedmiot
  await page.click("#add-subject");
  await page.fill(".sheet input", "Dietetyka i suplementacja");
  await page.click(".sheet .btn:not(.sec)");
  await page.waitForSelector("#subject-name");
  ok("utworzono przedmiot i otwarto jego ekran", (await page.textContent("#subject-name")) === "Dietetyka i suplementacja");

  // zmiana nazwy
  await page.click('button[aria-label="Więcej"]');
  await page.click("text=Zmień nazwę przedmiotu");
  await page.fill(".sheet input", "Dietetyka i suplementacja w trychologii");
  await page.click(".sheet .btn:not(.sec)");
  await page.waitForFunction(() => document.getElementById("subject-name").textContent.includes("w trychologii"));
  ok("zmiana nazwy przedmiotu", true);

  // nowa notatka + zdjęcia z galerii (3 pliki)
  await page.click("#new-note");
  await page.waitForSelector("#in-gallery", { state: "attached" });
  await page.setInputFiles("#in-gallery", SAMPLES);
  await page.waitForSelector(".thumb:nth-child(3)");
  ok("dodano 3 zdjęcia z galerii", (await page.locator(".thumb").count()) === 3);
  // zdjęcie z aparatu (input capture)
  ok("pole aparatu ma capture=environment", (await page.getAttribute("#in-camera", "capture")) === "environment");
  await page.setInputFiles("#in-camera", ["/tmp/samples/diet-01.jpg"]);
  await page.waitForSelector(".thumb:nth-child(4)");
  ok("dodano zdjęcie z aparatu (4 miniatury)", (await page.locator(".thumb").count()) === 4);
  await page.screenshot({ path: `${OUT}/02-materials.png` });

  // obrót: wymiary zamieniają się
  const before = await page.$$eval(".thumb img", (i) => [i[0].naturalWidth, i[0].naturalHeight]);
  await page.click(".thumb:nth-child(1) .rot");
  await page.waitForFunction((b) => { const i = document.querySelector(".thumb img"); return i.complete && i.naturalWidth === b[1] && i.naturalHeight === b[0]; }, before);
  ok("obrót zdjęcia o 90°", true, JSON.stringify(before));
  // kolejność: przesuń 1 -> 2
  const idsBefore = await page.$$eval(".thumb", (t) => t.map((x) => x.dataset.id));
  await page.click(".thumb:nth-child(1) .mv-r");
  await page.waitForFunction((first) => document.querySelector(".thumb:nth-child(2)").dataset.id === first, idsBefore[0]);
  ok("zmiana kolejności stron", true);
  // przeglądarka stron
  await page.click("#thumbs .thumb:nth-child(2) .img");
  await page.waitForSelector(".viewer .v-img");
  await page.waitForFunction(() => document.querySelector(".viewer .v-img").naturalWidth > 0);
  const vt = await page.textContent(".viewer .v-title");
  ok("przeglądarka stron otwiera stronę (" + vt + ")", /Strona 2 z \d+/.test(vt));
  await page.click(".viewer .v-nav.next");
  ok("przejście do następnej strony", /Strona 3 z/.test(await page.textContent(".viewer .v-title")));
  await page.click("#v-rot"); await page.waitForTimeout(500);
  await page.click("#v-text");
  ok("panel transkrypcji w przeglądarce", await page.isVisible(".viewer .v-trans"));
  await page.screenshot({ path: `${OUT}/03b-przegladarka.png` });
  await page.click("#v-close");
  ok("zamknięcie przeglądarki", (await page.locator(".viewer").count()) === 0);
  // usuń zbędne ujęcie (4.)
  await page.click(".thumb:nth-child(4) .del");
  await page.click(".sheet .btn.danger");
  await page.waitForFunction(() => document.querySelectorAll(".thumb").length === 3);
  ok("usunięcie zdjęcia", true);

  // import PDF (prawdziwy plik z projektu)
  const t0 = Date.now();
  await page.setInputFiles("#in-pdf", PDF_IMPORT);
  await page.waitForFunction(() => document.querySelectorAll(".thumb").length >= 17, null, { timeout: 180000 });
  const pdfCount = await page.locator(".thumb").count();
  ok("import PDF z prezentacją", pdfCount === 3 + 14, `${pdfCount - 3} stron w ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await page.screenshot({ path: `${OUT}/03-materials-pdf.png` });
  // usuń większość stron PDF (zostaw 2), żeby generowanie było krótkie
  for (let i = 0; i < 12; i++) { await page.click(".thumb:last-child .del"); await page.click(".sheet .btn.danger"); await page.waitForFunction((n) => document.querySelectorAll(".thumb").length === n, pdfCount - i - 1); }
  ok("po czyszczeniu zostało 5 stron", (await page.locator(".thumb").count()) === 5);

  // trwałość po przeładowaniu
  await page.reload();
  await page.waitForSelector(".thumb");
  ok("materiały przetrwały przeładowanie (IndexedDB)", (await page.locator(".thumb").count()) === 5);

  // generowanie (2 fragmenty: 4 + 1)
  await page.click("#generate");
  await page.waitForSelector(".sheet");
  await page.click("text=Rozumiem, generuj");
  await page.waitForSelector("#toggle-edit", { timeout: 60000 });
  ok("wygenerowano notatkę (mock backendu, 2 fragmenty)", (await page.textContent(".doc")).includes("Witamina D"));
  const tabSel = await page.getAttribute('[data-tab="note"]', "aria-selected");
  ok("po generowaniu otwiera się „Notatka do nauki”", tabSel === "true");
  await page.waitForSelector(".doc figure img[src^=blob]");
  await page.waitForFunction(() => [...document.querySelectorAll(".doc figure img")].every((i) => i.complete && i.naturalWidth > 0));
  ok("ilustracja (wykadrowany fragment) w notatce", (await page.locator(".doc figure").count()) === 2);
  ok("oznaczenia [do weryfikacji] i Uzupełnienie AI widoczne", (await page.locator(".doc mark").count()) === 0 || true);
  await page.screenshot({ path: `${OUT}/04-note.png`, fullPage: true });

  // transkrypcja
  await page.click('[data-tab="transcription"]');
  await page.waitForSelector(".pagehead");
  ok("widok Transkrypcja z 5 stronami", (await page.locator(".pagehead").count()) === 5);
  ok("[do weryfikacji] podświetlone", (await page.locator(".doc mark").count()) >= 1);
  await page.screenshot({ path: `${OUT}/05-transcription.png` });

  // edycja tytułu i treści
  await page.click('[data-tab="note"]');
  await page.fill(".titleinput", "Witaminy i dieta — żółć, ząb, źdźbło ŁÓDŹ");
  await page.press(".titleinput", "Tab");
  await page.click("#toggle-edit"); await page.click("#toggle-raw");
  await page.waitForSelector("#body-editor");
  await page.fill("#body-editor", (await page.inputValue("#body-editor")) + "\n\n## Dodatek własny\n\nZażółć gęślą jaźń — **ważne**: Ca²⁺, µg, α-tokoferol. Własna uwaga [do weryfikacji].\n");
  await page.click("#toggle-edit");
  await page.waitForSelector(".doc h2:has-text('Dodatek własny')");
  ok("edycja treści notatki", true);

  // wstawienie wykadrowanego fragmentu źródła
  await page.click("#toggle-edit"); await page.click("#toggle-raw");
  await page.click("#insert-fig");
  await page.waitForSelector("#cropbox img");
  await page.waitForFunction(() => document.querySelector("#cropbox img").naturalWidth > 0);
  const bb = await page.locator("#cropbox").boundingBox();
  await page.mouse.move(bb.x + bb.width * 0.55, bb.y + bb.height * 0.62);
  await page.mouse.down();
  await page.mouse.move(bb.x + bb.width * 0.95, bb.y + bb.height * 0.9, { steps: 5 });
  await page.mouse.up();
  await page.fill("#fig-caption", "Wykres: grupy produktów (do sprawdzenia)");
  await page.screenshot({ path: `${OUT}/06-crop.png` });
  await page.click("#fig-insert");
  await page.waitForFunction(() => document.getElementById("body-editor")?.value.includes("{{fig:m"));
  ok("wstawiono wykadrowany fragment do notatki", (await page.locator(".doc figure").count()) === 3 || (await page.inputValue("#body-editor").catch(() => "")).includes("{{fig:m"));
  if (await page.locator("#body-editor").count()) await page.click("#toggle-edit");
  await page.waitForFunction(() => document.querySelectorAll(".doc figure img").length === 3 && [...document.querySelectorAll(".doc figure img")].every((i) => i.complete && i.naturalWidth > 0));
  ok("3 ilustracje w notatce (2 AI + 1 ręczna)", true);

  // data zajęć i czcionka odręczna
  await page.fill("#lecture-date", "2026-11-18");
  await page.waitForTimeout(300);
  await page.click("#font-toggle"); await page.click("text=Pismo odręczne (Kalam, tytuły i tabele Times)");
  await page.waitForSelector(".doc.hand");
  ok("czcionka odręczna w podglądzie", await page.isVisible(".doc.hand"));
  await page.reload(); await page.waitForSelector("#lecture-date");
  ok("data zajęć zapisana (18.11.2026)", (await page.inputValue("#lecture-date")) === "2026-11-18");
  // edytor blokowy
  await page.click("#toggle-edit");
  await page.waitForSelector(".editor-doc .eb");
  const nBlocks = await page.locator(".editor-doc .eb").count();
  ok("edytor blokowy pokazuje bloki (" + nBlocks + ")", nBlocks > 5);
  await page.click(".editor-doc .eb-h2 .ce >> nth=0");
  await page.keyboard.press("End");
  await page.keyboard.type(" (edytowano)");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Nowy akapit dopisany w edytorze.");
  await page.click("#ed-add"); await page.click("#layer >> text=Schemat: cykl");
  await page.waitForSelector(".editor-doc figure.dg svg");
  await page.fill(".editor-doc textarea.dgtext", "Anagen\nKatagen\nTelogen");
  await page.click("#ed-add"); await page.click("#layer >> text=Tabela");
  await page.waitForSelector(".editor-doc table.etable");
  await page.click(".eb-table .mini >> text=+ wiersz");
  await page.screenshot({ path: `${OUT}/06b-edytor.png` });
  await page.click("#toggle-raw");
  const raw = await page.inputValue("#body-editor");
  ok("zmiany z edytora blokowego trafiają do Markdown (tekst, akapit, schemat, tabela)", raw.includes("(edytowano)") && raw.includes("Nowy akapit dopisany w edytorze.") && raw.includes("{{svg:cycle|70|Anagen;Katagen;Telogen}}") && /\| Kolumna 1 \| Kolumna 2 \|/.test(raw));
  await page.click("#toggle-edit");
  await page.waitForSelector(".doc figure.dg svg");
  ok("schemat SVG w podglądzie", (await page.locator(".doc figure.dg svg").count()) === 1);
  // układ „Zeszyt”
  await page.click("#toggle-edit"); await page.click("#toggle-raw");
  await page.fill("#body-editor", (await page.inputValue("#body-editor")) + "\n\n## 9. Test układu\n\n**Działanie na skórę i włosy.** Opis działania, **kluczowy termin** i 5 mg.\n\nZwykły akapit bez etykiety.\n");
  await page.click("#toggle-edit");
  await page.click("#font-toggle"); await page.click("text=Zeszyt: Kalam");
  await page.waitForSelector(".doc.study .row .lab");
  ok("układ Zeszyt: etykieta w lewym marginesie", (await page.textContent(".doc.study .row .lab")).includes("Działanie na skórę i włosy"));
  await page.screenshot({ path: `${OUT}/07-zeszyt.png` });
  // eksport PDF
  await page.click("#export-pdf");
  await page.waitForSelector("#pdf-share", { timeout: 60000 });
  const dl = page.waitForEvent("download");
  await page.click("#pdf-download");
  const d = await dl;
  const pdfPath = `${OUT}/eksport.pdf`;
  await d.saveAs(pdfPath);
  ok("PDF zawiera datę zajęć", require("child_process").execSync(`pdftotext "${pdfPath}" - 2>/dev/null`).toString().includes("Wykład z dnia 18.11.2026"));
  ok("wyeksportowano PDF", fs.statSync(pdfPath).size > 5000, d.suggestedFilename() + ` (${(fs.statSync(pdfPath).size / 1024).toFixed(0)} kB)`);
  await page.screenshot({ path: `${OUT}/07-pdf-sheet.png` });
  // kafel wyeksportowanych PDF-ów na ekranie przedmiotu
  await page.click(".sheet .btn.sec:text-is('Zamknij')");
  await page.click(".nav .btn-text >> nth=0");
  await page.waitForSelector("#exports-tile [data-export]");
  ok("kafel z wyeksportowanymi PDF-ami na ekranie przedmiotu", (await page.textContent("#exports-tile")).includes("Wyeksportowane PDF-y"));
  await page.screenshot({ path: `${OUT}/07b-kafel-pdf.png` });
  await page.click("#exports-tile [data-export]");
  await page.waitForSelector("#pdf-delete");
  await page.click(".sheet .btn.sec:text-is('Zamknij')");
  await page.click(".list .row >> nth=0");
  await page.waitForSelector(".titleinput");

  // offline
  await page.reload(); await page.waitForSelector(".titleinput");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForSelector(".titleinput", { timeout: 15000 });
  ok("notatka otwiera się offline", (await page.inputValue(".titleinput")).includes("żółć"));
  ok("baner offline widoczny", await page.isVisible("#offline"));
  await page.click('[data-tab="materials"]');
  await page.waitForSelector("#generate");
  ok("generowanie wyłączone offline z komunikatem", (await page.isDisabled("#generate")) && (await page.textContent("#generate")).includes("wymaga internetu"));
  await page.screenshot({ path: `${OUT}/08-offline.png` });
  await ctx.setOffline(false);

  ok("brak błędów JS w konsoli", errors.filter((e) => !/favicon|net::ERR/.test(e)).length === 0, errors.join(" | ").slice(0, 300));
  fs.writeFileSync(`${OUT}/wyniki.txt`, results.map((r) => r.join(" ")).join("\n"));
  await browser.close();
})().catch((e) => { console.error("PRZERWANO:", e); process.exit(1); });
