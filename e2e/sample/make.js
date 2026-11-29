const { chromium } = require("playwright"); const fs = require("fs"); const path = require("path");
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto("http://localhost:8099/trycho-notes/");
  const body = fs.readFileSync(path.join(__dirname, "nota.md"), "utf8");
  const img = fs.readFileSync(path.join(__dirname, "rys4.jpg")).toString("base64");
  const font = process.argv[2] || "study";
  const out = await p.evaluate(async ({ body, img, font }) => {
    const { buildPdf } = await import("./js/pdfexport.js");
    const bin = Uint8Array.from(atob(img), (c) => c.charCodeAt(0));
    const blob = new Blob([bin], { type: "image/jpeg" });
    const pdf = await buildPdf({ subject: "Dietetyka i suplementacja w trychologii", title: "Witaminy rozpuszczalne w tłuszczach", body, date: "29.11.2026", lectureShort: "18.11.2026", font,
      figureFor: async () => ({ blob, w: 1912, h: 832 }) });
    const buf = new Uint8Array(await pdf.arrayBuffer()); let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return btoa(s);
  }, { body, img, font });
  fs.writeFileSync(path.join(__dirname, `probka_${font}.pdf`), Buffer.from(out, "base64"));
  await b.close();
})();
