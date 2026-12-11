# Version 2, slice 5 (files, links, reports): implementation summary

Date: 2026-12-11. Branch: `v2`. Local only (not pushed). Design: `DESIGN_V2.md`, section 14, and `SLICE_5_DESIGN_NOTE.md`.

**Done. Both reviews are in and their findings are fixed.**

## Outcome

Twelve operations are added:

- **Attachment**: Create (attach a file of the input item to a record), Download, Get, Update (the texts, and a new file), Delete. Get Many was there since slice 3.
- **Transaction Link**, a new resource: Create, Delete, Get, Get Many, Update.
- **Report**: Get Summary and Get Chart, next to Export Data and Get Insight.

The node now has nineteen resources and 100 operations.

The journal lookup and the Report operations were built in the main checkout. Transaction Link (Opus) and Attachment (Fable) were built by delegated agents, each in a worktree of its own, and merged commit by commit. After each merge the name of the split field was brought in line with the rest of the node (Split ID), and the split taken by default became the one that was created first.

## What exists

| Area | Files | Lines |
|---|---|---|
| Journals of a transaction | `actions/transaction/journals.ts`: `journalIdsOf` reads `GET /transactions/{id}`, `journalOf` gives the journal of the split that was created first (the lowest ID) or the one a Split ID field names, and refuses an ID the transaction does not have | 83 |
| Attachment | `actions/attachment/`: `create.ts`, `download.ts`, `get.ts`, `update.ts`, `delete.ts`; `fields.ts` holds the seven kinds of record, the three text fields, the reader of an input file and `withOutcome` | 1,016 with Get Many |
| Upload | `apiRequestUpload` in `transport/index.ts`: the bytes as the body of a POST, as `application/octet-stream`; `uploadRefusal` gives a reason to the 422 without one and to a file over the server's limit | |
| Transaction Link | `actions/transactionLink/`: the five operations and `fields.ts` (the two sides, the Split ID fields, the check for a duplicate); `searchLinkTypes` in `methods/listSearch.ts` | 724 |
| Report | `actions/report/getSummary.ts`, `getChart.ts`, and `days.ts`, which reads the range for both and for Get Insight | 380 |
| Tests | unit: attachment 120, transactionLink 59, report 39 new, journals 7, transport 10 new; integration: attachment 32, transactionLink 6, report 5 new; live per version: attachment 51, transactionLink 25, report 16 new | |
| Documents | `MIGRATION.md`, the guide for upgrading from version 1 (89 actions of version 1, each with its place in version 2; checked against the built node by a script); `CLAUDE.md`: Attachments, Transaction links, Summary and charts | |

## Checks

Run on `v2` after both merges (commit `bcc9407`), before the reviews. After the fixes of both reviews (commit `99480f4`, which has the trigger node of slice 6 as well): format, lint and typecheck pass, `pnpm test` has 55 files and 1,996 tests, all pass, and the live files of this slice (attachment, report, transaction link) pass with 318 tests. The full live run and the scanner were repeated for slice 6, see its summary.

| Check | Result |
|---|---|
| `pnpm format:check` | pass |
| `pnpm lint` (strict, default configuration) | pass |
| `pnpm typecheck` (sources and tests) | pass |
| `pnpm test` (build, unit and integration) | 52 files, 1,820 tests, all pass |
| `pnpm test:live` (Firefly III 6.4.0 and 6.7.17) | 18 files, 994 tests, all pass (203 s) |
| `pnpm dlx @n8n/scan-community-package@1 .` | passed |

## What the real servers taught

In `SLICE_5_DESIGN_NOTE.md`, which was brought up to date after each part was built, and in short in `CLAUDE.md`. The points that changed the node most:

- **A file and a link belong to a split, not to a transaction.** `attachable_type: Transaction` and the IDs of a link mean a journal. The node takes the transaction, as everywhere, reads it, and sends the journal. The splits come back in another order than they were created in, so "the first split" is the lowest ID.
- **Attachments.** Two requests make one: the record, then the bytes. The server works the type of a file out from its bytes and refuses what is not on its list with 422 and `[]`, and so it does to an empty file. Over 100 MB the answer is a page of nginx (6.7.17) or HTTP 500 (6.4.0). A record without a file is of no use, so a failed upload deletes it again. The record keeps a file name with its folders, so a download takes the last part only.
- **Transaction links.** An update must send the whole link: on 6.4.0 a partial one clears the notes, answers HTTP 500 or stores the type `0`, after which the link answers 404 to everything. The server's check for a duplicate on update is incomplete, so the node checks first.
- **Summary and charts.** Both need two dates and refuse a date after 2038-01-16. The same day at both ends is refused by some endpoints on one version and by others on the other, and an end with a time is refused where the same day is taken. `currency_code` narrows the summary on 6.4.0 only, so the node narrows it as well. Only two of the four charts read the period and the accounts.

## What differs from the design

- **Download has the Output parameter** (Simplified, Raw, Selected Fields). The note listed Options only.
- **Create has Options → Trace ID**, and Attach To starts at Transaction.
- **The outcome of a cleanup is in the message of the error**, not in its description: a continue-on-fail item carries the message only.
- **A read that fails after a successful upload** says that the attachment exists with its file (Create) or that the file was replaced (Update).
- **Transaction Link → Update refuses a duplicate**, with one more request, when a side changes. The note did not have it; the delegate found the server's check incomplete.
- **Split ID** in place of "Split (Journal ID)", for the attachment and for both sides of a link.

## Independent review

Two reviewers read the slice without the author's notes: Claude Opus 5.5 and Gemini 4 Neon.

**Opus** found the upload, the attachment operations, the report operations and the tables of the migration guide sound, and reported three points. All are fixed.

| Finding | Checked | Fix |
|---|---|---|
| The node described the two sides of a link the wrong way round: it said the inward transaction "is refunded by" the outward one, as the specification does. Firefly III stores `inward_id` as the source of the link and shows the outward phrase on it, so the inward transaction "refunds" the outward one. | Read by the reviewer and again by the author in the source of both images: the API controller, the transformer, the page of a transaction and the web form agree. The API cannot show it. | The descriptions of both pickers are turned round, and the Link Type list says what the inward side does: "Refund: inward (partially) refunds outward" (commit `e765349`). |
| Update moved a link to another split: with a side given again as the transaction it is on and without a Split ID, the node took the split that was created first. | Follows from the code; a live test now pins it on both versions. | A side keeps the split it is on when that is a split of the transaction given (`c4980f5`). |
| "New in version 2" of the migration guide left out the slice. | | Added before the review came back (`bb29311`). |

**Gemini** found the journal lookup, the report operations, the upload, the link type search and the other operations sound, ran the full live tier (994 pass), and reported six points, each tried on both servers where it could be. All are fixed.

| Finding | Checked | Fix |
|---|---|---|
| Transaction Link → Update with an ID typed as `01` refused to turn a link round: Firefly III takes `01` for the link 1 and lists it as `1`, so the node took the link for another one that joins the same splits. | Seen on both servers by the reviewer. | The link is known by the ID of the reply (`24027b7`). |
| Attachment → Create failed for a tag with a slash when another tag is named like its ID: the node checked what the address `/tags/{ID}` reaches, which a new attachment never uses. | Seen on both servers by the reviewer. | The ID of such a tag comes from the search alone; `tagSegment` keeps its check for the operations that put the ID into an address (`d693f4e`). One request less. |
| The migration guide gave the old output of one record as `{ type, id, … }`. Version 1 returned the reply, `{ data: { … } }`. It also read as if every operation had Output. | Read in the code of version 1. | Corrected: `$json.data.attributes.name` becomes `$json.name`; Output belongs to the operations that read (`7a521c0`). |
| The guide left out the slice, the export of piggy banks and the twelve insight pairs that are gone, and said every empty field is cleared. | | The slice was added before (`bb29311`); the two removals and "where Firefly III can clear it" are added (`7a521c0`). |
| Live tests did not cover the last day of a range of several days, a second page of links, or an update of a link without notes. | Tried by the reviewer: all as expected. | Four live tests added (`99480f4`). |
| The description of the resource Report did not name the summary and the charts. | | Added (`d0e150b`). |

## Still open

- **No streaming.** An upload and a download hold the whole file in memory, more than once. The server's limit is 100 MB.
- **A download of an attachment without a file** passes the server's HTTP 500 "File has not been uploaded (yet)" on. The node could refuse first, from `size: 0` and an empty `hash`.
- **What n8n does with a `Buffer` as the body** was checked on n8n-core 3.5.5 only, not on 1.85.
- **A link whose stored type is `0`** (what a partial update outside the node leaves on 6.4.0) cannot be read, changed or deleted through the API.
- **Whether MySQL and PostgreSQL** answer as SQLite does was not tried, here as in the slices before.
