import { dateNames, fmt, health, scopeDiff, indexCitation } from './model.js';
import {
  html,
  icon,
  button,
  mini,
  logo,
  networks,
  toggleWatch,
  saveButton,
  dateText,
  statusPill,
  tags,
  field,
  options,
  copyButton,
  external,
} from './ui.js';
import { eventList } from './explorer.js';

const top = (name, lead = '') =>
  html`<div class="modal-head"><div>${lead}<h2 id="dialog-title" tabindex="-1">${name}</h2></div>${mini('close', 'Close dialog', 'x')}</div>`;
function references(r) {
  return r.refs.length
    ? html`<ul class="refs">${r.refs.map(
        (ref) =>
          html`<li><span>${ref.label}<small>${
            ref.page
              ? 'PDF p. ' + ref.page
              : ref.line
                ? external(indexCitation(r, ref.line), 'Index line ' + ref.line, 'sub-link', null)
                : external(r.article, 'Publication', 'sub-link', null)
          }</small></span>${copyButton(ref)}</li>`
      )}</ul>`
    : html`<p class="muted">No code reference verified.</p>`;
}
function mainLink(r) {
  return r.links.find((v) => v.status === 'current' && !v.stale) || r.links[0];
}
function reportLink(r) {
  const link = mainLink(r);
  return external(
    link.url,
    link.status === 'current' ? 'Open report' : 'Open pinned PDF',
    'btn primary',
    'file-text'
  );
}
function timeline(c, r) {
  const all = c.allGroups.find((g) => g.name === r.protocol).rows;
  if (all.length === 1) return '';
  const similar = all
    .filter((x) => x !== r)
    .map((x) => {
      const shared = scopeDiff(x, r).shared.length;
      const sameRef = r.refs.some((a) =>
        x.refs.some((b) => a.sha.startsWith(b.sha) || b.sha.startsWith(a.sha))
      );
      return { row: x, score: shared * 3 + (sameRef ? 2 : 0) + (x.firm === r.firm ? 1 : 0) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((x) => x.row);
  return html`<section><div class="between"><h3>Related reports</h3><a class="plain" href="#protocol?name=${encodeURIComponent(r.protocol)}">Timeline (${all.length})</a></div>
    <div class="related">${similar.map(
      (x) => html`<div class="related-row">
      <button class="project-name" data-act="detail" data-id="${x.id}"><strong>${x.title}</strong>
      <span class="subtitle">${x.firm} · ${fmt(x.date)}</span></button>
      ${mini('pair', 'Compare with ' + x.firm + ' ' + x.title, 'git-compare', x.id)}
    </div>`
    )}</div></section>`;
}
function citation(c, link, old = false) {
  const src = c.sources.get(link.source);
  const label = old ? fmt(link.date) + ' · ' + src.name : src.name;
  return html`<div class="citation">
    ${external(link.url, label, 'plain', 'file-text')}<span>${external(src.url, 'Source index', 'sub-link', null)}</span>
    <small>PDF verified ${fmt(link.verified)} · Blob <code title="${link.blob}">${link.blob.slice(0, 10)}</code></small>
    <small>Last tree check ${fmt(link.checked)} · ${link.stale ? 'Prior snapshot, ' : ''}${link.status}</small>
    ${link.status === 'changed' ? html`<small>Observed replacement <code>${link.observed.slice(0, 10)}</code> awaits review.</small>` : ''}</div>`;
}
export function detail(c, r) {
  const { prefs } = c;
  const events = c.data.events.filter((e) => e.record === r.id);
  return html`${top(r.title, html`<div class="kicker">${logo(r.protocol, true)}<a href="#protocol?name=${encodeURIComponent(r.protocol)}">${r.protocol}</a></div>`)}
   <div class="modal-body detail">
    <div class="detail-actions">${reportLink(r)}${saveButton(r, prefs)}
      ${toggleWatch(r.protocol, prefs)}${mini('compare-with', 'Compare with another report', 'git-compare', r.id)}</div>
    ${health(r) !== 'Checked' ? html`<p class="notice">A source changed or failed a check. These details describe the pinned PDF. Review its source history before relying on it.</p>` : ''}
    <dl class="facts">
      ${field('Audit firm', r.firm)}${field(dateNames[r.dateKind], fmt(r.date))}
      ${field('Ecosystem', networks(r.networks))}${field('Review type', r.kind)}
      ${r.version ? field('Version', r.version) : ''}
      ${field('Publication', r.published ? fmt(r.published) : 'Not verified')}
      ${field('Audit period', r.start ? fmt(r.start) + ' – ' + fmt(r.end) : 'Not verified')}
    </dl>
    <section><h3>Documented scope</h3>${tags(r.scope)}${r.note ? html`<p class="note">${r.note}</p>` : ''}
      <p class="muted">Selected scope items only. Check the report for exclusions.</p></section>
    <section><h3>Code references</h3>${references(r)}</section>
    ${timeline(c, r)}
    <section><div class="between"><h3>Sources and evidence</h3>${statusPill(r)}</div>
      <p class="note">${r.confidence.artifact} · ${r.confidence.date}</p>
      <p class="muted">${r.evidence}</p>
      ${r.links.map((l) => citation(c, l))}
      ${r.indexLine ? external(indexCitation(r), 'Report index · Line ' + r.indexLine, 'plain', 'book-open') : ''}
      ${r.article ? external(r.article, 'OpenZeppelin publication', 'plain', 'book-open') : ''}
      <p class="muted">Checked means the reviewed PDF matched the repository’s file ID at the last successful check. It says nothing about current deployments.</p>
    </section>
    ${r.editions.length ? html`<section><h3>Earlier editions</h3>${r.editions.map((l) => citation(c, l, true))}</section>` : ''}
    <section><h3>Registry history</h3>${events.length ? eventList(c, events) : ''}<p class="muted">First indexed ${fmt(r.added)}. Last metadata edit ${fmt(r.modified)}.</p></section>
    <div class="detail-foot">${button('permalink', 'Copy record link', 'link-2', 'btn', r.id)}${button('close', 'Done', null, 'btn')}</div>
  </div>`;
}

export function compare(c) {
  const [a, b] = c.selection.map((id) => c.byId.get(id));
  const diff = scopeDiff(a, b);
  const column = (r, unique) => html`<div class="compare-side">
    <div class="kicker">${logo(r.protocol, true)}${r.protocol}</div>
    <h3>${r.title}</h3><span>${r.firm} · ${fmt(r.date)}</span>
    <div class="detail-actions">${reportLink(r)}${saveButton(r, c.prefs)}</div>
    <dl class="facts">
      ${field('Review type', r.kind)}${field('Version', r.version || 'Not verified')}
      ${field('Ecosystem', networks(r.networks))}${field('Date basis', dateNames[r.dateKind])}
      ${field('Audit period', r.start ? fmt(r.start) + ' – ' + fmt(r.end) : 'Not verified')}
      ${field('Published', r.published ? fmt(r.published) : 'Not verified')}
    </dl>
    <div><h4>Only listed here</h4>${unique.length ? tags(unique) : html`<p class="muted">No unique labels</p>`}
    </div><div><h4>Code references</h4>${references(r)}</div>
    <div>${r.note ? html`<p class="note">${r.note}</p>` : ''}</div>
    <div>${statusPill(r)}</div>
  </div>`;
  const continuity =
    a.protocol !== b.protocol
      ? []
      : a.refs.filter((x) => b.refs.some((y) => x.sha.startsWith(y.sha) || y.sha.startsWith(x.sha)));
  return html`${top('Compare scope')}<div class="modal-body">
    <div class="overlap"><h3>Listed in both</h3>${diff.shared.length ? tags(diff.shared) : html`<p>No shared scope labels.</p>`}
      ${continuity.length ? html`<p>Matching code reference prefixes · ${continuity.map((x) => html`<code>${x.sha.slice(0, 7)} </code>`)}</p>` : ''}
      <p class="muted">Matches use curated labels and commit prefixes. A missing label doesn’t prove an item was excluded. Confirm exact revisions and coverage in each report.</p>
    </div>
    <div class="compare-grid">${column(a, diff.left)}${column(b, diff.right)}</div>
    <div class="detail-foot">${button('swap', 'Swap sides', 'columns-2')}${button('compare-done', 'Done', null, 'btn primary')}</div>
  </div>`;
}

export function filterDialog(c) {
  const f = c.filters;
  const input = (name, label) =>
    html`<label>${label}<select name="${name}">${options(c.facets[name], f[name])}</select></label>`;
  return html`${top('Filter reports')}<form data-form="filters" class="modal-body">
    <div class="filter-grid">
      ${c.page !== 'protocol' ? input('protocol', 'Protocol') : ''}${input('firm', 'Audit firm')}
      ${input('network', 'Ecosystem')}${input('kind', 'Review type')}
      <label>From<input type="date" name="from" value="${f.from}" min="2009-01-01" max="2100-12-31"></label>
      <label>Through<input type="date" name="to" value="${f.to}" min="2009-01-01" max="2100-12-31"></label>
    </div>
    <div class="filter-grid single">
      <label>Source repository<select name="source">${options(
        c.data.sources.map((s) => [s.id, s.name]),
        f.source
      )}</select></label>
    </div>
    <p class="muted">Dates are inclusive. A month-only record matches any overlapping range.</p>
    <label class="checkline"><input type="checkbox" name="code" ${f.code ? 'checked' : ''}> Has a code reference</label>
    <label class="checkline"><input type="checkbox" name="attention" ${f.attention ? 'checked' : ''}> Changed, missing or stale links</label>
    <p class="validation" role="alert"></p>
    <div class="detail-foot">${button('clear-filters', 'Reset filters', null, 'plain')}<button class="btn primary">Apply filters</button></div>
  </form>`;
}

export function manage(c) {
  return html`${top('Watch protocols')}<div class="modal-body">
    <p class="muted">Follow registry updates in this browser. No notifications are sent.</p>
    <label class="picker-search">${icon('search')}<input type="search" id="picker" aria-label="Find protocols" placeholder="Find a protocol"></label>
    <div class="picker-list">${[...c.facets.protocol].map((name) => html`<div data-option="${name}"><span>${logo(name, true)}${name}</span>${toggleWatch(name, c.prefs)}</div>`)}</div>
    <div class="no-protocol" hidden>No matching protocols</div>
    <div class="detail-foot">${button('close', 'Done', null, 'btn primary')}</div>
  </div>`;
}

export function exportDialog(c) {
  return html`${top('Export reports')}<div class="modal-body">
    <p>Download all ${c.rows.length} matching ${c.rows.length === 1 ? 'report' : 'reports'}, across every page. Includes citations and date labels.</p>
    <div class="export-options">${button('download', 'CSV for spreadsheets', 'file-spreadsheet', 'btn', 'csv')}${button('download', 'JSON with full metadata', 'file-json', 'btn', 'json')}</div>
    <p class="muted">Your watchlist, pins and preferences stay on this device.</p></div>`;
}
export function help(c) {
  return html`${top('About Audit Atlas')}<div class="modal-body help">
    <p>Audit Atlas is the new SecurityAuditSearch. It tracks selected public crypto audits from ${c.data.sources.length} official repositories. An audit covers a specific scope and revision. It cannot establish that a project is safe.</p>
    <h3>Find an audit</h3>
    <p>Use <kbd>/</kbd> to search. Try <button class="plain" data-act="example">Uniswap margin</button>, an auditor, a year or a code reference. All your search terms must match. Select a row for evidence, history and related reports.</p>
    <h3>Read the dates</h3>
    <p>Dates come from the report when available. Completion or repository dates are labeled separately. Publication and review periods appear only where verified. “Checked” refers to the source inventory.</p>
    <h3>Check the evidence</h3>
    <p>“Verified PDF” means the file matched its repository ID at intake. “Matching copies” means multiple official paths had identical bytes. These labels describe the document, not the security of the protocol.</p>
    <h3>Track changes</h3><p>Save an individual report or watch a protocol. Preferences stay in this browser profile. Clearing site data removes them. Updates appear after a manual refresh and publication.</p>
    <h3>Understand coverage</h3><p>One engagement can have multiple links and editions. Separate firms and distinct re-audits stay separate. We exclude bounties, announcements, deployment-only checks and incident write-ups. There are no risk scores.</p>
    <a class="plain" href="#sources">View source health</a>
  </div>`;
}
