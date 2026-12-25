# Data model

Schema version 1 has three checked-in JSON inputs. Field names and value limits are enforced by [catalog.py](../registry/catalog.py), [tracker.py](../registry/tracker.py) and [review.py](../registry/review.py). The build rejects duplicate JSON keys, unknown record fields, inconsistent history and unsafe paths. The input files contain no personal preferences.

## reports.json

Each array entry represents one engagement. The first report in [the manifest](../data/reports.json) is a complete example.

| Field | Meaning |
| --- | --- |
| `id` | Unique permanent lowercase slug. Create once. Keep it through title, date, scope and edition corrections. |
| `protocol`, `firm`, `title` | Canonical project name, provider name and short review title. Reusing a tracked ID for a different provider or protocol is rejected. |
| `kind` | Audit, Diff review, Re-audit or Summary. |
| `networks` | List of documented chains or software ecosystems. Empty means unknown. |
| `version` | Optional documented release or module version. |
| `scope` | Nonempty set of selected scope labels, components, paths or files. An absent item can still be in scope. |
| `date`, `dateKind` | ISO day or month and its meaning. Allowed bases are report, completion, publication, index and repository. This date controls sorting and date filters. |
| `published` | Optional documented publication day or month. |
| `start`, `end` | Optional pair of inclusive review dates, both exact days. |
| `refs` | List of labeled code references. Empty when no usable commit was confirmed. |
| `links` | One primary report and optional byte-identical aliases. The order specifies the preferred citation. |
| `editions` | Optional earlier versions, each with an additional `date`. Preserve previous bytes here when accepting a replacement. |
| `indexLine` | Optional one-based line in the primary source's pinned README. Only enabled for Lido and MixBytes. |
| `article` | Optional allowlist key for a supplementary publication, with a verified publication date. |
| `evidence`, `note` | Evidence description and optional limitations or version context in the curator's own words. |

Each code reference has a `label`, a 7–40 character lowercase hexadecimal `sha` and exactly one evidence pointer. Use `page` for a one-based PDF page in the primary document, `line` for a one-based line in the pinned source README, or `publication: true` for the allowlisted article. A PDF page is counted from the first page in the file, even when printed numbering differs. Keep a recorded diff base distinct from its target.

Each locator contains a `source` key, repository-relative `path`, 40-character Git `revision` for the document repository, 40-character Git `blob` ID for the PDF, and UTC `verified` day for the file identity check. These are separate from the audited code references. URLs are derived from the fixed repository, revision and encoded path. A current report and its earlier edition may have the same path on different revisions.

The same PDF cannot belong to two records. Aliases must have exactly the same file ID. Compare the title, provider, dates, version log, scope and code references before grouping differing files. A shared code hash is insufficient to merge two reports. For example, two providers reviewed Lido Dual Governance at the same code prefix, while Lido and MixBytes distribute identical RMC Easy Track bytes under different filenames.

## history.json

The refresh command owns [this snapshot](../data/history.json). UTC times use `YYYY-MM-DDTHH:MM:SSZ`.

- `schema` is the integer 1.
- `sources` maps source keys to the last `attempt`, last complete `success`, Git `revision`, optional `error` and `inventory`. The inventory maps the first 32 hex characters of the SHA-256 digest of the JSON-encoded relative path to the blob ID. A collision aborts the update. The browser never receives the full inventory.
- `records` maps stable IDs to protocol, firm, metadata digest, evidence digests, addition time and last modification time. Digests use SHA-256 over sorted-key JSON serialized by `catalog.digest`. Approved link digests retain the exact previous evidence identity when a file gets replaced.
- `pending` contains source, path, blob, first observed time for the current candidate and observed revision for new or changed unselected files. Baseline paths are not automatically queued. A candidate disappearing from a successful inventory leaves the queue.
- `events` is chronological. A reviewed addition or update records the metadata digests before and after the change. A path change, removal or restoration records the old and new blob IDs, affected record, path, source and observed revision. Failure and recovery record source transitions. A repeated identical failure updates the attempt without duplicating the event.

Initial records have an addition time and no synthetic activity. Git history retains earlier manifests. Never delete a tracked ID to reflect a missing file. A source can recover while a file is still missing.

## holds.json

[Review decisions](../data/holds.json) use a locator plus a controlled `reason` and short `note`. The reason list lives in `registry/review.py`. Holds apply to one source, path and blob. A changed file can return to review. A live hold on the same bytes blocks promotion until the decision is resolved. Only aggregate counts and reason labels appear in the app.

## Browser view

`dist/registry.json` contains approved reports with derived links, confidence labels, source metadata, newest-first events and aggregated holds. Each link exposes the observed file ID, last successful check and the status current, changed, removed, archived or unknown. An in-place superseded file is archived. A separate stale flag preserves the distinction between the last complete result and a failed attempt.

Month-only records keep month precision. An inclusive date filter matches any overlap with the month. The search index includes names, periods, scope, ecosystem, code and edition dates. Scope comparison uses case-insensitive exact labels. Code grouping uses prefixes as leads and counts each report once per group.

The key `audit-atlas.preferences.v1` in local storage contains arrays of saved IDs, pinned saved IDs and watched protocol names, the theme and a read watermark. The browser drops unknown IDs and pins without bookmarks. No preference data enters the build, source checkout or report export.
