import { fmt, health } from './model.js';
import { html, icon, button, external, sectionLabel } from './ui.js';
import { eventList } from './explorer.js';

export function sourcesView(c) {
  const { data } = c;
  const issues = data.reports.filter((r) => health(r) !== 'Checked');
  const failed = data.sources.filter((s) => s.error);
  const pending = data.sources.reduce((acc, s) => acc + s.pending, 0);
  const held = (data.held || []).reduce((sum, h) => sum + h.count, 0);
  const replacements = data.reports
    .flatMap((r) => [...r.links, ...r.editions])
    .filter((l) => l.status === 'changed').length;
  const stats = [
    ['Reports with code references', data.reports.filter((r) => r.refs.length).length],
    ['Reports with a review period', data.reports.filter((r) => r.start).length],
    ['Reports with publication dates', data.reports.filter((r) => r.published).length],
    ['Earlier editions', data.reports.reduce((n, r) => n + r.editions.length, 0)],
  ];
  function sourceRow(s) {
    const linked = data.reports.filter((r) =>
      [...r.links, ...r.editions].some((link) => link.source === s.id)
    );
    const count = linked.filter((r) =>
      [...r.links, ...r.editions].some(
        (link) => link.source === s.id && !['current', 'archived'].includes(link.status)
      )
    ).length;
    const warn = s.error || count;
    return html`<tr>
      <td>${external(s.url, s.name, 'plain', 'database')}<small>${s.repo}</small></td>
      <td>${s.kind}</td><td><a class="source-count" href="#explore?source=${s.id}" aria-label="${linked.length} reports from ${s.name}">${linked.length}<span class="mobile"> reports</span></a></td>
      <td><span class="flag ${warn ? 'warn' : 'good'}">${icon(warn ? 'triangle-alert' : 'circle-check', 16)}${s.error ? 'Stale' : count ? count + ' changed' : 'Checked'}</span>
        ${s.error ? html`<small>${s.error} · Attempt ${fmt(s.attempt)}</small>` : ''}</td>
      <td><span class="mobile">Last success · </span>${fmt(s.success)} ${s.success ? html`<small>${s.success.slice(11, 16)} UTC</small>` : ''}</td>
      <td><code title="${s.revision}">${s.revision?.slice(0, 9) || 'Unknown'}</code></td>
    </tr>`;
  }
  return html`<div class="frame smallhead source-head"><div class="heading"><div>
    <h1 id="view-title">Sources</h1><p>${data.sources.length - failed.length} of ${data.sources.length} repository checks succeeded · Manual refresh</p></div>
    ${button('help', 'How it works', 'circle-question-mark')}
    </div>
    ${c.old ? html`<p class="notice">This snapshot is over a week old. Check each source for newer reports.</p>` : ''}
    ${failed.length ? html`<p class="notice">Some checks failed. The last complete observations remain visible.</p>` : ''}
    <div class="table-shell"><table class="source-table"><caption class="sr-only">Health and last successful check for each official source</caption>
    <thead><tr><th>Repository</th><th>Source</th><th>Reports</th><th>Link status</th><th>Last success</th><th>Revision</th></tr></thead>
    <tbody>${data.sources.map(sourceRow)}</tbody></table></div>
    <p class="muted">A successful check verifies paths and file IDs in a complete Git tree. It does not re-read each PDF or test every download. A report listed by two repositories counts once in the explorer.</p>
    <div class="source-notes">
      <section><h2>Registry coverage</h2>
        <p>${data.reports.length} reviewed audit records. Unknown metadata is left blank.</p>
        <dl>${stats.map(([name, n]) => html`<div><dt>${name}</dt><dd>${n}</dd></div>`)}</dl>
      </section>
      <section><h2>How updates work</h2><p>The curator checks a fixed list of public repositories. New files enter a review queue. A replacement never silently changes a pinned report.</p>
        <p>${pending} unreviewed file ${pending === 1 ? 'candidate' : 'candidates'}. ${replacements} replacements awaiting review. Unreviewed files are excluded from search.</p>
        ${
          held
            ? html`<details class="review-notes"><summary>${held} files held out of search</summary>
          <dl>${data.held.map((item) => html`<div><dt>${item.label}</dt><dd>${item.count}</dd></div>`)}</dl></details>`
            : ''
        }
        <p class="muted">No automatic refresh is scheduled.</p></section>
    </div>
    ${issues.length ? html`<section class="issues"><h2>Reports needing attention</h2>${issues.map((r) => button('detail', r.protocol + ' · ' + r.title, 'triangle-alert', 'plain', r.id))}</section>` : ''}
    <section class="history"><h2>${sectionLabel('Registry changes', data.events.length)}</h2>
      ${data.events.length ? eventList(c, data.events) : html`<p>No changes since the first snapshot on ${fmt(data.reports[0].added)}. Future refreshes record additions, edits, link changes and source failures.</p>`}</section>
    </div>`;
}
