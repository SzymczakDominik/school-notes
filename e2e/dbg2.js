const { chromium, devices } = require("playwright");
(async()=>{
 const b=await chromium.launch(); const ctx=await b.newContext({...devices["iPhone 13"]});
 await ctx.route("**/config.js",r=>r.fulfill({contentType:"text/javascript",body:'window.APP_CONFIG={API_URL:"http://localhost:8080",DEV_AUTH:true};'}));
 const p=await ctx.newPage(); await p.goto("http://localhost:8099/trycho-notes/"); await p.click("#add-subject"); await p.fill(".sheet input","X"); await p.click(".sheet .btn:not(.sec)");
 await p.click("#new-note"); await p.waitForSelector("#in-gallery",{state:"attached"}); await p.setInputFiles("#in-gallery",["/tmp/samples/diet-01.jpg"]); await p.waitForSelector(".thumb");
 await p.click("#generate"); await p.click("text=Rozumiem, generuj"); await p.waitForSelector("#toggle-edit",{timeout:60000});
 await p.click("#toggle-edit"); await p.click("#insert-fig"); await p.waitForSelector("#cropbox img"); await p.waitForTimeout(800);
 await p.screenshot({path:"out/dbg.png"});
 console.log(await p.evaluate(()=>{const r=e=>JSON.stringify(document.querySelector(e).getBoundingClientRect());return [r("#fig-caption"),r("#fig-insert"),r(".sheet"),innerHeight].join(" ")}));
 await b.close();})();
