# Version 2, slice 5 (files and reporting): design note

Date: 2026-12-11. Status: to build. Design: `DESIGN_V2.md`, section 14.

Everything under "What the servers do" was seen on Firefly III 6.4.0 and 6.7.17 on 2026-12-11, through the API, on fresh servers with SQLite. The same on both unless a version is named. The rows that were marked "recheck" were tried by the build of each part, and have their answer now.

## 1. What is added

| Resource | New operations | Total after the slice |
|---|---|---|
| Attachment | Create, Delete, Download, Get, Update | 6 |
| Transaction Link (`transactionLink`, new) | Create, Delete, Get, Get Many, Update | 5 |
| Report | Get Chart, Get Summary | 4 |

That is 12 operations. The node then has nineteen resources.

Not in this slice: link types as a resource of their own (the four that Firefly III comes with cover the usual cases, and a picker lists the ones a user added), moving an attachment to another record, and the chart of a single budget or category.

## 2. A transaction and its journals

A transaction in the node is what the API calls a transaction group: `/transactions/{id}`. It holds one or more splits, and each split is a journal with an ID of its own (`transaction_journal_id`). Both kinds of ID are small numbers, so one is easily taken for the other, and the server does not notice.

Attachments and links belong to a **journal**, not to a transaction:

- `POST /attachments` with `attachable_type: TransactionJournal` takes a journal ID. `Transaction` is accepted as a type too and stored as `TransactionJournal`, but it does not mean the transaction of the API, so the node never sends it. `TransactionGroup` gives 422.
- A link's `inward_id` and `outward_id` are journal IDs.

The rest of the node names a transaction by its transaction ID, and so do these operations: the pickers are the Transaction picker that exists (`searchTransactions`, which stores the transaction ID). The node reads the transaction and takes the journal of its first split. For a transaction with several splits, an option names the split by its journal ID; the node refuses a journal that is not one of that transaction's.

This is one helper, `actions/transaction/journals.ts`, written before the two resources that use it:

- `journalIdsOf(context, transactionId, itemIndex, traceId)`: the journal IDs of a transaction, in the order of its splits. One `GET /transactions/{id}`.
- `journalOf(context, transactionId, wanted, itemIndex, traceId, label)`: the first journal, or `wanted` when it is one of them, or an error that names both.

## 3. Attachment

### What the servers do

| The server | Consequence for the node |
|---|---|
| An attachment is made in two steps: `POST /attachments` creates the record, `POST /attachments/{id}/upload` takes the bytes. | Create does both. |
| The record needs `filename`, `attachable_type` and `attachable_id`. `title` and `notes` are optional. An empty file name gives 422. | File Name defaults to the name of the file in the input. |
| Types taken: `Account`, `Bill`, `Budget`, `Category`, `PiggyBank`, `Tag`, `TransactionJournal` (and `Transaction`, see section 2). Lower case gives 422. An ID that does not exist gives 422 "The given ID seems invalid for this model". | Attach To offers the seven. A tag is sent by its ID, so the node asks `/tags/{name}` for it. |
| Before the upload the record has `size: 0`, `mime: ""` and `hash: ""`. A download then answers HTTP 500 "File has not been uploaded (yet)". | A record without a file is of no use: when the upload fails, Create deletes the record again. |
| The upload wants `Content-Type: application/octet-stream`; 6.4.0 answers 415 to any other, 6.7.17 takes any. It answers 204. The server works out the media type from the bytes, whatever the file name says. | Always sent as `application/octet-stream`. Create reads the record again after the upload, so that the item has the size, the type and the hash. |
| An empty body gives 422 with `[]` as its whole answer. A file of a type the server does not allow gives the same. The server works the type out from the bytes (PHP `finfo`) and takes the types in `allowedMimes` of `config/firefly.php`. Taken: plain text, HTML, JSON, images, PDF, MS Office and OpenDocument, e-mail, and bytes it cannot name (`application/octet-stream`). Refused on both: CSV with commas, ZIP, gzip, 7z, RAR, RTF, PHP, shell, Python and JavaScript scripts, Windows executables, MP3, MP4. XML is refused on 6.4.0 and taken on 6.7.17. A CSV with semicolons passes as plain text; the bytes 0 to 255 in order are refused, because `finfo` takes them for a TGA image. | The node refuses an empty file before any request. For the 422 without a reason it says "Firefly III refused the file (HTTP 422)", and the description names the two causes and what is taken and refused. |
| A second upload replaces the file. | Update can replace the file. |
| Exactly 100 MB is taken by both and comes back unchanged. Over it: 6.4.0 answers HTTP 500 "Internal Firefly III Exception: The POST data is too large." (PHP `post_max_size` 100M; its nginx allows 2048 MB), 6.7.17 answers 413 with a page of nginx (`client_max_body_size 100M`). The record stays empty. Firefly III's own `maxUploadSize` (1 GB) is not checked for an upload through the API. | Both become "The file is too large for the server (HTTP <status>)". Without that, the 413 page would get the hint about a login page or a proxy. |
| The download wants `Accept: application/json` or `*/*`. `Accept: application/octet-stream` gives 406. | `apiRequestFile` sends `application/json` already. |
| The download says `Content-Type: application/octet-stream` for every file and names the file in `Content-Disposition`. The record has the real type in `mime`. | Download reads the record first and gives the file the type and the name of the record. |
| `PUT` changes `filename`, `title` and `notes`. None can be cleared: `null` and `""` give 422. An empty `PUT` gives 200. | Three fields with `clear: false`. |
| `PUT` with `attachable_type` and `attachable_id` moves the attachment to another record. The specification does not have it. | Not offered. |
| There is no `/autocomplete/attachments`. | Attachment ID is text, as for a budget limit and an exchange rate. |
| `DELETE` answers 204, and 404 the second time. | As everywhere. |
| The record keeps a file name with folders as it was given (`../up/evil.txt`), trimmed. The header of the download names only the last part, and garbles a name that is not ASCII. | Download gives the file the last part of the record's `filename`, then the name of the header, then `attachment-<id>`. |
| On create, `title` and `notes` as `null` or `""` give 422, as on update. A tag given by name in `attachable_id` gives 422 "must be a number". An upload to an attachment that does not exist gives 404 as JSON. | A create leaves an empty text out. |

What n8n-core 3.5.5 does with a `Buffer` as the body: one that is not empty goes to the HTTP client unchanged (`json: true` only adds an `Accept` header when none is set); an empty one is dropped, so the request would go without a body; for OAuth2 the same bytes are sent again after a 401 and a token refresh. Not checked on n8n 1.85.

### Operations

**Create.** Parameters:

- Attach To (`attachTo`, not `attachedTo`: Get Many's selector has the option Anything, and an options parameter does not share its name with one that offers other values): Account, Bill, Budget, Category, Piggy Bank, Tag, Transaction.
- The record picker of that kind, with the same names and searches as on Get Many.
- Input Binary Field (`binaryPropertyName`, default `data`).
- Additional Fields: File Name, Title, Notes. For a transaction also Split ID, see section 2 (shown through `displayOptions` on `/attachTo`).
- Options: Trace ID. Attach To defaults to Transaction.

Requests: the read of the transaction or the tag when Attach To needs one, `POST /attachments`, the upload, `GET /attachments/{id}`. When the upload fails: `DELETE /attachments/{id}`, and the message of the error says whether the empty record could be removed (the message, because a continue-on-fail item carries nothing else). When the last read fails, the message says that the attachment exists with its file.

**Download.** Attachment ID; Output (Simplified, Raw, Selected Fields); Options: Put Output File in Field (`binaryPropertyName`, default `data`), Trace ID. `GET /attachments/{id}`, then the download. Returns a `RecordWithFiles`: the record in the chosen output form, and the file with the record's `filename` and `mime`.

**Get, Delete.** As for any record. Get has the Output options.

**Update.** Attachment ID; Update Fields: File Name, Title, Notes, and Replace File From Field (the name of a binary field of the input). With the three text fields alone it is one `PUT`. With a file it is the upload, after the `PUT` when there is one, and then a read. Refuses when nothing was added, and Replace File From Field added and left empty. When the new file is refused after the `PUT`, the message says "The other fields were changed, but the file was not replaced".

### Transport

One more request function, `apiRequestUpload(context, request, data: Buffer)`: the bytes as the body, `Content-Type: application/octet-stream`, `Accept: application/json`, always a POST; a 204, an empty reply or a JSON reply is taken, as by `apiRequestNoContent`. The file is read with n8n's `assertBinaryData` and `getBinaryDataBuffer`. An integration test sends bytes that are not text through n8n-core and compares them on the mock server; a live test uploads and downloads the same bytes.

Both directions hold the whole file in memory. That is as n8n's own nodes mostly do, and Firefly III's limit for an upload is small. Streaming is not built.

## 4. Transaction Link

### What the servers do

| The server | Consequence for the node |
|---|---|
| A link joins two journals: `inward_id`, `outward_id`, a link type, and `notes`. | See section 2 for the IDs. |
| The type is `link_type_id` or `link_type_name`; one of them is required. On 6.4.0 an update by name stores type `0`, and the link has no type any more. | Always by ID. |
| Four types come with the server: Related (1), Refund (2), Paid (3), Reimbursement (4). Each has a phrase for both directions, such as "is (partially) refunded by" and "(partially) refunds". A user can add types. There is no `/autocomplete/link-types`. | The Link Type picker lists `/link-types` and filters by the text typed. Each entry says what the inward transaction does to the outward one: "Refund: inward (partially) refunds outward". That is the outward phrase of the type, see the next row. |
| `inward_id` is stored as the source of a link and `outward_id` as its destination. On the page of the source, Firefly III shows the outward phrase of the type and the destination; on the page of the destination, the inward phrase and the source. So the inward transaction "(partially) refunds" the outward one. Read in the source of both versions (`LinkTypeRepository::storeLink`, `TransactionLinkTransformer`, `TransactionGroupRepository::getLinks`, and the web form's `LinkController::store`), after the first review said so; the API cannot show it. The specification says the opposite ("inward … becomes the 'is paid by' transaction"). | The descriptions of Inward Transaction and Outward Transaction say it as the server shows it. The first build had it as the specification does. |
| A second link between the same two journals, in either direction, gives 422 "Already have a link between inward and outward". A journal linked to itself gives 422. An unknown journal or type gives 422. | Passed on. |
| **6.4.0: a `PUT` with only `notes` answers 200, sets both journals and the type to `0`, and the link cannot be read afterwards (404).** A `PUT` without a type answers HTTP 500. A `PUT` without `notes` removes the notes. 6.7.17 takes a part of a link and keeps the rest. | Update reads the link first and always sends all four fields. That works on both. |
| With all four fields sent, the type, either journal and the notes can be changed, and `notes: null` or `""` removes the notes. | Four update fields. Notes left empty are cleared. |
| `GET /transaction-links` lists all links, in pages. `GET /transaction-journals/{id}/links` lists the links of a journal, whether it is the inward or the outward one. `GET /transactions/{id}/transaction-links` does not exist (404). `GET /link-types/{id}/transactions` lists transactions, not links. | Get Many: all links, or the links of a transaction. |
| A transaction does not show its links in its own record. Deleting a transaction deletes its links. | |
| `DELETE` answers 204, and 404 the second time. | As everywhere. |

### Operations

**Create.** Link Type (picker, `searchLinkTypes`), Inward Transaction and Outward Transaction (Transaction pickers), Additional Fields: Notes, Inward Split (Journal ID), Outward Split (Journal ID). The descriptions say which side is which with the phrase of a type: the inward transaction "refunds" the outward one. Requests: one read per transaction, then `POST /transaction-links`.

**Get, Delete.** Transaction Link ID (text). Get has the Output options.

**Get Many.** `transactionLinkFilterBy`: All Links, or Links of a Transaction (picker). For a transaction the node reads its journals and asks for the links of each, and returns each link once. Return All and Limit as everywhere.

**Update.** Transaction Link ID; Update Fields: Link Type, Inward Transaction, Outward Transaction, Notes, and the two Split fields. Requests: `GET /transaction-links/{id}`, a read per transaction that was changed, then the `PUT` with all four fields. A link names its journals and not their transactions, so a Split field is taken only together with its transaction, and refused alone. A side that is given again with the transaction it is on, and without a Split ID, keeps the split it has: a workflow that fills every field of a link from its data must not move the link to the split that was created first.

### What the build added (seen on both servers by the delegate)

| The server | The node |
|---|---|
| **On update the check for a duplicate is incomplete.** When one side changes so that the pair is the pair of a link of another type, the update is stored (200), in either direction. When both sides change to the pair of a link of the same type, the same direction is refused (422); the other direction is stored on 6.4.0 and refused on 6.7.17. | When a side changes, Update reads the links of the new inward split first and refuses when another link joins the same two splits, in either direction. One more request, and only then. |
| A link to itself gives 422 "The inward id and outward id must be different" on create and update. An unknown journal on update gives 422 "The value of inward id is unknown", an unknown type 422 "The selected link type id is invalid". | Passed on. |
| A link whose stored type is `0` (what a partial update on 6.4.0 leaves) cannot be reached at all on 6.4.0: GET, PUT and DELETE answer 404, and it is not in the list. `link_type_id: 0` gives 422 on both. | Nothing can repair such a link. Update refuses to send a link back that came without a type or a journal. |
| A link between two splits of one transaction is taken, and the list of each split has it. | Get Many of a transaction returns it once. |
| A type a user added works on create and update. `/link-types` comes sorted by name; `editable` is true for a user's types. | The picker reads every page and matches the text against the name and both phrases. |
| The three lists take `limit` and `page` and return `meta.pagination`. | Return All and Limit as everywhere. |
| A transaction's splits come back in another order than they were created in (a transaction of two listed `2`, `1`). | Without a Split ID the node takes the split with the lowest ID, the one created first. |
| A link created without notes has `notes: null`. | |

The output is the link as the server has it. `inward_id` and `outward_id` are journal IDs, and the descriptions say so.

## 5. Report

### What the servers do: `/summary/basic`

| The server | Consequence for the node |
|---|---|
| It answers with one object. Its keys are `<figure>-in-<CODE>`, one per figure and currency: `balance`, `spent`, `earned`, `bills-paid`, `bills-unpaid`, `left-to-spend`, `net-worth`. Each entry has `key`, `title`, `monetary_value`, the currency's ID, code, symbol and decimal places, `value_parsed` and `sub_title`. | One item with that object, as it comes. A message or an agent then reads a figure by its key. |
| `start` and `end` are needed: without them 6.4.0 answers HTTP 500 and 6.7.17 422, with one of them both answer 422. A start after the end gives 422, and so does text that is no date. A date with a time is taken. | Both required, read with `asQueryDate`. The node refuses a start after the end. |
| The same day at both ends gives 422 on 6.4.0. With the end as `YYYY-MM-DD 23:59:59` both take it. | One day gets that end. |
| `currency_code` narrows the answer on 6.4.0; a code that is not in use, or one in another case (`eur`), gives `[]`. 6.7.17 ignores it. | The option Currency is sent, and the node also keeps only the entries of that currency, compared as written, so both versions give the same. |
| `left-to-spend` is there only when a budget has a limit in the range, and the bills only when there are bills. | The item has the keys the server sent. |

### What the servers do: `/chart/*`

| The server | Consequence for the node |
|---|---|
| Four charts exist on both: `account/overview`, `balance/balance`, `budget/overview`, `category/overview`. | The parameter Chart (`chart`) offers the four. |
| Each answers with a list of sets. A set has `label`, the currency, `start_date`, `end_date`, `type` (line or bar), `period`, and `entries`: an object of values by day or period for accounts and balance, and of named sums for budgets (`budgeted`, `spent`, `left`, `overspent`) and categories (`spent`, `earned`). | One item per set, as it comes. |
| `start` and `end` are needed (422; the budget chart of 6.7.17 answers HTTP 500 without them). A start after the end gives 422, text that is no date gives 422. | Both required, read with `asQueryDate`; the node refuses a start after the end. |
| The same day at both ends is taken by all four on 6.4.0, and by the account and balance charts on 6.7.17. The budget and category charts of 6.7.17 answer 422 "The start must be a date before end", and both versions take `YYYY-MM-DD 23:59:59` as the end for those two. For the account and balance charts 6.4.0 answers HTTP 500 "Unknown or bad timezone" to an end with a time. | One day: the end gets the time for the budget and the category chart, and stays a day for the other two. |
| `period` takes `1D`, `1W`, `1M`, `3M`, `6M` and `1Y`; anything else gives 422. The balance chart follows it on both versions and uses `1M` without it. The account chart follows it on 6.7.17 (`1M` without it); 6.4.0 always gives days. | Options → Period, shown for those two charts. Its description says what 6.4.0 does. |
| `preselected` takes `all`, `assets` and `liabilities`. `empty`, which the specification lists, gives 422. Sent together with `accounts[]`, `preselected` wins and the IDs are ignored. | Options → Accounts to Include (`preselectedAccounts`), three options, for those two charts. The node refuses it together with Account IDs. |
| `accounts[]` names the accounts, for the account and the balance chart. An ID that does not exist gives 422. `accounts=1,2` gives 422. Without accounts both cover the accounts of the user's front page. The budget and the category chart ignore `accounts[]`, `preselected` and `period`. | Options → Account IDs, sent as `accounts[]`. The three options are sent to those two charts only. |
| A date after 2038-01-16 gives 422 from the summary on both versions and from the charts on 6.7.17; the charts of 6.4.0 answer with an empty list. | Passed on. |
| A range in which nothing happened gives no set from the budget and the category chart, and two sets of zeros from the balance chart. | No item, or the sets as they come. |

### Operations

**Get Summary.** Start Date, End Date; Options: Currency (picker, by code), Trace ID. Returns one item.

**Get Chart.** Chart (Account Balances, Budgets, Categories, Earned and Spent), Start Date, End Date; Options: Period, Accounts to Include, Account IDs (the three for the account and balance charts only), Trace ID. Returns one item per set.

## 6. Who builds what

1. The journal helper of section 2, in the main checkout, first. **Built** (commit `3d7d7a5`).
2. Attachment, with `apiRequestUpload`: a delegate in a worktree. **Built** by Fable and merged (commits `4069a6b` to `f7c05ee`, then `3f88fc3` for the name of the split and `bcc9407`): 120 unit tests, 32 integration tests, 51 live tests per version, and 10 unit tests of the transport.
3. Transaction Link: a delegate in a worktree. **Built** by Opus and merged (commits `81f07ba`, `bcf2c70`, then `1a6dd7c` for the names): 59 unit tests, 6 integration tests, 25 live tests per version.
4. Report → Get Summary and Get Chart: in the main checkout. **Built** (commits `92853b5`, `3bb3e46`): 39 unit tests, 5 integration tests, 16 live tests per version.

Each part comes with unit tests for the requests it builds, an integration test for what depends on n8n (the bytes of an upload and of a download above all), and a live test file or section. Then the merge, all checks with a full live run, two independent reviews, and `SLICE_5_IMPLEMENTATION_SUMMARY.md`.

## 7. To do at the merge

- The node already has a name for the ID of a journal: **Split ID** (`splitIdProperty` in `actions/transaction/splits.ts`, used by Transaction → Get, Get Links and Delete Split). The fields this note calls "Split (Journal ID)", "Inward Split (Journal ID)" and "Outward Split (Journal ID)" become Split ID, Inward Split ID and Outward Split ID, and the errors of `journalOf` speak of split IDs.
- Transaction → Get Links (by Split ID, from version 1) stays next to Transaction Link → Get Many. The migration guide keeps pointing to the first.
- Running at the same time: the Trigger node of slice 6, in a worktree of its own. It adds to the transport and to `test/support/`, as the Attachment part does.
