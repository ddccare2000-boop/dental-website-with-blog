'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const installed={paths:[__dirname,process.cwd(),path.join(process.env.APPDATA||'.','npm','node_modules','lighthouse')]};
const pp=require(require.resolve('puppeteer-core',installed));
const axe=require.resolve('axe-core',installed);
const base=new URL(process.argv[2]||'http://127.0.0.1:8774/');
assert.equal(base.protocol,'http:'); assert(['localhost','127.0.0.1'].includes(base.hostname));
const out=process.argv[3]||'screens'; fs.mkdirSync(out,{recursive:true});
const log=(...s)=>console.log(...s);
const failures=[], errors=[], findings=[], waits=ms=>new Promise(r=>setTimeout(r,ms));
const check=(ok,...s)=>{if(!ok){log('FAIL',...s);failures.push(s.join(' '))}};
async function start(browser){
  const p=await browser.newPage();
  await p.setCacheEnabled(false);
  await p.setRequestInterception(true);
  p.on('request',r=>{const u=new URL(r.url());
    if(u.origin===base.origin || ['data:','blob:'].includes(u.protocol))return r.continue();
    if(u.hostname==='www.google.com'&&u.pathname==='/maps')return r.respond({status:200,contentType:'text/html',body:'<title>Local map stand-in</title>'});
    errors.push(['Unexpected external request',u.hostname]); return r.abort()
  });
  p.on('response',r=>{if(r.status()>=400&& !r.url().includes('missing-test')) errors.push(['HTTP',r.status(),r.url()])});
  p.on('requestfailed',r=>{if(r.failure().errorText!=='net::ERR_ABORTED')errors.push([r.failure().errorText,r.url()])});
  p.on('pageerror',e=>errors.push([p.url(),e.message]));
  p.on('console',m=>{if(['error','warning'].includes(m.type())&&!p.url().includes('missing-test'))errors.push([m.type(),p.url(),m.text().slice(0,160)])});
  await p.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  p.setDefaultTimeout(12000);
  return p
}
const size=(p,width)=>p.setViewport({width,height:width<600?844:900,deviceScaleFactor:1,isMobile:width<600,hasTouch:width<600});
async function go(p,url,status=200){
  const r=await p.goto(new URL(url,base).href,{waitUntil:'load',timeout:45000});
  check(r.status()===status,url,r.status()); await p.evaluate(()=>document.fonts.ready.then(()=>true));
}
async function shot(p,n){await p.screenshot({path:path.join(out,n+'.jpg'),type:'jpeg',quality:86})}
async function audit(p,label){
  await p.addScriptTag({path:axe});
  const issues=await p.evaluate(async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return r.violations.map(v=>({rule:v.id,count:v.nodes.length,examples:v.nodes.slice(0,3).map(n=>[n.target.join(' '),n.failureSummary])}))});
  if(issues.length){findings.push([label,issues]);log(label,issues.map(i=>i.rule+' '+i.count).join(', '))}
}
async function layout(p,label){
  const m=await p.evaluate(()=>{
    const visible=x=>!!x.offsetHeight;
    let controls=[...document.querySelectorAll('.menu-button,.action-bar a,.button,.lang-link,.chip,.site-menu a,.header-call,.hero-location,.visit-options a,.visit-route,.book-price')].filter(visible);
    const bad=controls.filter(e=>e.offsetHeight<43||e.offsetWidth<43||e.getBoundingClientRect().right>innerWidth+1||e.getBoundingClientRect().left< -1).map(e=>e.className+' '+e.offsetWidth+'x'+e.offsetHeight);
    const clipped=[...document.querySelectorAll('h1,h2,h3,.price-table,.header-inner,td,th,.chip span,.button,.booking-form,.footer-grid,.day-bar,.actions,.visit-options a,.visit-choice,.today-days,.doctor,.brand,.faq,.lang-link,.menu-button')].filter(e=>visible(e)&&!e.closest('.visually-hidden')&&e.offsetWidth>2&&e.scrollWidth>e.clientWidth+2&&getComputedStyle(e).display!=='inline').map(e=>[e.className||e.tagName, e.textContent.slice(0,26),e.scrollWidth-e.clientWidth]);
    const visit = document.querySelector('.visit-card');
    if(visit) {
      const first = visit.getBoundingClientRect().top;
      if([...document.querySelectorAll('.docs figcaption')].some(el=>el.getBoundingClientRect().bottom+8>first))clipped.push('Doctor caption');
      if(!document.querySelector('.header-call').offsetWidth && !document.querySelector('.action-bar').offsetWidth)bad.push('Call action unavailable');
    }
    return {overflow:document.documentElement.scrollWidth-innerWidth,bad,clipped,unlabelled:[...document.querySelectorAll('input,select,textarea')].filter(e=>!e.labels.length&&!e.getAttribute('aria-label')).length,tracking:!!document.querySelector('[data-analytics-site]:not([hidden]),script[src*="googletagmanager"]'),badImage:[...document.images].filter(i=>i.complete&&!i.naturalWidth).length};
  });
  check(m.overflow<=1&&!m.bad.length&&!m.clipped.length&&!m.unlabelled&&!m.tracking&&!m.badImage,label,JSON.stringify(m).slice(0,440))
}
async function sweep(browser){
  const p=await start(browser);
  const urls=['','hi/','contact.html','hi/contact.html','implant.html','hi/implant.html','rct.html','hi/rct.html','prices.html','hi/prices.html','treatments.html','about.html','blog.html','knocked-out-tooth.html','hi/post-dant-dard.html','privacy-policy.html'];
  for (const width of [390,1366,768,320]) {
    await size(p,width);
    for(const url of urls) {
      await go(p,url);const label=width+'-'+(url.replace('/','-').replace('.html','')||'home');await layout(p,label);
      if([390,1366].includes(width) && ['','hi/','contact.html','hi/contact.html','implant.html','hi/implant.html','prices.html','hi/prices.html','rct.html','hi/rct.html','knocked-out-tooth.html'].includes(url)){
        await shot(p,label);await audit(p,label);
        if(url.endsWith('contact.html')){
          await p.click('.lead a[href="#book"]');await waits(150);
          await shot(p,label+'-book'); if(width===390){await p.click('.mobile-preview summary');await p.$eval('.mobile-preview',el=>el.scrollIntoView({block:'center'}));await shot(p,label+'-preview')}
        }
      }
      if(width===768&&['','hi/contact.html','rct.html'].includes(url))await shot(p,label);
    }
    log('Swept',width,urls.length,'pages');
  }
  await size(p,640);
  for (const route of ['','hi/','prices.html','hi/contact.html','rct.html']){await go(p,route);await layout(p,'200% equivalent '+route)}
  await p.close()
}
async function journeys(browser) {
  const p=await start(browser);
  for(const w of [390,1366]){
    await size(p,w);
    for(const lang of ['','hi/']){
      await go(p,lang||'/');
      await p.keyboard.press('Tab');check(await p.evaluate(()=>document.activeElement.matches('.skip')),'skip first',w,lang);
      await p.keyboard.press('Enter');await waits(40);check(new URL(p.url()).hash==='#main','skip target',w,lang);
      if(w<600){
        await p.focus('.menu-button');await p.keyboard.press('Enter');await p.keyboard.press('Tab');
        check(await p.evaluate(()=>document.activeElement.matches('.site-menu a:focus-visible')),'menu focus',lang);
        await p.keyboard.press('Escape');await waits(60);
        check(await p.evaluate(()=>document.activeElement.matches('.menu-button')&&!document.querySelector('.site-menu').offsetHeight),'escape',lang);
        await p.click('.menu-button');
        check(await p.evaluate(()=>Array.from(document.querySelectorAll('.action-bar a')).every(e=>Math.abs(e.getBoundingClientRect().bottom-innerHeight)<2)),'sticky bottom',lang);
      }
      await Promise.all([p.waitForNavigation(),p.click('.site-menu a[href="prices.html"]')]);
      check(p.url().endsWith(lang+'prices.html'),'prices menu');
      await Promise.all([p.waitForNavigation(),p.click('.lang-link')]);check(p.url().endsWith(lang?'/'+'prices.html':'hi/prices.html'),'twin link',lang);
      await go(p,lang+'rct.html');await p.click('.toc a[href^="#"]');await waits(60);
      const y=await p.evaluate(()=>document.getElementById(location.hash.slice(1))?.getBoundingClientRect().top);
      check(y>=66&&y<inner(w),'toc target',w,lang,y);
      await p.reload();check(await p.evaluate(()=>!!document.getElementById(location.hash.slice(1))),'deep reload',lang);
      await p.click('.faqs summary');check(await p.$eval('.faqs details',d=>d.open),'faq',lang);
      check(await p.$eval('#bk-treatment',e=>e.selectedIndex>0),'preselect',lang);
      await go(p,lang+'contact.html#bad%');check(!await p.$('.map iframe'),'map pre-consent');
      await p.click('[data-map] button');const dest=await p.$eval('.map iframe',e=>e.src);
      check(new URL(dest).searchParams.get('q')==='Deeksha Dental Care Bikaner','map request',dest);
    }
    await go(p,'missing-test/foo/bar',404);
    check(await p.$eval('link[rel=stylesheet][href*="site.css"]',el=>!!el.sheet),'404 css');
    await p.keyboard.press('Tab');await p.keyboard.press('Enter');await waits(90);
    check(p.url().endsWith('/missing-test/foo/bar#main'),'404 skip',p.url());
    check(await p.$eval('.brand',a=>a.pathname==='/index.html'),'404 logo');
  }
  await size(p,390);
  for(const lang of ['','hi/']){
    await go(p,lang+'prices.html#book');
    await Promise.all([p.waitForNavigation(),p.click('.urgent-contact a')]);
    check(p.url().endsWith(lang+'contact.html#urgent'),'emergency destination',lang);
    check(await p.$eval('#urgent',e=>e.getBoundingClientRect().top>=65&&e.getBoundingClientRect().top<250&&e.querySelector('a[href="tel:108"]')!==null),'visible urgent help',lang);
    for(const item of ['composite','full-mouth-rehabilitation','rct','scaling']){
      await go(p,lang+item+'.html');
      const tracks=await p.$eval('video',async video=>{
        const result=[];
        for(const node of video.querySelectorAll(':scope > track')){
          const loaded=new Promise((resolve,reject)=>{
            node.addEventListener('error',()=>reject(Error('Failed caption '+node.src)),{once:true});
            node.addEventListener('load',resolve,{once:true});
          });
          node.track.mode='showing';
          if(node.readyState!==2)await loaded;
          const cue=node.track.cues[0];
          result.push([node.srclang,cue.startTime,cue.endTime,cue.text]);
          node.track.mode='disabled';
        }
        return result;
      });
      check(tracks.length===2&&tracks[0][0]===(lang?'hi':'en')&&tracks.every(([code,start,end,txt])=>start===0&&end>start&&txt.length>5),'caption cues',lang,item);
    }
  }
  await p.close();log('Journey checks completed including both emergency routes and all 16 caption tracks');
}
function inner(w){return w<600?780:900}
(async()=>{
  const browser=await pp.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--disable-background-networking','--disable-component-update']});
  try{log(await browser.version());await journeys(browser);await sweep(browser)}
  finally{await browser.close();fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({failures,errors,findings},null,2)); log('layout/journey failures',failures.length,'browser errors',errors.length,errors.slice(0,4),'axe reports with findings',findings.length);if(errors.length+failures.length+findings.length)process.exitCode=1}
})().catch(e=>{console.error(e);process.exitCode=1})
