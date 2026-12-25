# Maintaining the registry

Refresh is a curator action. The published browser reads a validated snapshot. No background job is enabled.

## Check a snapshot

Work on a clean branch. Start with the existing `data/history.json` so the previous observations remain available.

```sh
python3 -m registry check
python3 -m registry refresh --dry-run
python3 -m registry refresh
python3 -m registry queue
git diff -- data
```

A dry run uses the same network policy as refresh and does not save its observations. Skip it when the result will immediately be saved to avoid a second network pass. To limit a run, use `python3 -m registry refresh --source lido --source mix`. The queue prints a JSON array suitable for a local review tool.

The first complete inventory establishes a baseline. Subsequent successful reads discover changed paths and newly added PDFs. They also detect removals and restorations for tracked evidence. A repeated refresh with unchanged data only advances check times after cooldown. An empty queue means there are no newly observed files awaiting review. It says nothing about older unselected files.

## Review a candidate

1. Find the candidate in its official index. A file marked `matches` has the same bytes as a tracked report. Check its context and consider an alias. A `replacement` points to an existing engagement.
2. Verify the current path in memory. The following command uses a real record from the seed.

   ```sh
   python3 -m registry verify --source mix --path '1inch/Aggregation Router V4/1Inch Aggregation Router V4 Security Audit Report.pdf'
   ```

   This accepts only a path in the source's last complete, successful inventory. It makes one fixed-host HTTPS request, checks the PDF header and compares the Git file ID. It outputs a locator, size and citation without writing the file. Use one file at a time. Stop on rate limits or access challenges.

3. Read the public report. Check the provider, client, cover date, review period, version history, target code references, scope and exclusions. Verify any publication date independently. Use the PDF's page number in file order or a supported index or article citation. Keep unknown fields empty. Read [the source policy](sources.md) before accepting a new document.
4. Edit [reports.json](../data/reports.json) or [holds.json](../data/holds.json) following the [schema](schema.md). Copy only `source`, `path`, `revision`, `blob` and `verified` from the verification output into a locator. The application constructs the URL. A held item also needs a reason and an evidence note. Do not check in a PDF or extracted text.
5. For identical copies, add a locator to the existing report. For a revised document, keep the ID, move the previous primary link to `editions` with its old date, retain earlier editions, and update the current links to the accepted bytes. Replace or remove aliases that still identify the previous edition. Keep a distinct re-audit as a new ID. A case with uncertain identity stays on hold.
6. Rerun refresh to reconcile the manifest. A valid recent observation can be used during cooldown. New locators must match the most recent complete revision and blob. Remove any resolved hold in the same change. Review the diff, queue and event log before building.

```sh
python3 -m registry refresh
python3 -m registry check
python3 -m registry queue
npm test
npm run test:browser
BROWSER=webkit npm run test:browser
git diff --check
```

The browser commands require the development packages and Playwright browsers described in the [README](../README.md). Recheck a representative report and each changed locator in the publisher's UI. The automatic tree check does not exercise every PDF viewer.

## Network and failure policy

- Only the hardcoded public GitHub repositories, branches and folders in `registry/sources.py` are eligible. Browser links are checked again in `web/model.js`. Update both allowlists and the provenance table together when admitting a source.
- Refresh reads one recursive Git tree at a time from `api.github.com`. It waits at least 1.5 seconds between requests and caps a process at 15 requests. It uses no access tokens, redirects or proxy environment settings. No user-supplied URL reaches the network.
- Socket timeout is 12 seconds. The read loop checks a 25-second elapsed budget between chunks. Limits are 4 MiB and 15,000 entries per tree and 11,000,000 bytes for a single explicit PDF verification from `raw.githubusercontent.com`.
- A successful source has a ten-minute cooldown. A failed observation has a one-hour cooldown. HTTP 403, 429 or a Retry-After header stops the batch. Exhausted rate-limit headers stop further requests. Respect any longer provider wait. Do not loop on failures.
- Empty, truncated, malformed, unexpectedly small or incomplete inventories cannot remove earlier results. An inventory shrinking by more than half requires manual investigation. Failures retain the last successful tree, add a failure event on transition and mark the source stale. A full later success records recovery. A snapshot over seven days old prompts a source check in the interface.
- Refresh exits 2 when there are failed source observations, even if recoverable state was saved. A validation or write error exits 1 and blocks a new build if the inputs disagree. A completed check or refresh may still report link changes requiring manual review. Read the output.
- Only one refresh, verification or build can hold the local maintenance lock. If a process is killed, check the PID in `.registry.lock` and confirm it is no longer running before removing the stale lock. A completed write replaces the history file atomically. Keep the history file under version control. Revert a bad release with a new reviewed commit containing the last good inputs.

## Release and a possible daily check

The deployable directory is `dist/`. Rebuild it from the verified commit with `python3 -m registry build`. Keep the private ChatGPT Sites checkout and hosting identity separate from this repository. Use the supported Sites source helper, save the matching build, deploy to the existing owner-private project and confirm its version, audience and live URL. A source push and a Site deployment are separate actions.

If the owner later authorizes a daily refresh, use one supported scheduled execution with a single writer, a clean copy of the last approved history and a bounded request budget. First verify noninteractive project access and source read/write permissions with a dry run. Log source failures and quarantine candidates. Require review of new metadata, replacements, removals and source policy changes. On validation or deployment failure keep the previous published version. After tests, package the exact reviewed output, verify the saved source revision, deploy privately, check the live version and retain rollback inputs. If the scheduled environment cannot use the publishing tools, leave publication manual. Keep local preferences out of every run.
