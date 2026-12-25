# Audit Atlas · SecurityAuditSearch

Find the code an audit covered, compare it with a later review, and keep track of the reports you care about.

The December 25, 2026 release indexes **175 public audit records for 43 protocols from 19 firms**. Each report links to a specific PDF in an official repository. The collection is selective. An audit covers particular code and dates and offers no guarantee about a live deployment.

![Audit Atlas explorer with report scope, auditor, ecosystem, code reference and date](docs/explorer.png)

## Run locally

Python 3.9 or newer is enough to build and serve the checked-in snapshot. The build runs offline. No accounts, keys, database or Python packages are required.

```sh
git clone https://github.com/zouvier/SecurityAuditSearch.git
cd SecurityAuditSearch
python3 -m registry build
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open [the explorer](http://127.0.0.1:4173/). With Node 22 or newer, `npm start` runs the same two commands. Use HTTP because ES modules and the browser's data fetch need an origin.

## Try a real investigation

1. Search for `Uniswap margin` or `e9b50f5`. Open a report to see the reference labels, source pages and review dates.
2. Choose **Compare** and select both the original review and the later changes. Check which files are listed in both. A shared prefix is a lead. Confirm its repository, full hash and role in the report.
3. Open the Uniswap timeline to find other engagements by year and code reference. **Watch** the protocol to see additions and link changes after future refreshes.
4. Bookmark a report, then pin it in **Saved**. Export filtered records from any page as CSV or JSON. The export includes all matching reports and their citations.
5. Open **Sources** to check the last successful inventory read for each repository. Select a count to inspect that source's reports.

Use `/` to search. All terms must match somewhere in a record. Filters cover firm, ecosystem, source, review type, protocol, inclusive dates, code reference availability and links needing attention. A saved record URL can reopen the details panel directly.

| What the release tracks | Coverage |
| --- | ---: |
| Official repositories | 11 |
| Current PDF locations | 189 |
| Distinct engagements after matching copies | 175 |
| Additional earlier editions | 2 |
| Records with code references | 171 |
| Records with explicit review periods | 36 |
| Independently documented publication dates | 2 |

The [source policy](docs/sources.md) lists the official repositories, evidence rules and attribution. The [data model](docs/schema.md) explains date precision, identifiers, missing fields and the event log.

## Refresh and verify

```sh
python3 -m registry check
python3 -m registry refresh
python3 -m registry queue
python3 -m registry build
```

Refresh is **manual**. It checks public Git inventories and preserves the previous good observation on failure. It never adds reports from filenames alone. A new or changed file needs human review. The [maintenance guide](docs/refresh.md) covers dry runs, single-file verification, accepting or holding candidates, rollback and the separate release step.

Run offline tests with Python 3.9+ and Node 22+. Only browser tests need the locked npm development packages and browser binaries.

```sh
npm test
npm ci --ignore-scripts
npx playwright install chromium webkit
npm run test:browser
BROWSER=webkit npm run test:browser
```

Set `BROWSER=chrome` to use an installed Google Chrome. The browser suite starts a loopback server on a temporary port. It checks desktop and phone interactions, preference isolation, downloads, dates, source errors, accessibility with axe-core and layouts from 320 to 1600 pixels. Simulated error responses exist only in tests.

## Privacy and hosting

The site is a static build of `web/` and a validated `registry.json`. It uses no analytics, external runtime assets or remote preference store. Bookmarks, pins, watched protocols, read state and theme stay in the current browser profile. A shared browser profile shares those preferences. Clearing site data deletes them. If storage is blocked, changes last for the current tab session. A report link opens the publisher's site in a new tab without a referrer.

ChatGPT Sites access is managed separately. The public repository contains the source and factual metadata. It excludes the private Site configuration, account identifiers and credentials. A Git push alone does not publish the Site.

## Project history

The [original Streamlit implementation at df25da5](https://github.com/zouvier/SecurityAuditSearch/blob/df25da5bc2fd716df101e40e1a4f5e2309b59692/src/blockchain_audit_search.py) searched the DeFiYield PDF directory and persisted favorites in one server-side JSON file. This revision keeps the search and save workflow, changes the evidence sources and stores individual preferences locally. No shared favorites are imported.

The original README identifies the project code license as [MIT](https://choosealicense.com/licenses/mit/). Third-party reports and marks retain their own rights. See [asset credits and licenses](web/assets/licenses/credits.txt).
