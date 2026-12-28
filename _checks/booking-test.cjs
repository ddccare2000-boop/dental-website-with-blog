// node booking-test.cjs [http://localhost:8766/] [path/to/chrome]
// Install a compatible puppeteer-core or put Lighthouse's node_modules on NODE_PATH.
// Chrome uses a new, temporary profile. The test never opens a real WhatsApp draft.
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

const destination = 'https://wa.me/919376585486';
const saturday = '2026-12-26';
const sunday = '2026-12-27';
const monday = '2026-12-28';

async function checkHours(page, hi) {
  const rows = await page.evaluate(({saturday, sunday}) => {
    const {clinicNow, statusText, openDays, dayProblem} = window.deekshaSite;
    const form = document.querySelector('[data-booking]');
    const times = form.dataset.times.split(',').map(Number);
    const closed = form.dataset.closed;
    return [
      ...['09:59','10:00','13:59','14:00','15:59','16:00','18:00','18:01','19:00'].map(time => [saturday, time]),
      [sunday, '12:00'], ['2026-12-31', '23:59'], ['2027-01-01', '00:00']
    ].map(([date, time]) => {
      const now = clinicNow(new Date(date + 'T' + time + ':00+05:30'));
      const first = openDays(now, times, closed, 1)[0];
      return [now.iso, statusText(now, times, closed), first, dayProblem(first, now, times, closed)];
    });
  }, {saturday, sunday});
  const open = hi ? /^अभी खुला/ : /^Open now/;
  assert.deepEqual(rows.map(row => open.test(row[1])),
    [false,true,true,false,false,true,true,true,false,false,false,false], 'Clinic opening boundaries');
  assert.match(rows[8][1], hi ? /सोमवार/ : /Monday/);
  assert.match(rows[9][1], hi ? /आज बंद/ : /Closed today/);
  assert.deepEqual(rows.map(row => row[2]), [
    ...Array(7).fill(saturday), monday, monday, monday, '2027-01-01', '2027-01-01'
  ], 'Same-day cutoff, Sunday and New Year');
  assert.equal(rows[11][0], '2027-01-01');
  assert(rows.every(row => row[3] === ''), 'First offered day must be valid');
}

async function checkBooking(page, hi, phone) {
  const fill = (selector, value) => page.$eval(selector, (el, value) => {
    el.value = value;
    for (const name of ['input','change']) el.dispatchEvent(new Event(name, {bubbles:true}));
  }, value);
  const click = selector => page.$eval(selector, el => el.click());
  const submit = () => click('[data-booking] [type=submit]');
  const choose = value => click('[name=day-choice][value="' + value + '"]');
  const opens = () => page.evaluate(() => window.testDrafts);
  const preview = () => page.$$eval('[data-preview-text]', els => els.map(el => el.textContent));
  const status = '[data-booking] [role=status]';
  const name = hi ? 'परीक्षण + 123' : 'Example + 123';
  const note = 'QA & + #%?\nपरीक्षण';
  assert(await page.$eval('[data-booking]', f => !!f.offsetHeight));
  assert(await page.$eval('[data-booking-fallback]', el => !el.offsetHeight));
  const offered = await page.$$eval('[name=day-choice]', inputs => inputs.map(el => el.value));
  assert.equal(offered[1], saturday);
  assert.equal(offered[2], monday);
  assert(!offered.includes(sunday));
  for (const badName of ['', '   ']) {
    await fill('#bk-name', badName);
    await submit();
    assert(await page.$eval('#bk-name', el => !el.validity.valid), 'Name required');
    assert.deepEqual(await opens(), []);
  }
  await fill('#bk-name', name);
  await choose('other');
  for (const badDate of ['', sunday, '2026-12-25']) {
    await fill('#bk-day', badDate);
    await submit();
    assert(await page.$eval('#bk-day', el => el.getAttribute('aria-invalid') === 'true'));
    const message = await page.$eval('[data-day-error]', el => el.offsetHeight && el.textContent);
    assert(message, 'Missing date feedback for ' + badDate);
    if (badDate === sunday) assert.match(message, hi ? /रविवार/ : /Sunday/);
    assert.deepEqual(await opens(), []);
  }
  // Keep the invalid date in the inactive field. Native validation must ignore it.
  await choose('');
  assert(await page.$eval('#bk-day', el => el.disabled && !el.willValidate));
  assert(await page.$eval('[data-day-error]', el => el.hidden));
  assert(await page.$eval('[data-booking]', el => el.checkValidity()));
  await submit();
  const any = await opens();
  assert.equal(any.length, 1, 'Any day must work after a past date');
  assert.doesNotMatch(new URL(any[0].url).searchParams.get('text'), /^(Day|दिन):/m);
  await choose('other');
  await fill('#bk-day', '2026-12-25');
  await choose(saturday);
  assert(await page.$eval('[data-session="0"]', el => el.disabled), 'Morning cutoff');
  assert(await page.$eval('[data-session="1"]', el => !el.disabled));
  await choose(monday);
  assert(await page.$eval('[data-session="0"]', el => !el.disabled));
  await click('[data-session="0"]');
  const when = await page.$eval('[data-session="0"]', el => el.value);
  const treatment = await page.$eval('#bk-treatment', el => el.options[1].value);
  await fill('#bk-treatment', treatment);
  await fill('#bk-note', note);
  if (phone) await click('.mobile-preview summary');
  const visible = phone ? '.mobile-preview [data-preview-text]' : '[data-preview] [data-preview-text]';
  assert(await page.$eval(visible, el => !!el.offsetHeight), 'Visible preview');
  const [draft, mobileDraft] = await preview();
  assert.equal(draft, mobileDraft);
  for (const part of [name, treatment, when, '2026', '28', note]) assert(draft.includes(part), 'Missing field ' + part);
  assert.match(draft, hi ? /^नमस्ते/ : /^Hello/);
  assert.equal((await opens()).length, 1, 'Editing must not trigger external handoff');
  await submit();
  await submit();
  let calls = await opens();
  assert.equal(calls.length, 2, 'Ignore accidental double submission');
  const url = new URL(calls[1].url);
  assert.equal(url.origin + url.pathname, destination);
  assert.deepEqual([...url.searchParams], [['text', draft]]);
  assert.equal(calls[1].target, '_blank');
  assert.match(calls[1].features, /noreferrer/);
  assert.match(calls[1].features, /noopener/);
  assert.equal(await page.$(status + ' a'), null, 'Do not put patient details in a link');
  assert.match(await page.$eval(status, el => el.textContent), hi ? /भेजें/ : /Send/);
  await click(status + ' button');
  calls = await opens();
  assert.equal(calls.length, 3, 'Retry must work after a blocked popup');
  assert.deepEqual(calls[2], calls[1]);
  await fill('#bk-note', 'New synthetic request');
  assert.equal(await page.$eval(status, el => el.textContent), '', 'Stale retry must disappear');
  await choose('other');
  await fill('#bk-day', '2027-01-04');
  await submit();
  calls = await opens();
  assert.equal(calls.length, 4);
  const fresh = new URL(calls[3].url).searchParams.get('text');
  assert.equal(fresh, (await preview())[0]);
  assert(fresh.includes('2027') && fresh.includes('New synthetic request') && !fresh.includes(note));
}

async function scenario(browser, base, hi, width, scripted) {
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  const label = (hi ? 'hi' : 'en') + ' ' + width + 'px ' + (scripted ? 'booking' : 'no JS');
  const errors = [];
  try {
    await page.setViewport({width, height: 844, isMobile: width < 600, hasTouch: width < 600});
    await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
    await page.emulateTimezone('America/Los_Angeles');
    await page.setRequestInterception(true);
    page.on('request', req => {
      const url = new URL(req.url());
      if (url.origin === base.origin || url.protocol === 'data:') return req.continue();
      // Stub external styles and analytics locally. All other off-origin requests fail the check.
      if (url.hostname === 'fonts.googleapis.com' && req.resourceType() === 'stylesheet')
        return req.respond({status:200,contentType:'text/css',body:''});
      if (url.hostname === 'www.googletagmanager.com' && req.resourceType() === 'script')
        return req.respond({status:200,contentType:'application/javascript',body:''});
      errors.push('Unexpected external request to ' + url.origin);
      return req.abort();
    });
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    page.on('response', res => { if (res.status() >= 400) errors.push(res.status() + ' ' + new URL(res.url()).pathname); });
    if (!scripted) await page.setJavaScriptEnabled(false);
    else await page.evaluateOnNewDocument(() => {
      const NativeDate = Date;
      const instant = NativeDate.parse('2026-12-26T13:01:00+05:30');
      window.Date = class extends NativeDate {
        constructor(...args) { super(...(args.length ? args : [instant])); }
        static now() { return instant; }
      };
      window.testDrafts = [];
      window.open = (url, target, features) => { window.testDrafts.push({url, target, features}); return null; };
    });
    const response = await page.goto(new URL((hi ? 'hi/' : '') + 'contact.html#book', base).href);
    assert.equal(response.status(), 200);
    assert.equal(await page.$eval('html', el => el.lang), hi ? 'hi' : 'en-IN');
    if (scripted) {
      await checkHours(page, hi);
      await checkBooking(page, hi, width < 600);
    } else {
      const fallback = await page.$eval('[data-booking-fallback] a', el => el.offsetHeight && el.href);
      const start = new URL(fallback);
      assert.equal(start.origin + start.pathname, destination);
      assert.match(start.searchParams.get('text'), hi ? /^नमस्ते/ : /^Hello/);
      assert(await page.$eval('[data-booking]', f => f.hidden && !f.offsetHeight));
      assert.equal(await page.$eval('#book a[href^="tel:"]', el => el.href), 'tel:+919376585486');
    }
    assert.deepEqual(errors, []);
    console.log('PASS ' + label);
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
    for (const hi of [false,true]) {
      for (const width of [390,1366]) await scenario(browser, base, hi, width, true);
      await scenario(browser, base, hi, 390, false);
    }
    console.log('PASS 6 local scenarios. WhatsApp handoffs intercepted. Delivery unverified.');
  } finally { await browser.close(); }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
