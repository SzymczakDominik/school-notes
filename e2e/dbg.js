const { chromium, devices } = require("playwright");
(async()=>{
 const b=await chromium.launch(); const ctx=await b.newContext({...devices["iPhone 13"]});
 await ctx.route("**/config.js",r=>r.fulfill({contentType:"text/javascript",body:'window.APP_CONFIG={API_URL:"http://localhost:8080",DEV_AUTH:true};'}));
 const p=await ctx.newPage(); p.on("console",m=>console.log("C:",m.text().slice(0,200))); p.on("requestfailed",r=>console.log("RF:",r.url()));p.on("response",r=>r.status()>=400&&console.log("HTTP",r.status(),r.url()));p.on("pageerror",e=>console.log("E:",e.message));
 await p.goto("http://localhost:8099/trycho-notes/"); await p.click("#add-subject"); await p.fill(".sheet input","X"); await p.click(".sheet .btn:not(.sec)");
 await p.click("#new-note"); await p.waitForSelector("#in-pdf",{state:"attached"});
 const t=Date.now(); await p.setInputFiles("#in-pdf",process.argv[2]);
 for(let i=0;i<3;i++){ await p.waitForTimeout(3000); console.log(((Date.now()-t)/1000)|0,"s thumbs", await p.locator(".thumb").count(), (await p.textContent("#app")).match(/Import[^…]*…/)?.[0]); }
 await b.close();})();
