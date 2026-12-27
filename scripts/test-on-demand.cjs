const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(root, 'server.mjs'), 'utf8');

async function checkPhotoInteraction() {
  for (const match of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (match[1].trim()) new vm.Script(match[1]);
  }
  const { chromium } = require(process.env.SMART_RENEW_PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.SMART_RENEW_CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' });
  try {
    const page = await browser.newPage();
    const requests = [];
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      requests.push(url.pathname);
      if (url.pathname === '/retry.svg' && requests.filter(x => x === '/retry.svg').length === 1) return route.fulfill({ status: 503, body: '' });
      await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="green"/></svg>' });
    });
    const helpers = ['photoOnDemandHtml', 'loadPhotoOnDemand'].map(name => html.split(/\r?\n/).find(line => line.startsWith('function ' + name + '('))).join('\n');
    assert(helpers.includes('function loadPhotoOnDemand'));
    await page.setContent('<div id="fixture"></div>');
    await page.addScriptTag({ content: 'function escapeHtml(s){return String(s).replace(/[&<>"\x27]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",\x27"\x27:"&quot;","\x27":"&#39;"}[c]));}\n' + helpers });
    await page.evaluate(() => {
      window.cardClicks = 0;
      document.getElementById('fixture').innerHTML = '<article onclick="window.cardClicks++">' + photoOnDemandHtml('https://photos.invalid/first.svg', '测试照片') + '</article><label><input type="checkbox">' + photoOnDemandHtml('https://photos.invalid/second.svg', '另一张照片') + '</label>' + photoOnDemandHtml('https://photos.invalid/retry.svg', '重试照片');
    });
    assert.equal(requests.length, 0, 'initial render must not download photos');
    await page.locator('input').check();
    assert.equal(requests.length, 0, 'selecting an archive photo must not download it');
    await page.locator('article button').click();
    await page.locator('article img').waitFor();
    assert.deepEqual(requests, ['/first.svg']);
    assert.equal(await page.evaluate(() => window.cardClicks), 0, 'view photo must not navigate the project card');
    await page.locator('label button').focus();
    await page.keyboard.press('Enter');
    await page.locator('label img').waitFor();
    assert.deepEqual(requests, ['/first.svg', '/second.svg']);
    await page.locator('button').click();
    await page.getByRole('button', { name: '加载失败，点击重试' }).waitFor();
    await page.getByRole('button', { name: '加载失败，点击重试' }).click();
    await page.locator('img').nth(2).waitFor();
    assert.equal(requests.filter(x => x === '/retry.svg').length, 2);
    console.log('PASS photos: no initial/selection download; explicit click/keyboard; failure retry; no accidental navigation');
  } finally { await browser.close(); }
}

async function checkWorkerDemand() {
  const workerSource = server.slice(server.indexOf('async function claimNextGroupRelayJob()'), server.indexOf('\nserver.listen(')).replaceAll('import.meta.url', JSON.stringify(pathToFileURL(path.join(root, 'server.mjs')).href));
  let watcherCallbacks;
  let claims = 0;
  let registrations = 0;
  const queue = [];
  const running = new Map();
  const started = [];
  const timers = [];
  const sdk = { init: () => ({ database: () => ({ collection: () => ({ where: () => ({ watch: callbacks => { watcherCallbacks = callbacks; return { close() {} }; } }) }) }) }) };
  const context = vm.createContext({
    groupRelaySecret: 'test-secret', groupVisionApiKey: 'test-key', groupVisionBaseUrl: 'https://model.invalid',
    groupRelayWatchAccessKey: 'test-notification-key', groupRelayFallbackPollMs: 0, groupRelayWorkerId: 'test-worker', groupRelayMaxConcurrency: 2,
    activeGroupRelayJobs: new Set(), groupRelayDraining: false, groupRelayWakeRequested: false,
    createRequire: () => name => name === '@cloudbase/node-sdk' ? sdk : name === '@cloudbase/database' ? { Db: {} } : class {},
    URL, console: { log() {}, error() {} }, setTimeout: (fn, delay) => { timers.push({ fn, delay }); return timers.length; },
    relayRequest: async pathname => {
      if (pathname.endsWith('/register')) { registrations++; return { ok: true, status: 200 }; }
      claims++;
      const job = queue.shift();
      return { ok: true, status: job ? 200 : 204, json: async () => job };
    },
    processGroupRelayJob: job => { started.push(job.id); return new Promise(resolve => running.set(job.id, resolve)); }
  });
  new vm.Script(workerSource).runInContext(context);
  await vm.runInContext('startGroupRelayWorker()', context);
  assert.equal(registrations, 1);
  assert.equal(claims, 0, 'startup must subscribe without claiming tasks');
  watcherCallbacks.onChange({ docs: [] });
  watcherCallbacks.onChange({ docs: [{ jobId: 'expired', expiresAt: '2000-01-01' }] });
  assert.equal(claims, 0, 'empty/expired notifications must not start pickup');
  queue.push({ id: 'one' }, { id: 'two' }, { id: 'three' });
  watcherCallbacks.onChange({ docs: [{ jobId: 'three', expiresAt: new Date(Date.now() + 60000).toISOString() }] });
  await new Promise(setImmediate);
  assert.deepEqual(started, ['one', 'two']);
  running.get('one')();
  await new Promise(setImmediate);
  assert.deepEqual(started, ['one', 'two', 'three']);
  running.get('two')(); running.get('three')();
  await new Promise(setImmediate);
  const idleClaims = claims;
  await new Promise(setImmediate);
  assert.equal(claims, idleClaims);
  assert.equal(timers.length, 0, 'healthy idle worker must not schedule polling');
  assert.equal(context.activeGroupRelayJobs.size, 0);
  console.log('PASS worker: empty/expired notifications ignored; concurrency limit; queue drained once; no idle polling timer');
}

async function checkFallbackPolling() {
  const workerSource = server.slice(server.indexOf('async function claimNextGroupRelayJob()'), server.indexOf('\nserver.listen(')).replaceAll('import.meta.url', JSON.stringify(pathToFileURL(path.join(root, 'server.mjs')).href));
  let claims = 0;
  const timers = [];
  const context = vm.createContext({
    groupRelaySecret: 'test-secret', groupVisionApiKey: 'test-key', groupVisionBaseUrl: 'https://model.invalid',
    groupRelayWatchAccessKey: '', groupRelayFallbackPollMs: 15000, groupRelayWorkerId: 'test-worker', groupRelayMaxConcurrency: 2,
    activeGroupRelayJobs: new Set(), groupRelayDraining: false, groupRelayWakeRequested: false,
    console: { log() {}, error() {} },
    setTimeout: (fn, delay) => { timers.push({ fn, delay }); return timers.length; },
    relayRequest: async () => { claims++; return { ok: true, status: 204 }; },
    processGroupRelayJob: async () => {}
  });
  new vm.Script(workerSource).runInContext(context);
  await vm.runInContext('startGroupRelayWorker()', context);
  await new Promise(setImmediate);
  assert.equal(claims, 1, 'fallback must check the queue immediately');
  assert.equal(timers.length, 1);
  assert.equal(timers[0].delay, 15000, 'fallback interval must remain low frequency');
  console.log('PASS fallback: one immediate queue check; next check delayed 15 seconds');
}

(async () => {
  if (!process.argv.includes('--worker-only')) await checkPhotoInteraction();
  await checkWorkerDemand();
  await checkFallbackPolling();
})().catch(error => { console.error(error); process.exitCode = 1; });
