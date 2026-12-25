// Shared by the browser and the offline tests. Dates are calendar values, never local instants.
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
export const alphabetical = (a, b) => collator.compare(a, b);
export const unique = (list) => [...new Set(list)].sort(alphabetical);
export const dateNames = {
  report: 'Report date',
  completion: 'Audit completed',
  repository: 'Repository date',
  index: 'Index date',
  publication: 'Publication date',
};
export const eventNames = {
  added: 'Report added',
  updated: 'Record updated',
  changed: 'PDF changed',
  removed: 'Link removed',
  restored: 'Link restored',
  failure: 'Check failed',
  recovered: 'Source recovered',
};
export const fmt = (value) => {
  if (!value) return 'Unknown';
  const month = value.length === 7;
  const day = new Date((month ? value + '-01' : value.slice(0, 10)) + 'T00:00:00Z');
  return day.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: month ? undefined : 'numeric',
    timeZone: 'UTC',
  });
};
export const dayEnd = (date) =>
  date.length === 7
    ? new Date(Date.UTC(+date.slice(0, 4), +date.slice(5), 0)).toISOString().slice(0, 10)
    : date;
export const normalize = (str) =>
  String(str || '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function indexText(report) {
  return normalize(
    [
      report.title,
      report.protocol,
      report.firm,
      report.version,
      report.kind,
      ...report.networks,
      ...report.scope,
      ...report.refs.flatMap((r) => [r.label, r.sha]),
      report.date,
      fmt(report.date),
      report.published,
      report.start,
      report.end,
      ...report.editions.map((e) => e.date),
    ].join(' ')
  );
}

export function health(row) {
  const links = [...row.links, ...(row.editions || []).filter((link) => link.status !== 'archived')];
  if (links.some((l) => l.status === 'changed')) return 'Changed';
  if (links.some((l) => l.status === 'removed')) return 'Removed';
  if (links.some((l) => l.stale || l.status === 'unknown')) return 'Stale';
  return 'Checked';
}

export function filterReports(rows, filters, index = null) {
  const { q = '', network, firm, protocol, kind, from, to, code, attention, ref, source } = filters;
  const words = normalize(q).split(' ').filter(Boolean);
  return rows.filter((row) => {
    if (
      (firm && firm !== row.firm) ||
      (network && !row.networks.includes(network)) ||
      (protocol && row.protocol !== protocol) ||
      (kind && row.kind !== kind) ||
      (code && !row.refs.length) ||
      (attention && health(row) === 'Checked')
    )
      return false;
    if ((from && dayEnd(row.date) < from) || (to && row.date > to)) return false;
    if (source && ![...row.links, ...row.editions].some((link) => link.source === source)) return false;
    if (ref && !row.refs.some((item) => item.sha.startsWith(ref))) return false;
    if (!words.length) return true;
    const text = index?.get(row.id) ?? indexText(row);
    return words.every((word) => text.includes(word));
  });
}

export function sortReports(rows, by = 'date', dir = 'desc', pinned = []) {
  const get = (row) => (by === 'network' ? row.networks[0] || '' : row[by]);
  const sign = dir === 'asc' ? 1 : -1;
  return rows
    .slice()
    .sort(
      (a, b) =>
        Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)) ||
        sign * alphabetical(get(a), get(b)) ||
        b.date.localeCompare(a.date) ||
        alphabetical(a.protocol, b.protocol) ||
        alphabetical(a.id, b.id)
    );
}

export function byProtocol(records) {
  const groups = new Map();
  for (const row of sortReports(records)) {
    if (!groups.has(row.protocol)) groups.set(row.protocol, []);
    groups.get(row.protocol).push(row);
  }
  return [...groups].map(([name, rows]) => ({
    name,
    rows,
    latest: rows[0],
    firms: unique(rows.map((r) => r.firm)),
    networks: unique(rows.flatMap((r) => r.networks)),
  }));
}

export function scopeDiff(a, b) {
  const has = (items, term) => items.some((item) => item.toLowerCase() === term.toLowerCase());
  return {
    shared: a.scope.filter((s) => has(b.scope, s)),
    left: a.scope.filter((s) => !has(b.scope, s)),
    right: b.scope.filter((s) => !has(a.scope, s)),
  };
}

export function indexCitation(row, line = row.indexLine) {
  if (!line) return '';
  const link = row.links[0];
  const repo = approvedRepos.get(link.source);
  if (
    !['lido', 'mix'].includes(link.source) ||
    !Number.isInteger(line) ||
    line < 1 ||
    line > 100000 ||
    !/^[a-f0-9]{40}$/.test(link.revision)
  )
    throw Error('Invalid evidence locator');
  return 'https://github.com/' + repo + '/blob/' + link.revision + '/README.md?plain=1#L' + line;
}

export function csv(rows) {
  const cell = (raw) => {
    let val = String(raw ?? '');
    if (/^\s*[=+\-@\t\r]/.test(val)) val = "'" + val;
    return '"' + val.replaceAll('"', '""') + '"';
  };
  const header = [
    'id',
    'protocol',
    'scope_title',
    'firm',
    'ecosystems',
    'record_date',
    'date_meaning',
    'publication',
    'audit_start',
    'audit_end',
    'version',
    'kind',
    'scope_examples',
    'code_references',
    'report_url',
    'also_listed_at',
    'prior_editions',
    'source',
    'pdf_blob',
    'pdf_verified',
    'last_tree_check',
    'link_status',
    'evidence',
    'notes',
    'article',
    'file_evidence',
    'date_evidence',
    'index_entry',
    'reference_citations',
  ];
  const body = rows.map((r) => [
    r.id,
    r.protocol,
    r.title,
    r.firm,
    r.networks.join(' | '),
    r.date,
    dateNames[r.dateKind],
    r.published,
    r.start,
    r.end,
    r.version,
    r.kind,
    r.scope.join(' | '),
    r.refs.map((x) => x.label + ' ' + x.sha).join(' | '),
    r.links[0].url,
    r.links
      .slice(1)
      .map((l) => l.url)
      .join(' | '),
    r.editions.map((l) => l.date + ' ' + l.url).join(' | '),
    r.links[0].source,
    r.links[0].blob,
    r.links[0].verified,
    r.links[0].checked,
    health(r),
    r.evidence,
    r.note,
    r.article,
    r.confidence.artifact,
    r.confidence.date,
    indexCitation(r),
    r.refs
      .map(
        (ref) =>
          ref.label +
          ' ' +
          (ref.page ? 'PDF p. ' + ref.page : ref.line ? indexCitation(r, ref.line) : r.article)
      )
      .join(' | '),
  ]);
  return [header, ...body].map((line) => line.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function prefs(value, records) {
  const ids = new Set(records.map((r) => r.id));
  const protocols = new Set(records.map((r) => r.protocol));
  const allowed = (key, set) =>
    Array.isArray(value?.[key]) ? [...new Set(value[key].filter((x) => set.has(x)))] : [];
  const saved = allowed('saved', ids);
  return {
    saved,
    pinned: allowed('pinned', new Set(saved)),
    watch: allowed('watch', protocols),
    theme: value?.theme === 'dark' ? 'dark' : 'light',
    seen: typeof value?.seen === 'string' ? value.seen : '',
  };
}

// Independent of the data snapshot. Keep this small list in sync with registry/sources.py.
const approvedRepos = new Map(
  Object.entries({
    tob: 'trailofbits/publications',
    zellic: 'Zellic/publications',
    mix: 'mixbytes/audits_public',
    lido: 'lidofinance/audits',
    uniswap: 'Uniswap/v4-core',
    periphery: 'Uniswap/v4-periphery',
    v3: 'Uniswap/v3-core',
    aave: 'aave-dao/aave-v3-origin',
    v4: 'aave/aave-v4',
    morpho: 'morpho-org/morpho-blue',
    vaults: 'morpho-org/vault-v2',
  })
);
const publications = new Set([
  'https://www.openzeppelin.com/news/uniswap-v4-core-audit',
  'https://www.openzeppelin.com/news/uniswap-v4-periphery-and-universal-router-audit',
]);

// Only construct outbound destinations with the same repository, commit and path as the manifest.
export function verifyLinks(data) {
  if (data.schema !== 1 || !data.reports?.length || !data.sources?.length) throw Error('Registry format');
  const sources = new Map(data.sources.map((s) => [s.id, s]));
  if (sources.size !== data.sources.length) throw Error('Duplicate source');
  for (const source of data.sources) {
    if (approvedRepos.get(source.id) !== source.repo) throw Error('Unknown repository');
    if (
      !/^[\w.-]+\/[\w.-]+$/.test(source.repo) ||
      source.repo.split('/').some((x) => x === '.' || x === '..') ||
      ![
        source.url === 'https://github.com/' + source.repo,
        source.url.startsWith('https://github.com/' + source.repo + '/tree/') &&
          /^https:\/\/github\.com\/[\w./-]+$/.test(source.url) &&
          new URL(source.url).href === source.url,
      ].some(Boolean)
    ) {
      throw Error('Invalid source');
    }
  }
  for (const row of data.reports) {
    if (!row.links?.length) throw Error('No report');
    for (const link of [...row.links, ...row.editions]) {
      const source = sources.get(link.source);
      const url = new URL(link.url);
      if (
        !source ||
        !/^[a-f0-9]{40}$/.test(link.revision) ||
        url.origin !== 'https://github.com' ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.href !== link.url ||
        !/\.pdf$/i.test(link.path) ||
        /[%\\?#\x00-\x1f]/.test(link.path) ||
        link.path.split('/').some((s) => !s || s === '.' || s === '..') ||
        decodeURIComponent(url.pathname) !== '/' + source.repo + '/blob/' + link.revision + '/' + link.path
      ) {
        throw Error('Invalid report URL');
      }
    }
    if (row.indexLine != null) indexCitation(row);
    for (const ref of row.refs) if (ref.line != null) indexCitation(row, ref.line);
    if (row.article && !publications.has(row.article)) {
      throw Error('Invalid article');
    }
  }
  return data;
}
// A short prefix is a discovery aid. It does not establish that two codebases are identical.
export function sharedReferences(reports) {
  const groups = new Map();
  const ordered = reports
    .flatMap((r) => r.refs.map((ref) => ({ id: r.id, sha: ref.sha })))
    .sort((a, b) => a.sha.length - b.sha.length);
  for (const { sha, id } of ordered) {
    const prefix = [...groups.keys()].find((p) => sha.startsWith(p)) || sha;
    if (!groups.has(prefix)) groups.set(prefix, new Set());
    groups.get(prefix).add(id);
  }
  return [...groups]
    .filter(([, ids]) => ids.size > 1)
    .map(([sha, ids]) => ({ sha, count: ids.size }))
    .sort((a, b) => b.count - a.count || alphabetical(a.sha, b.sha));
}
