import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  byProtocol,
  csv,
  indexCitation,
  dayEnd,
  filterReports,
  fmt,
  health,
  indexText,
  prefs,
  scopeDiff,
  sharedReferences,
  sortReports,
  verifyLinks,
} from '../web/model.js';
import { html } from '../web/ui.js';

const data = JSON.parse(
  execFileSync(
    'python3',
    [
      '-c',
      'from registry.__main__ import *; print(json.dumps(project(load(DATA/"reports.json"),load(HISTORY))))',
    ],
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  )
);
const reports = data.reports;
const sample = reports[0];
const uniswap = filterReports(reports, { protocol: 'Uniswap' });
const index = new Map(reports.map((r) => [r.id, indexText(r)]));
const ids = (rows) => rows.map((row) => row.id);

test('name, firm, ecosystem, month, scope and reference search combine', () => {
  const query = {
    q: 'Uniswap 2026 margin',
    firm: 'OpenZeppelin',
    network: 'EVM',
    ref: 'e9b50f5',
    code: true,
  };
  const result = filterReports(reports, query, index);
  assert.equal(result.length, 2);
  assert.deepEqual(result, filterReports(reports, query));
  assert.equal(filterReports(result, { q: 'MarginAccountFactory.sol' }).length, 1);
  assert.equal(filterReports(result, { network: 'Solana' }).length, 0);
  assert.equal(filterReports(result, { from: '2026-12-09', to: '2026-12-09' }).length, 1);
  assert.equal(filterReports(result, { q: 'OPENZEPPELIN e9b50f5' }).length, 2);
  assert.equal(filterReports(result, { q: 'Uniswap no-such-scope' }).length, 0);
});

test('reference citations and repository facets include identical aliases', () => {
  const match = filterReports(reports, { q: 'RMC easy track', source: 'lido' });
  assert.equal(match.length, 1);
  assert.deepEqual(match, filterReports(reports, { q: 'RMC easy track', source: 'mix' }));
  const row = match[0];
  assert.match(indexCitation(row), /lidofinance\/audits\/blob\/[a-f0-9]{40}\/README.md\?plain=1#L\d+$/);
  assert.throws(() => indexCitation(row, '999/../'));
  assert.throws(() => indexCitation(row, -1));
  for (const report of reports)
    for (const ref of report.refs) {
      assert.equal(
        [
          !!ref.page,
          !!(ref.line && indexCitation(report, ref.line)),
          !!(ref.publication && report.article),
        ].filter(Boolean).length,
        1
      );
    }
});

test('partial dates stay partial and overlap filters without timezone drift', () => {
  const row = { ...sample, date: '2024-02' };
  assert.equal(dayEnd(row.date), '2024-02-29');
  assert.equal(fmt(row.date), 'Feb 2024');
  assert.equal(fmt('2026-12-25T01:00:00Z'), 'Dec 25, 2026');
  assert.equal(filterReports([row], { from: '2024-02-29' }).length, 1);
  assert.equal(filterReports([row], { from: '2024-03-01' }).length, 0);
  assert.equal(filterReports([row], { to: '2024-01-31' }).length, 0);
  assert.equal(filterReports([row], { to: '2024-02-04' }).length, 1);
});

test('pins sort first and timelines stay newest first without mutating input', () => {
  const before = ids(reports);
  const sorted = sortReports(reports);
  const pin = sorted.at(-1).id;
  assert.equal(sortReports(reports, 'date', 'desc', [pin])[0].id, pin);
  assert.deepEqual(ids(reports), before);
  const group = byProtocol(uniswap)[0];
  assert.equal(group.name, 'Uniswap');
  assert.equal(
    group.latest.date,
    uniswap
      .map((r) => r.date)
      .sort()
      .at(-1)
  );
  assert.equal(group.rows.length, uniswap.length);
  assert.ok(group.firms.includes('OpenZeppelin'));
});

test('scope comparison treats terms literally and shared references count reports once', () => {
  assert.deepEqual(scopeDiff({ scope: ['Pool', 'router'] }, { scope: ['PoolV2', 'Router'] }), {
    shared: ['router'],
    left: ['Pool'],
    right: ['PoolV2'],
  });
  assert.ok(sharedReferences(uniswap).find((x) => x.sha === 'e9b50f5' && x.count === 2));
  const refs = [{ sha: 'abcdef0' }, { sha: 'abcdef01234' }];
  assert.deepEqual(sharedReferences([{ id: 'a', refs }]), []);
  assert.deepEqual(
    sharedReferences([
      { id: 'a', refs },
      { id: 'b', refs },
    ]),
    [{ sha: 'abcdef0', count: 2 }]
  );
});

test('only valid bookmarks and explicitly saved pins survive loading', () => {
  const a = sample.id,
    b = reports[1].id;
  assert.deepEqual(
    prefs(
      { saved: [a, a, 0, 'bad'], pinned: [b, a], watch: ['bad', sample.protocol], theme: 'blue' },
      reports
    ),
    { saved: [a], pinned: [a], watch: [sample.protocol], theme: 'light', seen: '' }
  );
  assert.deepEqual(prefs(null, reports), prefs({ watch: 'Any protocol', saved: 'oops' }, reports));
  assert.deepEqual(prefs({ saved: [], pinned: [b] }, reports).pinned, []);
});

test('CSV handles commas, quotes, formula prefixes, evidence and dates', () => {
  const output = csv([{ ...sample, protocol: ' =1+1', firm: '@test', title: 'a, "b"', note: '-example' }]);
  assert.ok(output.includes('"\' =1+1"'));
  assert.ok(output.includes('"\'@test"'));
  assert.ok(output.includes('"\'-example"'));
  assert.ok(output.includes('"a, ""b"""'));
  assert.ok(output.includes(sample.links[0].url));
  assert.ok(output.includes(sample.confidence.date));
  assert.equal(output.trimEnd().split('\r\n').length, 2);
});

test('failures and changed editions remain discoverable', () => {
  for (const [status, stale, expected] of [
    ['current', false, 'Checked'],
    ['current', true, 'Stale'],
    ['removed', false, 'Removed'],
    ['changed', false, 'Changed'],
    ['unknown', false, 'Stale'],
  ]) {
    const row = { ...sample, links: [{ status, stale }], editions: [] };
    assert.equal(health(row), expected);
    assert.equal(filterReports([row], { attention: true }).length, expected === 'Checked' ? 0 : 1);
  }
  assert.equal(health({ ...sample, editions: [{ status: 'changed' }] }), 'Changed');
  assert.equal(health({ links: [{ status: 'current' }], editions: [{ status: 'archived' }] }), 'Checked');
});

test('browser only accepts matching pinned GitHub paths and allowlisted sources', () => {
  assert.equal(verifyLinks(data), data);
  for (const change of [
    (d) => (d.sources[0].url = 'https://github.com.untrusted.invalid/'),
    (d) => (d.sources[0].repo = 'another/project'),
    (d) => d.sources.push(d.sources[0]),
    (d) => (d.reports[0].links[0].revision = 'main'),
    (d) => (d.reports[0].links[0].url += '?extra'),
    (d) => (d.reports[0].links[0].url = 'javascript:alert(1)'),
    (d) => (d.reports[0].links[0].path = '../escape.pdf'),
    (d) => (d.reports[0].links[0].url = d.reports[0].links[0].url.replace('https://', 'https://user@')),
    (d) => (d.reports[0].article = 'https://www.openzeppelin.com/news/unlisted'),
    (d) => (d.reports[0].links = []),
  ]) {
    const altered = structuredClone(data);
    change(altered);
    assert.throws(() => verifyLinks(altered));
  }
});

test('dynamic HTML and attribute values are escaped while trusted fragments nest', () => {
  const value = '" /><script>unsafe</script>&';
  const inner = html(['<strong>', '</strong>'], value);
  const output = String(html(['<div title="', '">', '</div>'], value, [inner]));
  assert.ok(output.includes('&lt;script&gt;'));
  assert.ok(output.includes('&quot;'));
  assert.ok(output.includes('<strong>'));
  assert.equal(output.includes('<script>'), false);
});
