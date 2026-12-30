// node visit-test.cjs [http://localhost:8766/] [path/to/chrome]
// Local only. Exercise the shortcuts without submitting a booking or opening WhatsApp.
'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const {existsSync} = require('node:fs');
const {pathToFileURL} = require('node:url');

async function puppeteerCore() {
  const locations = [__dirname, process.cwd()];
  if (process.env.APPDATA) locations.push(path.join(process.env.APPDATA, 'npm', 'node_modules', 'lighthouse'));
  const entry = require.resolve('puppeteer-core', {paths: locations});
  return (await import(pathToFileURL(entry).href)).default;
}

async function scenario(browser, base, hi, width) {
  const page = await browser.newPage();
  const phone = width === 390;
  const label = (hi ? 'hi' : 'en') + ' ' + width + 'px';
  const errors = [];
  const home = new URL(hi ? 'hi/' : './', base);
  const name = hi ? 'परीक्षण 123' : 'Example 123';
  const note = 'QA + 456 & परीक्षण';
  const days = ['2026-12-28', '2026-12-29', '2026-12-30'];

  async function seedDraft() {
    await page.waitForSelector('[data-booking]:not([hidden])');
    await page.evaluate((name, note) => {
      for (const [id, value] of [['bk-name', name], ['bk-note', note]]) {
        const field = document.getElementById(id);
        field.value = value;
        field.dispatchEvent(new Event('input', {bubbles:true}));
        field.dispatchEvent(new Event('change', {bubbles:true}));
      }
    }, name, note);
  }

  async function verifyDraft(text) {
    assert.equal(await page.$eval('#bk-name', el => el.value), name, 'Name was lost');
    assert.equal(await page.$eval('#bk-note', el => el.value), note, 'Note was lost');
    const drafts = await page.$$eval('[data-preview-text]', nodes => nodes.map(el => el.textContent));
    assert(drafts.length > 0, 'Missing booking preview');
    for (const draft of drafts) {
      for (const value of [text, name, note]) assert(draft.includes(value), 'Preview missing ' + value);
    }
  }

  async function activate(selector) {
    await page.waitForSelector(selector, {visible:true});
    const href = await page.$eval(selector, el => el.href);
    assert.equal(href, new URL('#book', page.url()).href, 'Shortcut must stay on this page');
    await page.$eval(selector, el => el.scrollIntoView({block:'center', behavior:'instant'}));
    if (phone) await page.tap(selector);
    else {
      await page.focus(selector);
      await page.keyboard.press('Enter');
    }
    await page.waitForFunction(() => {
      const box = document.querySelector('#book').getBoundingClientRect();
      return location.hash === '#book' && box.top < innerHeight - 80 && box.bottom > 80;
    });
  }

  try {
    page.setDefaultTimeout(12000);
    await page.setCacheEnabled(false);
    await page.setViewport({width, height:phone ? 844 : 900, isMobile:phone, hasTouch:phone});
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.emulateTimezone('America/Los_Angeles');
    await page.setRequestInterception(true);
    page.on('request', req => {
      const url = new URL(req.url());
      if (url.origin === base.origin || url.protocol === 'data:') return req.continue();
      errors.push('Blocked external request to ' + url.origin);
      return req.abort();
    });
    page.on('response', res => { if (res.status() >= 400) errors.push(res.status() + ' ' + new URL(res.url()).pathname); });
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.evaluateOnNewDocument(() => {
      const NativeDate = Date;
      let instant = NativeDate.parse('2026-12-26T18:30:00+05:30');
      window.setClock = iso => { instant = NativeDate.parse(iso); };
      window.Date = class extends NativeDate {
        constructor(...args) { super(...(args.length ? args : [instant])); }
        static now() { return instant; }
      };
      window.open = () => { throw new Error('Unexpected handoff'); };
      document.addEventListener('submit', e => {
        e.preventDefault();
        throw new Error('Unexpected booking submission');
      }, true);
    });
    assert.equal((await page.goto(home.href)).status(), 200);
    assert.equal(await page.$eval('html', el => el.lang), hi ? 'hi' : 'en-IN');
    await page.waitForSelector('a[data-visit-day]', {visible:true});
    const dates = await page.$$eval('a[data-visit-day]', links => links.map(a => a.dataset.visitDay));
    assert.deepEqual(dates, days, 'After Saturday’s cutoff, the next three open days start Monday');
    await seedDraft();
    for (const day of days) {
      await activate('a[data-visit-day="' + day + '"]');
      assert.equal(await page.$eval('[name="day-choice"]:checked', el => el.value), day);
      await verifyDraft(day.slice(-2));
    }

    await page.evaluate(() => {
      window.setClock('2026-12-30T18:01:00+05:30');
      window.dispatchEvent(new Event('pageshow'));
    });
    assert.equal(await page.$eval('[data-visit-day]', el => el.dataset.visitDay), '2026-12-31');
    assert.equal(await page.$eval('#bk-day', el => el.value), days[2], 'Do not silently drop an expired choice');
    assert.equal(await page.$eval('[data-day-error]', el => el.hidden), false);
    await activate('[data-visit-day="2026-12-31"]');
    assert.equal(await page.$eval('[data-day-error]', el => el.hidden), true);
    await verifyDraft('31');
    const priceLink = '.hero a[href="prices.html"]';
    assert.equal(await page.$eval(priceLink, el => el.href), new URL('prices.html', home).href);
    await Promise.all([page.waitForNavigation(), phone ? page.tap(priceLink) : page.click(priceLink)]);
    assert.equal(page.url(), new URL('prices.html', home).href);
    await page.waitForSelector('.price-board', {visible:true});
    await seedDraft();
    const root = await page.$eval('#bk-treatment option[data-treatment="root-canal"]', el =>
      ({text:el.textContent.trim(), index:el.index}));
    assert(root.index > 0 && root.text, 'Missing root canal choice');
    await activate('a[data-book-treatment="root-canal"]');
    const selected = () => page.$eval('#bk-treatment', el => el.selectedIndex);
    assert.equal(await selected(), root.index);
    await verifyDraft(root.text);
    const other = await page.$eval('#bk-treatment', el => {
      const option = [...el.options].find(o => o.index > 0 && !o.selected && !o.disabled);
      return {text:option.textContent.trim(), value:option.value, index:option.index};
    });
    await page.select('#bk-treatment', other.value);
    assert.equal(await selected(), other.index, 'Patient can change the treatment');
    await verifyDraft(other.text);
    await activate('a[data-book-treatment="consultation"]');
    assert.equal(await selected(), 0, 'Consultation should select the general check-up');
    await verifyDraft(await page.$eval('#bk-treatment', el => el.options[0].textContent.trim()));
    assert.deepEqual(errors, []);
    console.log('PASS ' + label + ' visit dates, prices, treatment changes and draft preservation');
  } catch (error) {
    console.error('FAIL ' + label, errors);
    throw error;
  } finally { await page.close(); }
}

async function main() {
  const base = new URL(process.argv[2] || 'http://localhost:8766/');
  assert(['localhost','127.0.0.1'].includes(base.hostname) && ['http:','https:'].includes(base.protocol) &&
    !base.username && !base.password && !base.search && !base.hash, 'Only a local preview URL is allowed');
  if (!base.pathname.endsWith('/')) base.pathname += '/';
  const executablePath = process.argv[3] || process.env.CHROME_PATH || [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome', '/usr/bin/chromium'
  ].find(existsSync);
  assert(executablePath && existsSync(executablePath), 'Supply the Chrome executable as the second argument');
  const puppeteer = await puppeteerCore();
  const browser = await puppeteer.launch({executablePath, headless:true, args:[
    '--disable-background-networking', '--disable-component-update', '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'
  ]});
  try {
    console.log(await browser.version(), base.href);
    for (const hi of [false,true]) for (const width of [390,1366]) await scenario(browser, base, hi, width);
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
