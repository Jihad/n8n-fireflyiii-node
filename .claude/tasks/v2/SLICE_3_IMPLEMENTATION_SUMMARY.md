# Version 2, slice 3 (the rest of version 1's coverage): implementation summary

Date: 2026-12-11. Branch: `v2`. Local only (not pushed). Design: `DESIGN_V2.md`, sections 3, 3.2 and 14.

**Done. Both reviews are in and their findings are fixed.**

## Outcome

Seven resources and 27 operations are added: Rule and Rule Group (Get, Get Many, Test, Trigger), Object Group (Get, Get Many, Update, Delete), Piggy Bank (Create, Delete, Get, Get Events, Get Many, Update), Recurrence (Create, Delete, Get, Get Many, Trigger, Update), Report (Export Data, Get Insight) and Attachment (Get Many). With them the node covers everything version 1 did. Export Data is the first operation that returns a file, so the transport and the router learned to carry one.

Rule and Rule Group were written in the main checkout. The other five resources were written by three delegated agents in worktrees of their own (Fable for Object Group with Piggy Bank and for Report with Attachment, Opus for Recurrence) and merged commit by commit.

## What exists

| Area | Files | Lines |
|---|---|---|
| Rule | `actions/rule/`: Get, Get Many, Test, Trigger; `scope.ts` holds what Test and Trigger share with Rule Group | 412 |
| Rule Group | `actions/ruleGroup/`: Get, Get Many, Test, Trigger | 186 |
| Object Group | `actions/objectGroup/`: Get, Get Many, Update, Delete | 305 |
| Piggy Bank | `actions/piggyBank/`: Create, Update, Get, Get Many, Get Events, Delete; `accounts.ts` for the list of accounts | 851 |
| Recurrence | `actions/recurrence/`: Create, Update, Get, Get Many, Trigger, Delete; `repetitions.ts`, `ends.ts`, `types.ts` | 1,446 |
| Report | `actions/report/`: Export Data (eight exports, as a CSV file), Get Insight (24 pairs of scope and group) | 653 |
| Attachment | `actions/attachment/`: Get Many, of everything or of one record | 205 |
| Files | `transport`: `apiRequestFile`; `helpers/files.ts`: `RecordWithFiles`; `router.ts` stores the bytes with `prepareBinaryData` | |
| Shared | `asIdList` in `helpers/params.ts`; `Field.clearKey` in `helpers/fields.ts`; three account searches in `methods/listSearch.ts` (piggy bank, recurrence source and destination) | |
| Tests | unit: rule 57, objectGroup 24, piggyBank 65, recurrence 40, report 97, attachment 35; integration: 4, 4, 7, 4, 10, 8; one live file per resource | |

## Checks

Run on `v2` after the merge of slices 3 and 4 and after the fixes of both reviews (commit `101b2ce`).

| Check | Result |
|---|---|
| `pnpm format:check` | pass |
| `pnpm lint` (strict, default configuration) | pass |
| `pnpm typecheck` (sources and tests) | pass |
| `pnpm test` (build, unit and integration) | 49 files, 1,605 tests, all pass |
| `pnpm test:live` (Firefly III 6.4.0 and 6.7.17) | 17 files, 864 tests, all pass (167 s) |
| `pnpm dlx @n8n/scan-community-package@1 .` | passed, run after the merge and before the review fixes |

## What the real servers taught

Firefly III 6.4.0 and 6.7.17, the same on both unless a version is named. The live test file of each resource pins these.

### Rule and Rule Group

| The server | The node |
|---|---|
| Test and Trigger read `start`, `end` and `accounts[]` from the query string. Dates in a JSON body are ignored, and the rule runs on every transaction (audit D1). Accounts in a body are honoured. | Everything goes in the query. Nothing is sent as a body. |
| `accounts=1,4` as one value gives HTTP 500. | Sent as `accounts[]=1&accounts[]=4`. |
| **A test without accounts finds nothing on 6.4.0** (HTTP 200, empty list). 6.7.17 tests the transactions of every account. A trigger without accounts runs on every account on both. | The description of Account IDs on Test says so. The node does not fill in accounts by itself. |
| A test ignores `limit`, `page`, `search_limit` and `triggered_limit`: every match comes on one page (`per_page: 31337`). | The node cuts the list to Limit after it arrives. The two `*_limit` parameters are not offered. |
| One end of the range alone works, and so does the same day at both ends. A range that ends before it starts gives 422 with the message `validation.after_or_equal`. | The node refuses that range itself, with a sentence. |
| A test of an unknown account gives 422. A trigger with an unknown account gives 204 and changes nothing. | Passed on. An entry of Account IDs that is not a whole number is refused before any request, and so is a filter that holds no ID. |
| A test returns the whole transaction, with all its splits, when one split matches. | Output and Split Out Splits as for Transaction → Search. |
| A rule that is switched off still matches in a test. Triggered, it gives 204 and changes nothing. | Said in the description of the Rule picker of each operation. |
| A trigger answers 204 and has run by then (default installation, no queue). | Returns `{ "success": true }`. |
| A rule group without rules gives HTTP 500, "200023: No rules in this rule group.", for Test and Trigger. | Passed on; said in the description of the Rule Group picker. |
| `/rules`, `/rule-groups`, `/rule-groups/{id}/rules` and `/bills/{id}/rules` all page. | Get Many with Return All and Limit. |

### Object Group

| The server | The node |
|---|---|
| A group cannot be created directly; a bill or a piggy bank that names one creates it. | No Create. |
| A group that has lost its last member stays, and is still listed. The documentation says it is deleted. | Nothing to do; the gotcha in `CLAUDE.md` is corrected. |
| Only `title` and `order` can be changed. An empty title gives 422. | Update has those two fields; Title cannot be emptied. |
| Deleting a group takes its piggy banks out, but not its bills. On 6.4.0 such a bill, and the whole list of bills, answer HTTP 500 until the bill is taken out. | Delete takes the bills out of the group first. |

### Piggy Bank

| The server | The node |
|---|---|
| The accounts are a list of `account_id` entries, each with what is saved in it. Only asset accounts and liabilities are taken; an expense or a revenue account gives HTTP 500. | A list of accounts with a picker that offers only those types (`searchPiggyBankAccounts`). |
| Given `transaction_currency_code`, the server checks the code and then stores its primary currency. `transaction_currency_id` works. | The currency is sent by ID. |
| 6.4.0 answers 422 to an update without the accounts, and every version takes off an account that is not listed. | Update reads the piggy bank and sends its accounts back. |
| 6.4.0 answers HTTP 500 to a start date without a target date, and to a date that carries a time. | The target date the server has is sent along, as a plain day. |
| **6.4.0 with SQLite answers HTTP 500 (`bcsub()`) to an update that lists an account the piggy bank already has**, after it has saved the name, the target, the dates, the notes and the order. | Cannot be avoided by any request. Pinned in the live test; see Still open. |
| `object_group_title: null` takes a piggy bank out of its group on 6.7.17 only. | Sent; on 6.4.0 nothing changes. |
| 6.4.0 lets a piggy bank hold more than its account does. | Left to the server. |

### Recurrence

| The server | The node |
|---|---|
| Every update must carry `transactions`, each with its ID; one that is not sent back is deleted. Only the ID keeps all its fields. | Update always reads the recurrence first and sends each transaction back with what changed. |
| Repetitions are replaced as a whole. | Update replaces them all, or leaves them alone. |
| A repetition is a type and a `moment` whose format depends on the type. 6.7.17 refuses a number as the moment. | One field per format; the node builds the moment, always as text. |
| `repeat_until` and `nr_of_repetitions` give 422 together, and on create when neither key is present. An update that sets one removes the other. | Two fields, Repeat Until and Number of Repetitions. Both set is refused before the request; one cleared next to the other one set sends only the one that is set. |
| Accounts are taken by ID only: a name gives HTTP 500 on 6.4.0 and a cash account on newer versions. A category, budget, bill or piggy bank by name is ignored. | Those pickers have no By Name mode. |
| A transfer takes asset accounts only, on both sides. | Two account searches narrowed by the type (`recurrenceType`, on Create only: an update cannot change the type). |
| The list takes no filter. | Get Many has none. |
| Trigger needs `date` in the query: 6.4.0 answers 422 without it, newer versions 500. It answers with the transaction it created, or an empty list when nothing was due. | Date is required. The node returns the transaction, or no item. |
| A new foreign amount needs its currency and the other way round (422). | The part that was not changed is taken from the stored transaction. |

### Report

| The server | The node |
|---|---|
| `/data/export/piggy-banks` answers HTTP 500 ("Piggy bank repetitions are EOL") once a piggy bank exists. | Eight exports are offered; piggy banks are not. |
| The transaction export takes `accounts` as one comma-separated value; `accounts[]=1` is ignored. | Sent as one value. |
| Without a range it exports the last twelve months. A start without an end gives 422, an end alone is read as the end of those twelve months, and the same day at both ends gives 422. | A missing end is filled in, and one day gets `23:59:59` as its end (`closeRange`). |
| An account ID that is not an asset account is ignored, and with none left every account is exported. | Said in the description. |
| `/insight` has 24 pairs of scope and group; the other twelve answer 404. | Group By is a parameter per scope, so that only existing pairs can be chosen. |
| An insight needs `start` and `end` (422), and refuses a start after the end with `validation.after_or_equal`. | Both are required, and the node refuses that range itself. |
| An ID in a filter that the server does not know is ignored, and with none left the filter is. | Said in the descriptions. Filters are lists of IDs. |

### Attachment

| The server | The node |
|---|---|
| Seven records have a list of their attachments (account, bill, budget, category, piggy bank, tag, transaction), besides the list of all. All page. | Attached To selects the list. |
| A tag is addressed by its name; one with a slash by its ID. | Uses `tagSegment`, as the Tag resource does. |

## Independent review

Two reviewers read the slice without the author's notes: Claude Opus 5.5 and Gemini 4 Neon.

**Opus** found no bug that changes or deletes data the user did not name. It checked on both servers that taking a bill out of a group changes nothing else of the bill, and that clearing a piggy bank's start date works. It found the file path, the piggy bank and recurrence updates, the report operations and the pickers sound, and reported three points. All are fixed.

| Finding | Checked | Fix |
|---|---|---|
| Object Group → Delete takes the bills out one by one. When a later request fails, the group is still there and some bills are out of it, and the error does not say so. | Read in the code. | The error's description says how many of the bills were already taken out. |
| Recurrence → Update would send only the new transactions if the read came back without any, and the server deletes what is not sent back. | A real server always returns one; a guard against an odd reply. | Update refuses a recurrence that comes back without its transactions. |
| Repeat Until cleared next to Number of Repetitions set was refused as "both set". | Confirmed. Setting one end removes the other on the server. | The cleared end is left out of the request. A live test pins it. |

**Gemini** found no loss of data either. It tried its points on both servers and reported eight. Six led to a change, one is a note for slice 5, and one was a gap in the tests.

| Finding | Checked | Fix |
|---|---|---|
| Object Group → Delete can leave a group half emptied (as Opus found). And a bill that came back without an ID would be addressed as `/bills/undefined`. | Read in the code. | As above. Delete also refuses before any change when a bill has no ID. |
| Recurrence → Update: after a transaction's foreign amount was removed, Firefly III keeps its currency. A new foreign amount alone got that old currency back without a word. | Seen on both servers: `foreign_amount: ""` next to `foreign_currency_code: "USD"`. | The stored currency is sent again only while the transaction has a foreign amount. Otherwise the server asks for one (422). A live test pins it. |
| A list of rows (transactions, repetitions, accounts, splits, triggers, actions) that an expression replaced with something else was read as an empty list. | Unit tests. | `asRows` in `helpers/params.ts` refuses what is not the list the form builds, and says which form an expression must give. |
| The number of rows of an export was wrong when a text has a quote after a backslash: Firefly III writes that quote once, as PHP does, not twice. | Seen on both servers in the file itself. | The count takes a backslash and the character after it as text. A quote after a backslash closes the field when a comma or the end of the line follows, which is how a field looks that ends with a backslash. A live test pins the form of the file and the count. |
| Piggy Bank → Update stored a target date before the start date when the target date came alone. | Seen on both servers. | The start date the piggy bank has goes along, and the server refuses (422). A live test pins both. |
| Export Data with a start after 2038-01-16, and no end, sent a range turned around, and got 422. | Seen on both servers. | `closeRange` makes such an end both ends of the range. A live test pins it. |
| `apiRequestFile` holds the whole file in memory. | True. An export is small. | No change; see "Still open". |
| No test for the trace ID on the two requests of a recurrence update. | | Added. |

## Differences from the design

- The source file of the Test operation is `testRule.ts` and `testRuleGroup.ts`, not `test.ts`: the n8n lint rules take a file named `test.ts` for a leftover and warn.
- The selector of Rule → Get Many is `ruleFilterBy` (design section 3.2, as corrected in slice 2).
- Report → Get Insight has one Group By parameter per scope, because the scopes do not offer the same groups.
- Recurrence: Type is the parameter `recurrenceType` and exists on Create only. The account pickers take IDs only.
- Object Group → Delete sends a request per bill of the group before the delete.
- Export Data returns one item with the file as binary data and the number of records in the JSON. `transport` has a fourth request function for that.

## Still open

- Rule → Test on Firefly III 6.4.0 returns nothing unless Account IDs is filled in. The node could ask for all asset accounts and liabilities and send them, at the cost of extra requests on every version. Not done; the field description warns instead.
- Piggy Bank → Update on Firefly III 6.4.0 with SQLite answers HTTP 500 although most of the change is saved. With PostgreSQL it does not, by the delegate's reading. Nothing in the node can avoid it.
- Recurrence → Trigger returns no item when nothing was due, so the branch of the workflow ends there. `{ created: false }` would let it go on. Left as built: a list that is empty returns no items everywhere else in the node, and n8n has Always Output Data for it.
- `apiRequestFile` reads a file into memory as a whole. That is fine for an export. The download of an attachment (slice 5) should be looked at again with a large file.
- A text with `\"` right before a comma or a line break makes the row count of an export wrong. The file itself does not say there whether the field ends: Firefly III writes a field that ends with a backslash the same way.
- Binary data was tested with n8n-core 3.5.5 only. The file name is read from `filename=`; the `filename*=` form is not parsed.
