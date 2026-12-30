'use strict';
const path=require('node:path'),assert=require('node:assert/strict'),fs=require('node:fs');
const pp=require(require.resolve('puppeteer-core',{paths:[__dirname,process.cwd(),path.join(process.env.APPDATA||'.','npm','node_modules','lighthouse')]}));
const root=path.resolve(process.argv[2]);
const origin='https://www.deekshadental.com';
const pageSource=(route)=>fs.readFileSync(path.join(root,route));
(async()=>{
 const browser=await pp.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disable-background-networking','--disable-component-update','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
  const p=await browser.newPage();
  const hits=[],unexpected=[];
  await p.setRequestInterception(true);
  p.on('request',r=>{
    const u=new URL(r.url());
    if(u.protocol==='data:')return r.continue();
    if(u.hostname==='www.googletagmanager.com'&&u.pathname==='/gtag/js'){
      hits.push(u.hostname);return r.respond({status:200,contentType:'application/javascript',body:'/* analytics stand-in */'});
    }
    if(u.origin===origin){
      const name=u.pathname.slice(1);
      const ext=path.extname(name),file=path.resolve(root,name);
      if(file.startsWith(root+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())
        return r.respond({status:200,contentType:({'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.webp':'image/webp','.svg':'image/svg+xml'})[ext]||'application/octet-stream',body:pageSource(name)});
    }
    unexpected.push(u.hostname);return r.abort()
  });
  p.on('pageerror',e=>unexpected.push(e.message));
  const control='[data-analytics-site] button';
  const pressed=()=>p.$eval(control,el=>el.getAttribute('aria-pressed'));
  await p.goto(origin+'/contact.html?sample=private#book');assert.equal(await pressed(),'false');assert.equal(hits.length,0);
  await p.click(control);await p.waitForFunction(()=>window.dataLayer?.length>=2);assert.equal(await pressed(),'true');
  const cfg=await p.evaluate(()=>window.dataLayer[1][2]);
  assert.equal(cfg.page_location,origin+'/contact.html');assert.equal(cfg.allow_google_signals,false);assert.equal(cfg.allow_ad_personalization_signals,false);
  await p.waitForFunction(()=>performance.getEntriesByType('resource').some(e=>e.name.includes('googletagmanager')));
  assert.equal(hits.length,1);await p.goto(origin+'/hi/contact.html');
  assert.equal(await pressed(),'true');assert.equal(hits.length,2);await p.click(control);assert.equal(await pressed(),'false');
  assert(await p.evaluate(()=>window['ga-disable-'+window.dataLayer[1][1]]===true));
  await p.reload();assert.equal(await pressed(),'false');assert.equal(hits.length,2);
  await p.goto(origin+'/404.html');assert.equal(await p.$(control),null);
  await p.evaluateOnNewDocument(()=>{Object.defineProperty(window,'localStorage',{get(){throw Error('blocked')}})});
  await p.goto(origin+'/contact.html');await p.click(control);assert.equal(await pressed(),'false');assert.equal(hits.length,2);
  assert.deepEqual(unexpected,[]);console.log('PASS opt-in, canonical page without URL parameters, language persistence, opt-out, reload, 404 and denied storage. No external traffic.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
