# Source policy and release evidence

## Inclusion

A record needs a public report from the named auditor or protocol, a documented project and provider, a date with a stated basis, a concrete review scope and a stable report locator. Date precision can be a month. An official repository label can supply a date if its use is explicit. A file without a defensible date stays in review.

The catalog distinguishes audits, re-audits, diff reviews and published audit summaries. A summary may omit details available in a full assessment. It excludes bounties, incident reports, general announcements, deployment-only verification, marketing pages, draft or ambiguous editions and files identified only as automated output. Selection is editorial. Repository inventories include many files outside the selection.

The app contains no exploit instructions, vulnerability rankings, severity counts, token prices or assertions about the safety of current code. An ecosystem is context for the reviewed code. EVM does not establish a deployment on Ethereum, and Web and Off-chain describe software environments.

## Primary sources

These are the repositories admitted by [the source policy in code](../registry/sources.py). Counts include engagements cited by a source, even when the same PDF is also listed elsewhere. They overlap. The December 25, 2026 release has 175 distinct records.

| Key | Official report index | Maintainer | Linked records |
| --- | --- | --- | ---: |
| tob | [Trail of Bits reviews](https://github.com/trailofbits/publications/tree/master/reviews) | Auditor | 29 |
| zellic | [Zellic publications](https://github.com/Zellic/publications) | Auditor | 49 |
| mix | [MixBytes public reports](https://github.com/mixbytes/audits_public) | Auditor | 32 |
| lido | [Lido audits](https://github.com/lidofinance/audits) | Protocol | 23 |
| uniswap | [Uniswap v4 Core](https://github.com/Uniswap/v4-core/tree/main/docs/security/audits) | Protocol | 2 |
| periphery | [Uniswap v4 Periphery](https://github.com/Uniswap/v4-periphery/tree/main/audits) | Protocol | 5 |
| v3 | [Uniswap v3 Core](https://github.com/Uniswap/v3-core/tree/main/audits) | Protocol | 1 |
| aave | [Aave v3 Origin](https://github.com/aave-dao/aave-v3-origin/tree/main/audits) | Protocol | 18 |
| v4 | [Aave v4](https://github.com/aave/aave-v4/tree/main/audits) | Protocol | 10 |
| morpho | [Morpho Blue](https://github.com/morpho-org/morpho-blue/tree/main/audits) | Protocol | 7 |
| vaults | [Morpho Vaults v2](https://github.com/morpho-org/vault-v2/tree/main/audits) | Protocol | 13 |

[The Lido transparency page](https://docs.lido.fi/security/audits/) and the Lido repository reflect the same publisher. Direct line citations use the README pinned with the report. The [MixBytes index](https://github.com/mixbytes/audits_public/blob/master/README.md) also supplies dated entries. Two supplementary OpenZeppelin publications document the [Uniswap v4 Core review](https://www.openzeppelin.com/news/uniswap-v4-core-audit) and [Periphery and Universal Router review](https://www.openzeppelin.com/news/uniswap-v4-periphery-and-universal-router-audit). Article dates, report dates and assessment periods are separate fields. These articles are manually checked secondary citations outside the eleven repository health checks.

## How the seed was checked

- Read official Git trees and compare the returned revisions with their public branch heads. For the selected files, check the PDF header, byte length and Git file ID. Read bibliographic evidence from covers, version tables, scope sections, official indexes and the two articles. Discard the PDF bytes.
- The release contains 189 current locations for 175 distinct documents, plus two earlier editions. Identical Git blobs share a byte check. The 14 additional locations are aliases. The registry includes 142 audits, 19 diff reviews, 11 summaries and 3 re-audits.
- Of 289 code references, 261 cite a PDF page, 24 cite an index line and four cite an auditor publication. A reference may describe a baseline, patch or follow-up. Short hashes stay short. The interface never infers an on-chain deployment from a commit.
- Reviewed dates span September 25, 2019 through December 21, 2026. The display date comes from the report in 163 records, completion in 11 and a repository filename in one. Explicit publication dates are sparse. A Git upload or check date cannot fill that gap.
- On December 25, 2026, both full refreshes succeeded for all 11 sources. The second run observed the same 1,411 eligible repository paths and file IDs. The extractor scanned paths only within the configured rules. This inventory is not a count of audits. The 11 index pages and one pinned report page per repository returned HTTP 200 in a separate sample. Both pinned index documents used for line references also returned 200. A successful tree read does not prove every download will work.
- Seven reviewed files were held out of the first release. [Review decisions](../data/holds.json) preserve the precise source, bytes and reason. One filename refers to Aave v3.6 while the cover describes a v3.7 review. A filename match cannot settle an engagement's identity.

The source-health page reports the last complete observation for each repository. A stale or changed file remains visible beside its pinned evidence. A verified PDF means the document matched the repository's file ID at intake. Matching copies means the same file was listed at multiple official paths. Neither label guarantees factual completeness or a secure deployment.

## Access and reuse

Link to originals and store factual metadata only. Do not mirror PDFs, copy substantive report text, upload extracted pages or include raw review notes. Do not use private sources, session cookies, automated access to protected pages or workarounds for access challenges. A new source needs a review of public access, ownership, applicable terms, format stability and limits before it can be added.

See [GitHub Terms of Service](https://docs.github.com/en/site-policy/github-terms/github-terms-of-service), [GitHub licensing guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository) and [OpenZeppelin's terms](https://www.openzeppelin.com/tos). The Trail of Bits repository has a [CC BY-SA 4.0 license file](https://github.com/trailofbits/publications/blob/master/LICENSE). The checked Zellic, MixBytes and Lido roots had no explicit root license file. Protocol source-code licenses do not establish uniform report reuse rights. Apply the links-only policy even where a repository license exists.

Refresh uses the documented [Git Trees REST endpoint](https://docs.github.com/en/rest/git/trees), with [rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) and [GitHub's REST guidance](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api). There is no assumption of a common audit feed. The app makes no GitHub API requests from visitors' browsers.
