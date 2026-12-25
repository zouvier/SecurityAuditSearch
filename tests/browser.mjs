// Run the actual generated entry point. The only synthetic replies exercise error and change states.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium, webkit } from 'playwright';
import axe from 'axe-core';

const dist = resolve('dist');
const snapshot = JSON.parse(await readFile(resolve(dist, 'registry.json'), 'utf8'));
const mime = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = resolve(
      dist,
      '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname))
    );
    const type = mime[extname(path)];
    if (!path.startsWith(dist + sep) || !type) throw Error();
    const content = await readFile(path);
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(content);
  } catch {
    res.writeHead(404).end();
  }
});
const browserName = process.env.BROWSER || 'chromium';
if (!['chromium', 'chrome', 'webkit'].includes(browserName))
  throw Error('BROWSER must be chromium, chrome or webkit');
const browser =
  browserName === 'webkit'
    ? await webkit.launch()
    : await chromium.launch(browserName === 'chrome' ? { channel: 'chrome' } : {});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = 'http://127.0.0.1:' + server.address().port + '/';
const screenshots = process.env.SCREENSHOTS;
const issues = [],
  axeProblems = [];
let screens = 0,
  scans = 0;
const prefKey = 'audit-atlas.preferences.v1';

function observe(page) {
  page.setDefaultTimeout(6500);
  page.on('pageerror', (error) => issues.push('JS ' + error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('Invalid report URL'))
      issues.push(msg.text().slice(0, 200));
  });
  page.on('request', (req) => {
    if (!req.url().startsWith(origin) && !req.url().startsWith('blob:'))
      issues.push('Unexpected request ' + req.url());
  });
  page.on('response', (res) => {
    if (!res.ok()) issues.push(res.status() + ' ' + res.url());
  });
}
async function open(context, route = 'explore') {
  const page = await context.newPage();
  observe(page);
  await page.goto(origin + '#' + route);
  await page.locator('#view-title').waitFor();
  return page;
}

async function fit(page, label) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll('svg.icon')]
        .filter((icon) => icon.getBoundingClientRect().width > 0)
        .every((icon) => icon.getBBox().width > 0),
    null,
    { timeout: 3500 }
  );
  const over = await page.evaluate(() => {
    const nodes = [
      document.documentElement,
      ...document.querySelectorAll(
        'dialog[open],.modal-body, .compare-side, .table-shell, .detail-actions, .toolbar, .frame:not(.hero .frame), .searchbar, .hero-copy, .report-row'
      ),
    ];
    return nodes
      .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
      .map((el) => [el.tagName, el.className, el.scrollWidth, el.clientWidth]);
  });
  assert.deepEqual(over, [], label + ' has horizontal overflow ' + JSON.stringify(over));
  const broken = await page.evaluate(async () => {
    await Promise.all([...document.images].map((i) => i.decode().catch(() => null)));
    return [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src);
  });
  assert.deepEqual(broken, [], label + ' broken images');
  screens++;
}

async function audit(page, label, save = true) {
  await fit(page, label);
  // Playwright's WebKit screenshot helper injects inline CSS, which conflicts with this page's CSP.
  // Capture reference images in Chromium and keep the same strict CSP for both test journeys.
  if (save && screenshots && browserName !== 'webkit') {
    await mkdir(screenshots, { recursive: true });
    await page.screenshot({
      path: resolve(screenshots, browserName + '-' + label + '.png'),
      caret: 'initial',
    });
  }
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => {
    const audit = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      resultTypes: ['violations'],
    });
    return audit.violations.map((v) => ({
      rule: v.id,
      count: v.nodes.length,
      items: v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]),
    }));
  });
  scans++;
  if (violations.length) {
    console.error(label, JSON.stringify(violations));
    axeProblems.push(label);
  }
}
function act(container, name, id) {
  return container.locator(
    '[data-act="' + name + '"]' + (id === undefined ? '' : '[data-id="' + id + '"]')
  );
}
async function navigate(page, key) {
  await page.locator('nav a[href="#' + key + '"]').click();
  await page.locator('nav a[aria-current][href="#' + key + '"]').waitFor();
}
async function keyTest(page) {
  // WebKit follows the macOS Full Keyboard Access setting for links.
  if (browserName === 'webkit') await page.locator('.skip').focus();
  else await page.keyboard.press('Tab');
  assert.ok(await page.locator('.skip').evaluate((el) => el === document.activeElement));
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'main');
  await page.keyboard.press('/');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'query');
  await act(page, 'filters').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'dialog-title');
  await page.keyboard.press('Tab');
  assert.ok(await page.evaluate(() => !!document.activeElement.closest('#dialog')));
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.act), 'filters');
}

async function verifyExport(page, format) {
  await act(page, 'export').click();
  const ready = page.waitForEvent('download');
  await act(page, 'download', format).click();
  const download = await ready;
  assert.ok(download.suggestedFilename().endsWith('.' + format));
  const path = await download.path();
  const text = await readFile(path, 'utf8');
  if (format === 'json') {
    const rows = JSON.parse(text);
    assert.equal(rows.length, 2);
    assert.ok(
      rows.every((row) => row.protocol === 'Uniswap' && row.links[0].url.startsWith('https://github.com/'))
    );
  } else {
    assert.ok(text.includes('"date_meaning"') && text.includes('"report_url"'));
    assert.equal(text.trim().split('\r\n').length, 3);
  }
  assert.ok(!text.includes(prefKey));
  await download.delete();
}

async function journey(mobile) {
  const suffix = mobile ? 'phone' : 'desktop';
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
    acceptDownloads: true,
  });
  if (browserName !== 'webkit') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await open(context);
  const main = page.locator('#main'),
    dialog = page.locator('#dialog'),
    rows = page.locator('.report-row');
  const search = page.locator('#query');
  const card = (id) => page.locator('[data-row="' + id + '"]');
  const prefs = () => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), prefKey);
  console.log(suffix, 'explore and search');
  await audit(page, suffix);
  assert.equal(await rows.count(), 15);
  assert.equal(await page.locator('#matches').innerText(), snapshot.reports.length + ' reports');
  if (!mobile) {
    await keyTest(page);
    await act(main, 'sort', 'date').click();
    assert.equal(await page.locator('[aria-sort]').getAttribute('aria-sort'), 'ascending');
    await page.getByRole('button', { name: 'Next page' }).click();
    assert.match(page.url(), /page=2/);
    await page.reload();
    await page.locator('.page[aria-current]').waitFor();
    assert.equal(await page.locator('.page[aria-current]').innerText(), '2');
    await navigate(page, 'explore');
    await page.locator('main select[name=firm]').selectOption('OpenZeppelin');
    await page.locator('main select[name=network]').selectOption('EVM');
    await page.locator('main select[name=year]').selectOption('2024');
    const filtered = await rows.evaluateAll((els) => els.map((row) => row.dataset.row));
    assert.ok(
      filtered.length &&
        filtered.every((id) =>
          snapshot.reports.some(
            (r) =>
              r.id === id &&
              r.firm === 'OpenZeppelin' &&
              r.date.startsWith('2024') &&
              r.networks.includes('EVM')
          )
        )
    );
    await act(main, 'reset').click();
  } else {
    await page.locator('main select[name=order]').selectOption('asc');
    assert.match(page.url(), /date-asc/);
    await page.locator('main select[name=order]').selectOption('');
  }
  await search.fill('missing audit xyz987');
  await main.getByText('No matching reports').waitFor();
  await act(main, 'reset').click();
  await search.fill('e9b50f5');
  assert.equal(await rows.count(), 2);
  await act(main, 'filters').click();
  await dialog.locator('[name=firm]').selectOption('OpenZeppelin');
  await dialog.locator('[name=network]').selectOption('EVM');
  await dialog.locator('[name=from]').fill('2026-12-01');
  await dialog.locator('[name=to]').fill('2026-08-01');
  await dialog.locator('button.primary').click();
  assert.match(await dialog.locator('.validation').innerText(), /end date/);
  await audit(page, suffix + '-filters');
  await dialog.locator('[name=to]').fill('2026-12-25');
  await dialog.locator('[name=code]').check();
  await dialog.locator('button.primary').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await rows.count(), 1);
  await page.reload();
  await rows.first().waitFor();
  assert.equal(await rows.count(), 1);
  assert.equal(await search.inputValue(), 'e9b50f5');
  await act(main, 'filters').click();
  await act(dialog, 'clear-filters').click();
  await dialog.locator('button.primary').click();
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await rows.count(), 2, page.url());
  const first = await rows.first().getAttribute('data-row');
  const second = await rows.last().getAttribute('data-row');
  const record = snapshot.reports.find((r) => r.id === first);
  await verifyExport(page, 'csv');
  await verifyExport(page, 'json');
  console.log(suffix, 'citations, comparison and timeline');
  await act(main, 'detail', first).click();
  await dialog.locator('#dialog-title').waitFor();
  assert.equal(await dialog.locator('#dialog-title').innerText(), record.title);
  assert.ok(page.url().includes('report=' + first));
  await page.reload();
  await dialog.locator('#dialog-title').waitFor();
  assert.equal(await dialog.locator('.detail-actions a').getAttribute('href'), record.links[0].url);
  assert.ok(await dialog.getByText('Sources and evidence').isVisible());
  await audit(page, suffix + '-detail');
  await act(dialog, 'save', first).click();
  assert.equal(await page.locator('#toast').innerText(), 'Report saved');
  if (browserName !== 'webkit') {
    await act(dialog, 'permalink').click();
    await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Record link copied');
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      origin + '#explore?report=' + first
    );
    await act(dialog, 'copy').first().click();
    await page.waitForFunction(
      () => document.querySelector('#toast').textContent === 'Code reference copied'
    );
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), record.refs[0].sha);
  }
  await act(dialog, 'pair', second).click();
  assert.equal(await dialog.locator('.compare-side').count(), 2);
  assert.match(await dialog.locator('.overlap').innerText(), /e9b50f5/);
  await audit(page, suffix + '-compare');
  const before = await dialog.locator('.compare-side h3').allTextContents();
  await act(dialog, 'swap').click();
  assert.deepEqual(await dialog.locator('.compare-side h3').allTextContents(), before.reverse());
  await act(dialog, 'compare-done').click();
  await act(main, 'compare-mode').click();
  await card(first).locator('input').click();
  assert.equal(await act(main, 'compare').isDisabled(), true);
  await card(second).locator('input').click();
  await act(main, 'compare').click();
  assert.equal(await dialog.locator('#dialog-title').innerText(), 'Compare scope');
  await act(dialog, 'compare-done').click();
  await act(main, 'save', second).click();
  await act(main, 'view', 'protocols').click();
  await main.locator('.group-link').click();
  await main.getByRole('heading', { name: 'Uniswap', exact: true }).waitFor();
  await main.locator('details.trail summary').click();
  const ref = main.locator('[data-act=reference][data-id^=e9b50f5]').first();
  await ref.click();
  assert.equal(await rows.count(), 2);
  await audit(page, suffix + '-timeline');
  await ref.click();
  assert.ok((await rows.count()) > 2);
  await act(main, 'watch', 'Uniswap').click();
  await navigate(page, 'saved');
  await act(main, 'pin', second).click();
  await page.reload();
  await rows.first().waitFor();
  assert.equal(await rows.first().getAttribute('data-row'), second);
  assert.deepEqual((await prefs()).pinned, [second]);
  assert.deepEqual((await prefs()).watch, ['Uniswap']);
  await audit(page, suffix + '-saved');
  console.log(suffix, 'persistence and privacy');
  const other = await browser.newContext();
  const separate = await open(other, 'saved');
  await separate.getByText('No saved reports').waitFor();
  assert.equal(await separate.evaluate((key) => localStorage.getItem(key), prefKey), null);
  await other.close();
  const peer = await open(context, 'saved');
  await act(main, 'save', second).click();
  await peer.locator('[data-row="' + second + '"]').waitFor({ state: 'detached' });
  assert.deepEqual((await prefs()).pinned, []);
  assert.equal(await peer.locator('.report-row').count(), 1);
  await peer.close();
  await act(main, 'save', first).click();
  await page.reload();
  await main.getByText('No saved reports').waitFor();
  await navigate(page, 'watchlist');
  await act(main, 'view', 'changes').click();
  await main.locator('.events, .empty').first().waitFor();
  await act(main, 'manage').first().click();
  await dialog.locator('#picker').fill('Aav');
  assert.equal(await dialog.locator('[data-option]:visible').count(), 1);
  await act(dialog, 'watch', 'Aave').click();
  assert.equal(await dialog.locator('#picker').inputValue(), 'Aav');
  await audit(page, suffix + '-picker');
  await act(dialog, 'watch', 'Aave').click();
  await dialog.locator('#picker').fill('Uni');
  await act(dialog, 'watch', 'Uniswap').click();
  await act(dialog, 'close').first().click();
  await main.getByText('Choose protocols to follow').waitFor();
  assert.deepEqual((await prefs()).watch, []);
  await navigate(page, 'sources');
  assert.equal(await main.locator('.source-table tbody tr').count(), snapshot.sources.length);
  await audit(page, suffix + '-sources');
  const sourceCount = main.locator('a[href="#explore?source=lido"]');
  const n = Number.parseInt(await sourceCount.innerText());
  await sourceCount.click();
  await main.getByText('Source · Lido', { exact: false }).first().waitFor();
  assert.equal(await page.locator('#matches').innerText(), n + ' reports');
  await act(main, 'detail').first().click();
  const locator = await dialog.locator('a[href*="README.md"]').first().getAttribute('href');
  assert.match(locator, /lidofinance\/audits\/blob\/[0-9a-f]{40}\/README.md\?plain=1#L\d+/);
  await act(dialog, 'close').first().click();
  await act(page.locator('header'), 'theme').click();
  await page.reload();
  await page.locator('html[data-theme=dark]').waitFor();
  await navigate(page, 'explore');
  await audit(page, suffix + '-dark');
  await context.close();
}

async function widths() {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await open(context);
  const main = page.locator('main');
  await act(main, 'save').first().click();
  const widths = [320, 360, 375, 390, 430, 570, 600, 760, 768, 861, 1024, 1080, 1280, 1600];
  console.log('Checking responsive states at', widths.join(', '));
  async function checkState(state, breakpoints = widths) {
    for (const width of breakpoints) {
      await page.setViewportSize({ width, height: 800 });
      await fit(page, state + ' ' + width);
    }
  }
  await checkState('explore');
  await act(main, 'view', 'protocols').click();
  await checkState('protocols');
  await navigate(page, 'saved');
  await checkState('saved');
  await navigate(page, 'sources');
  await checkState('sources');
  await navigate(page, 'explore');
  await main.locator('#query').fill('Uniswap margin');
  await act(main, 'detail').first().click();
  await checkState('report', [320, 375, 768, 1280]);
  await act(page.locator('dialog'), 'pair').first().click();
  await checkState('compare');
  await act(page, 'compare-done').click();
  await act(main, 'filters').click();
  await checkState('filters', [320, 375, 390, 768, 1280]);
  await context.close();
}

async function resilience() {
  console.log('Checking stale data, review alerts, private storage failures and invalid snapshots');
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const changed = structuredClone(snapshot);
  const record = changed.reports.find((r) => r.protocol === 'Uniswap');
  const link = record.links[0];
  const source = changed.sources.find((s) => s.id === link.source);
  source.error = 'Incomplete tree';
  link.stale = true;
  link.status = 'changed';
  link.observed = 'd'.repeat(40);
  changed.events = [
    {
      kind: 'changed',
      at: source.attempt,
      source: link.source,
      record: record.id,
      before: link.blob,
      after: link.observed,
      path: link.path,
    },
    { kind: 'failure', at: source.attempt, source: source.id, reason: source.error },
  ];
  await context.route('**/registry.json', (route) => route.fulfill({ json: changed }));
  const page = await open(context, 'sources');
  const main = page.locator('main'),
    dialog = page.locator('#dialog');
  await main.getByText('Some checks failed.', { exact: false }).waitFor();
  await audit(page, 'source-failure', false);
  await act(main.locator('.issues'), 'detail', record.id).click();
  await dialog.getByText('Observed replacement', { exact: false }).waitFor();
  assert.equal(await dialog.locator('.detail-actions a').first().getAttribute('href'), link.url);
  await act(dialog, 'watch', record.protocol).click();
  await act(dialog, 'compare-with').click();
  await main.locator('.compare-bar').waitFor();
  await navigate(page, 'watchlist');
  await act(main, 'view', 'changes').click();
  await main.getByText('PDF changed').waitFor();
  assert.equal(await main.locator('.events li').count(), 1);
  await act(main, 'mark-read').click();
  await page.reload();
  await main.getByText('PDF changed').waitFor();
  assert.ok(await act(main, 'mark-read').isDisabled());
  assert.equal(await page.locator('.unread').count(), 0);
  await audit(page, 'change-feed', false);
  await context.unroute('**/registry.json');
  const tampered = structuredClone(snapshot);
  tampered.reports[0].links[0].url = 'https://untrusted.invalid/file.pdf';
  await context.route('**/registry.json', (route) => route.fulfill({ json: tampered }));
  await page.reload();
  await main.getByText('Registry unavailable').waitFor();
  assert.equal(await main.locator('.report-row').count(), 0);
  await context.unroute('**/registry.json');
  await act(main, 'retry').click();
  await main.locator('#view-title').waitFor();
  await context.close();

  const noStorage = await browser.newContext();
  await noStorage.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage disabled', 'SecurityError');
      },
    })
  );
  const temp = await open(noStorage);
  await temp.locator('.banner').waitFor();
  await act(temp, 'save').first().click();
  await navigate(temp, 'saved');
  assert.equal(await temp.locator('.report-row').count(), 1);
  await temp.reload();
  await temp.getByText('No saved reports').waitFor();
  await noStorage.close();
}

try {
  await journey(false);
  await journey(true);
  await widths();
  await resilience();
  assert.deepEqual(issues, []);
  assert.deepEqual(axeProblems, []);
  console.log(browserName, 'passed', screens, 'layout checks and', scans, 'axe scans');
} finally {
  await browser.close();
  server.close();
}
