# Round 2 verification of code-level claims C1-C22 (verifier: fable)

Scope: independent re-check of 22 claims from `opus-code-quality.md` (BUG-xx) and `gemini-api-gaps.md` (API-xx).
Result: **20 CONFIRMED, 2 PARTIAL (C9, C14), 0 REFUTED, 0 UNVERIFIABLE.** The two partials carry corrections that change the fix; six confirmed claims carry precision notes (C2, C6, C17, C18, C19, C21). Two defects were found that neither analyst reported.

## How this was checked

- Repo was read only. `git status --short` is empty after all runs. Nothing under `credentials/` (working tree, git objects, `dist/credentials`, tarball, GitHub) was read; it was excluded from every copy and every tool run.
- Runtime actually installed: `n8n-workflow` 1.114.0 (top-level), `n8n-core` 1.114.1 (pnpm store; its own sibling `n8n-workflow` is 1.112.0), `axios` 1.12.0, `qs` 6.11.0, `js-yaml` 4.1.0, `typescript` 5.9.3, Node v26.14.0.
- All scratch work is in `<scratch>/r2-fable-work/` (called `$W` below). None of the analysts' scripts were used.
- Method 1, static: my own scripts over the spec (`js-yaml`) and over the node source (`r2-fable-c1.js`, `r2-fable-spec.js`, `r2-fable-spec2.js`, `r2-fable-shown-vs-read.js`, `r2-fable-c18.js`).
- Method 2, end-to-end ("E2E"): `nodes/` was copied to `$W/src` (no credentials), transpiled out of tree with `ts.transpileModule` (`r2-fable-transpile.js` -> `$W/out`), and the **real node** was executed inside the **installed `WorkflowExecute`** against a mock HTTP server on 127.0.0.1 that records method, URL, headers and body (`r2-fable-engine.js`). Scenario scripts and their raw outputs: `r2-fable-scenarios-a.js/.out` (C2, C3, C22), `-b` (C4-C13), `-c` (C13-C17, C21, C9), `-d` (date probes). "Wire" below means what the mock server received.
- Method 3, parameter normalisation: `new Workflow(...)` from installed `n8n-workflow` 1.114.0 (`r2-fable-params.js`), plus a port of the 1.114.0 editor's parameter-update algorithm over the installed `NodeHelpers` (`r2-fable-c14-editor.js`).
- Server-side behaviour was corroborated by reading (not executing) Firefly III source at tag `v6.4.0` (`$W/upstream-firefly/`). n8n conventions were read from `n8n-io/n8n` at tag `n8n@1.114.0` (`$W/upstream-n8n/`).

Caveats that apply throughout:
1. The engine runs use `n8n-core` 1.114.1 with its sibling `n8n-workflow` 1.112.0; normalisation tests use 1.114.0. No behavioural difference was observed between them for the paths tested.
2. The harness stubs the credential as an OAuth2 credential (`getParentTypes -> ['oAuth2Api']`, fake bearer token). That the credential extends `oAuth2Api` is taken from the node's credential name and CLAUDE.md, not from reading `credentials/`.
3. No real Firefly III instance was used. Statements about what the server does with a request come from reading upstream source and are marked as such.

## Verdict table

| # | Claim | Verdict |
|---|---|---|
| C1 | Coverage totals 229/163, 89 ops, 121 covered | CONFIRMED (exact) |
| C2 | BUG-02 no per-item error handling; engine substitutes input items | CONFIRMED (plus: later items are never attempted) |
| C3 | BUG-03 204 -> `json: undefined` for 10 ops; 3 synthetic; TypeError with error output | CONFIRMED (all three parts) |
| C4 | BUG-04 `date[date]=` on List Accounts | CONFIRMED |
| C5 | BUG-05 Update Category always sends `notes` | CONFIRMED |
| C6 | BUG-06 tag name unencoded in path | CONFIRMED (mechanism and fix need correction) |
| C7 | BUG-07 / API-08 accounts attachments / piggy banks pagination not sent | CONFIRMED |
| C8 | BUG-08 `parseCommaSeparatedFields` TypeError | CONFIRMED |
| C9 | BUG-11 four UI options have no effect | PARTIAL: 2 of 4 have no effect; 2 work on the real server |
| C10 | BUG-12 / API-05 12 invalid insight combinations | CONFIRMED |
| C11 | BUG-13 / API-09 `xTraceId` read with index 0 | CONFIRMED |
| C12 | BUG-14 / API-07 recurrence dead / missing fields | CONFIRMED |
| C13 | BUG-15 account name override; BUG-16 Update Tag always sends `tag` | CONFIRMED |
| C14 | BUG-17 three `type` params; stale value survives resource switch | PARTIAL: three params and "sent if present" hold; "survives a resource switch" is refuted for the editor |
| C15 | Issue #15 expression cannot supply splits | CONFIRMED (convention answer included) |
| C16 | Issue #14 rules: 9 ops, no CRUD, `ruleGroupId` | CONFIRMED |
| C17 | API-10 missing split fields; `error_if_duplicate_hash` on PUT; `piggy_bank_id` on update | CONFIRMED (correction: update is missing 16 fields; `budget_name` is read-only there) |
| C18 | Structural counts | CONFIRMED |
| C19 | Packaging contents | CONFIRMED on a scratch copy (PNG "unused" could not be checked inside `credentials/`) |
| C20 | README inaccuracies | CONFIRMED |
| C21 | Cron CLI token is a node parameter | CONFIRMED (parameter is password-masked in the editor, which changes nothing about storage) |
| C22 | `returnFullResponse` ignored; DELETE body `null` | CONFIRMED |

---

## Per-claim evidence

### C1 - Coverage totals: CONFIRMED

Command: `NODE_PATH=<repo>/node_modules node $W/r2-fable-c1.js <repo> $W`

```
spec paths: 163 spec ops: 229 ... version: v6.4.0
resources: 13 operation props: 13 UI ops: 89 unique: 89
per resource: {"general":3,"about":3,"accounts":8,"bills":8,"transactions":10,"categories":6,"budgets":15,"tags":6,"rulesAndGroups":9,"piggyBanks":7,"objectGroups":6,"availableBudgets":2,"recurrences":6}
execute branches: 89 unique: 89
UI ops without branch: []
branches without UI op: []
dynamic expansion: {"searchAll":{"total":2,"ok":2},"getInsights":{"total":36,"ok":24},"exportData":{"total":9,"ok":9}}
covered spec ops (unique): 121 of 229 => missing 108
invalid (not in spec): 12
methods by branch: { GET: 56, POST: 12, PUT: 10, DELETE: 11 }
```

No discrepancy. Per-tag coverage from the same run matches the analysts' table (e.g. rule_groups 5/8, rules 4/7, categories 6/7, tags 6/7, recurrences 6/7, data 9/12, and 0 for attachments, autocomplete, charts, configuration, currencies, exchange rates, links, preferences, summary, user groups, webhooks).

### C2 - No per-item error handling (BUG-02): CONFIRMED

- Static: `r2-fable-c18.js` over `nodes/FireFlyIII/Fireflyiii.node.ts`: `try/catch: 0 0 | continueOnFail: 0 | pairedItem: 0`.
- Engine source (`n8n-core/dist/execution-engine/workflow-execute.js`): when the node throws and `onError` is `continueRegularOutput` or `continueErrorOutput`, lines 1055-1058 set `nodeSuccessData = [executionData.data.main[0]]` (the node's input). `handleNodeErrorOutput` (line 1397) is only invoked on the success path (lines 959-960), so nothing is routed to the error output.
- E2E (`r2-fable-scenarios-a.out`, C2-a..d): Create Transaction with 3 input items, mock returns 422 for item 2.
  - On Error = Stop: workflow error `NodeApiError`, downstream not executed.
  - Continue (regular output), Continue (using error output), and legacy `continueOnFail: true`: node status `error`, workflow status `success`, node output 0 = the three **input** items `{d:'ok-1'},{d:'FAIL'},{d:'ok-3'}`; the sink on the error output is `(not executed)`.
- Addition the analysts did not state: only **two** POSTs reached the server. Item 1 was created, item 3 was never attempted, and all three input items continue downstream looking identical. So the loss is not only "results of earlier items" but also "later items silently skipped".

### C3 - 204 handling (BUG-03): CONFIRMED, each part

1. Helper returns `undefined` for an empty body: `n8n-core/.../request-helper-functions.js:536` (`else if (body === '')` -> `undefined`). Spec check (`r2-fable-spec.js`): 13 node operations have a 204 success reply.
2. E2E (`r2-fable-scenarios-a.out` lines 251-260), mock replies 204:

```
accounts.deleteAccount                 status=success json=undefined (typeof undefined)
bills.deleteBill                       status=success json=undefined
budgets.deleteBudget                   status=success json=undefined
budgets.deleteBudgetLimit              status=success json=undefined
categories.deleteCategory              status=success json=undefined
tags.deleteTag                         status=success json=undefined
transactions.deleteTransaction         status=success json=undefined
transactions.deleteTransactionSplit    status=success json=undefined
rulesAndGroups.triggerGroup            status=success json=undefined
rulesAndGroups.triggerRule             status=success json=undefined
```
   Source lines pushing `{ json: response }` for the eight deletes: `Fireflyiii.node.ts` 521, 599, 716, 786, 947, 1027, 1104, 1173.
3. Three deletes synthesize output: `deletePiggyBank` (`:1520`, `{success:true,id}`), `deleteObjectGroup` (`:1609`, `{success:true,id}`), `deleteRecurrence` (`:1935`, `{success:true}`). Confirmed E2E.
4. TypeError: E2E C3-b, a **successful** Delete Transaction with On Error = Continue (using error output) gives node error `Cannot read properties of undefined (reading 'error')` (engine `workflow-execute.js:1419`, `item.json.error`). The DELETE had already been sent and succeeded; the node is marked failed and the input item is passed to the success output. Control C3-c (Delete Piggy Bank, same setting) works. With Continue (regular output) (C3-d) the `json: undefined` item passes downstream.

### C4 - `date[date]=` (BUG-04): CONFIRMED

- `Fireflyiii.node.ts:469` casts the `accountBalanceDate` collection `as string`, `:476` passes it as `date`. Definition is a `collection` (`actions/accounts/accounts.resource.ts:289-310`).
- E2E wire: `GET /api/v1/accounts?type=asset&date%5Bdate%5D=2025-01-31`. With the collection left empty no `date` is sent.
- Server side (read, not run): upstream `app/Api/V1/Controllers/Controller.php` reads `date` through `request()->query->get()` inside a `BadRequestException` catch, so a non-scalar `date` is ignored and the balance date silently falls back to today.

### C5 - Update Category always sends `notes` (BUG-05): CONFIRMED

- `Fireflyiii.node.ts:926-939` builds `body: { name, notes }`; `notes` defaults to `''` (`actions/categories/categories.resource.ts:89-101`).
- E2E wire: `PUT /api/v1/categories/7  body={"name":"Groceries","notes":""}`.
- Server side (read): `CategoryUpdateService::updateNotes` deletes the stored note when the submitted note is `''`. So renaming a category through the node erases its notes.

### C6 - Tag name unencoded (BUG-06): CONFIRMED, with corrections

- Interpolation sites: `Fireflyiii.node.ts` 1003, 1013, 1025, 1039 (`/tags/${tagNameId}`).
- E2E wire (`r2-fable-scenarios-b.out`):

| `tagNameId` | Request sent |
|---|---|
| `#vacation` (Get Tag) | `GET /api/v1/tags/` |
| `#vacation` (Delete Tag) | `DELETE /api/v1/tags/` |
| `#vacation` (Update Tag) | `PUT /api/v1/tags/` |
| `#vacation` (Get Tag Transactions) | `GET /api/v1/tags/` (the `/transactions` suffix is lost too) |
| `what?x=1` | `GET /api/v1/tags/what?x=1` |
| `a/b` | `GET /api/v1/tags/a/b` |
| `50%` | `GET /api/v1/tags/50%` (raw `%`) |
| `x&y=1`, `a+b` | sent raw |
| `..` | `GET /api/v1/` |
| `my tag`, `café` | correctly percent-encoded by the URL parser |

- A direct axios/qs reproduction (`r2-fable-c6-axios.js`) agrees; with pagination, `what?x=1` on Get Tag Transactions becomes `/api/v1/tags/what?x=1/transactions&limit=5`.

Corrections:
- Mechanism: the fragment is dropped by WHATWG URL parsing in axios's Node http adapter (`axios/lib/adapters/http.js:235`, path built at `:413`). `buildURL` strips `#` only when query params are present, so it is not what removes the fragment in the no-params case.
- "Requests the tag list endpoint" is exact for what is sent (`/api/v1/tags/`). That Firefly answers it with the list is an inference about server routing (trailing slash), not something I ran.
- Fix: `encodeURIComponent` fixes `#`, `?`, `/`, `%`, `&`, `+`, but `encodeURIComponent('..')` is still `..`, which the URL parser collapses. A bare `.` or `..` must be rejected separately. See new defect N2: the problem is not limited to tags.

### C7 - Accounts attachments / piggy banks pagination (BUG-07 / API-08): CONFIRMED

- `actions/accounts/accounts.resource.ts:229-230` shows `paginationOptions` for `getAttachments` and `getPiggyBanks`; `Fireflyiii.node.ts:446-461` never reads it (`r2-fable-shown-vs-read.js` flags exactly these two for accounts).
- E2E wire with `{limit:5,page:2}`: `GET /api/v1/accounts/5/attachments` and `GET /api/v1/accounts/5/piggy-banks`, no query. Control, Bills -> Get Attachments: `GET /api/v1/bills/5/attachments?limit=5&page=2`.
- Spec defines `limit` and `page` on both endpoints.

### C8 - `parseCommaSeparatedFields` TypeError (BUG-08): CONFIRMED

- Function at `Fireflyiii.node.ts:88-98`, `value.split(',')` at `:93`, no type guard.
- Call sites: `:321` (Insights; five fields `accounts`, `categories`, `tags`, `bills`, `budgets`), `:1235` (Test Rule Group), `:1255` (Trigger Rule Group), `:1300` (Test Rule), `:1318` (Trigger Rule), `:1745` (Create Recurrence tags), `:1834` (Update Recurrence tags).
- E2E: Insights `accounts = {{ 5 }}` and `{{ $json.ids }}` (= `[1,2]`), Trigger Rule `{{ 5 }}`, Test Rule Group `{{ [1,2] }}`, Create Recurrence `tags = {{ ["a","b"] }}` all fail with `value.split is not a function`; no request is sent.
- Extra: a trailing comma (`"1, 2,"`) sends an empty element: `accounts%5B0%5D=1&accounts%5B1%5D=2&accounts%5B2%5D=`.
- Note: `handleTransaction` (`:48-86`) guards its own tags split with `typeof === 'string'`, so transactions are not affected.

### C9 - Four options "have no effect" (BUG-11): PARTIAL

Code and spec facts all hold; the conclusion holds for only two of the four.

| Option | Node behaviour (E2E wire) | Spec 6.4.0 | Firefly III v6.4.0 source | Effect |
|---|---|---|---|---|
| Budgets -> List Budget Limits: pagination | shown (`budgets.resource.ts:598-634`), never read (`Fireflyiii.node.ts:719-730`); wire `GET /budgets/5/limits?start=2026-01-01` | only `start`, `end` | `BudgetLimit/ShowController::index` paginates with `limit`/`page` | No effect, but only because the node does not send it |
| Budgets -> Get Limit Transactions: date range | sent: `?start=...&end=...&type=deposit` | `limit`, `page`, `type` | `BudgetLimit/ListController::transactions` uses the limit's own `start_date`/`end_date` | No effect (true) |
| Budgets -> Transactions Without Budget: type | sent: `?type=deposit` | `limit`, `page`, `start`, `end` | `Budget/ListController::withoutBudget` reads `type` and calls `setTypes()` | **Works** |
| Bills -> Get Rules: pagination | sent: `?limit=5&page=2` | none | `Bill/ListController::rules` paginates with `limit`/`page` | **Works** |

Corrected statement: the bundled spec is incomplete for three of these endpoints. Only the Get Limit Transactions date range is truly dead. List Budget Limits pagination is dead client-side and should be **sent**, not removed. Transactions Without Budget `type` and Bills -> Get Rules pagination work against the real server; removing them (the suggested fix) would be a regression. The upstream evidence is from reading source, not from a live instance, so it should be confirmed on a real server before acting.

### C10 - Insights combinations (BUG-12 / API-05): CONFIRMED

36 offered (3 scopes x 12 group-by), 24 in spec, exactly 12 not in spec:

`expense/revenue`, `income/expense`, `income/budget`, `income/no-budget`, `income/bill`, `income/no-bill`, `transfer/expense`, `transfer/revenue`, `transfer/budget`, `transfer/no-budget`, `transfer/bill`, `transfer/no-bill`.

The same 12 are absent from upstream `routes/api.php` at v6.4.0 (expense 11 routes, income 7, transfer 6). Endpoint is built at `Fireflyiii.node.ts:325`; options at `actions/general/general.resource.ts:206-252`.

### C11 - `xTraceId` index 0 (BUG-13 / API-09): CONFIRMED

- `utils/ApiRequest.ts:34` and `utils/ApiRequestV2.ts:29` call `getNodeParameter('xTraceId', 0, ...)`.
- E2E: 3 items with `xTraceId = {{ $json.uuid }}` produce three requests all carrying item 0's UUID; same through the V2 helper (export, 2 items).

### C12 - Recurrence fields (BUG-14 / API-07): CONFIRMED

- Create: `transactions.transaction.id` has `displayOptions.show['/operation'] = ['updateRecurrence']` while its parent is shown only for create (`recurrences.resource.ts:423-436`); `displayParameterPath` returns false for it. `transactionDetails.source_id` is defined (`:537-543`) but `execute()` reads the top-level `txn.source_id` (`Fireflyiii.node.ts:1754`). E2E: body carries `source_id:"1"`; `transactionDetails.source_id:"999"` is ignored.
- Update: `execute()` reads `transactionDetails.source_id` (`Fireflyiii.node.ts:1852-1854`) but the update `transactionDetails` collection (`recurrences.resource.ts:591-688`) has no such option. A hand-edited `source_id` is stripped by parameter normalisation: wire body `{"transactions":[{"id":"55","destination_id":"3"}]}`. Upstream `Recurrence/UpdateRequest` accepts `transactions.*.source_id`, so the API supports it and the node cannot send it.

### C13 - Account name override (BUG-15), Update Tag always sends `tag` (BUG-16): CONFIRMED

- BUG-15: `Fireflyiii.node.ts:481-495` builds `{ name, type, ...accountFields }`; `accountFields` (shown for create too, `updateAccount.fields.ts:16`) has a `name` option (`:20-27`). E2E: name `Checking` + `accountFields.name: "X"` -> `POST /api/v1/accounts body={"name":"X","type":"asset"}`.
- BUG-16: `name` is `required` for Update Tag (`tags.resource.ts:68-81`) and is always sent as `tag`. E2E: leaving it empty makes the engine refuse to run (`WorkflowHasIssuesError`); `name = {{ "" }}` sends `{"tag":"","description":"new text"}`. Spec `TagModelUpdate` has no required fields, so a description-only update is valid API usage the node cannot express.

### C14 - Three `type` parameters (BUG-17): PARTIAL

Holds:
- Three top-level `type` definitions with different option sets: search (`general.resource.ts:100-128`, shown only when `searchFor = accounts`, default `''`), Create Account (`accounts.resource.ts:184`, default `asset`), Create Recurrence (`recurrences.resource.ts`, default `withdrawal`).
- If saved parameters already hold an out-of-set value, it is kept and sent. E2E: `POST /recurrences` with `type:"expense"`, `GET /search/accounts?type=withdrawal&...`, `POST /accounts` with `type:"withdrawal"`. `NodeHelpers.getNodeParametersIssues` returns `null` for these; option values are not validated at run time.

Does not hold:
- "A stale value survives a resource switch" in the editor. `r2-fable-c14-editor.js` ports the 1.114.0 editor path (`useNodeSettingsParameters.ts:44-92` `updateNodeParameter`, two `getNodeParameters` passes, and `nodeSettingsUtils.ts:255-343` `removeMismatchedOptionValues`) over the installed `NodeHelpers`. In all six directions between the three resources, switching `resource` resets `operation` to the new resource's default, `type` is not displayed for that default operation and is dropped, and when the user then selects the operation that shows `type` it takes that definition's default.

Corrected statement: the duplicate name is a real hazard only for workflows whose JSON is produced outside the editor (API, import, hand edits, templates) or possibly by older editor versions; through the 1.114.0 editor the stale value does not carry over. It is a maintainability issue, not a reproducible user-facing bug. Caveat: the editor result comes from a port of the algorithm, not from a running editor.

### C15 - Expression cannot supply the splits array (issue #15): CONFIRMED

Normalisation with installed `n8n-workflow` 1.114.0 (`r2-fable-params.js`, via `new Workflow(...)`):

| Saved parameter | After normalisation | Wire body (E2E) |
|---|---|---|
| `transactionsData: "={{ $json.splits }}"` (create and update) | `{}` | `transactions: []` |
| `transactionsData.transaction[0].transactionFields: "={{ $json.split }}"` | `{transaction:[{transactionFields:{}}]}` | `transactions: [{}]` |
| `transactionsData.transaction: "={{ $json.splits }}"` | 19 empty rows (the string is iterated) | 19 x `{}` |
| leaf expressions inside a row | preserved | correct |

So the number of splits is fixed at design time, and an expression at any container level is silently discarded (no error; a malformed request is sent instead). Definitions: `actions/transactions/transactions.resource.ts:177-260`.

Established n8n pattern for variable-length arrays of sub-objects (read from `n8n-io/n8n` at tag `n8n@1.114.0`):

1. **HTTP Request (v3)**: `specifyBody` options `keypair | json`; `keypair` shows `bodyParameters` (fixedCollection), `json` shows `jsonBody` (type `json`). Same pair for `specifyQuery`/`jsonQuery` and `specifyHeaders`/`jsonHeaders` (`nodes/HttpRequest/V3/Description.ts:381-463`).
2. **Edit Fields (Set) v2**: `mode` options `manual | raw`; `raw` shows `jsonOutput` (type `json`, `validateType: 'object'`) (`nodes/Set/v2/SetV2.node.ts:34`, `nodes/Set/v2/raw.mode.ts:17`).
3. **Zendesk (ticket)**: boolean `jsonParameters` switches from the `customFieldsUi` fixedCollection to `additionalFieldsJson`/`updateFieldsJson` (type `json`) (`nodes/Zendesk/TicketDescription.ts:76,241,276,462`). **Mandrill** uses the same boolean with `mergeVarsJson`/`metadataJson`/`attachmentsJson` next to the `*Ui` fixedCollections.
4. Related: Slack v2 `messageType: text | block | attachment` with a JSON `blocksUi`; Google Sheets `dataMode` and Elasticsearch `dataToSend` with `autoMapInputData | defineBelow`.

Recommendation that follows convention: add a mode selector on create/update transaction (for example `splitsMode: 'fields' | 'json'`, default `fields` for backward compatibility) and a `type: 'json'` parameter (for example `transactionsJson`) shown in JSON mode, validated as an array of objects, each passed through the same per-split handling as UI rows.

### C16 - Rules resource (issue #14): CONFIRMED

- 9 operations (`actions/rules/rulesAndGroups.resource.ts:16-73`): `listGroups`, `getGroup`, `listGroupRules`, `testGroup`, `triggerGroup`, `listRules`, `getRule`, `testRule`, `triggerRule`. No create/update/delete for either rules or rule groups.
- Spec has POST `/v1/rules`, PUT/DELETE `/v1/rules/{id}`, POST `/v1/rule-groups`, PUT/DELETE `/v1/rule-groups/{id}` (the 6 uncovered ops in tags `rules` 4/7 and `rule_groups` 5/8).
- Docs: `README.md:29` "(14 operations): Full CRUD for rules and rule groups"; `CLAUDE.md:87` "Full CRUD + testing, triggering (14 operations)".
- Rule operations read the rule ID from `ruleGroupId`: `Fireflyiii.node.ts:1286`, `1295`, `1313` (used at `1290`, `1304`, `1322` as `/rules/${ruleGroupId}`); display name is "Rule/Group ID" (`rulesAndGroups.resource.ts:79-100`).

### C17 - Transaction split fields (API-10): CONFIRMED, with a count correction for update

- Create (`TransactionSplitStore`, 42 properties): the node cannot send 15: `budget_name`, `book_date`, `interest_date`, `process_date`, `due_date`, `payment_date`, `invoice_date`, and `sepa_cc`, `sepa_ct_op`, `sepa_ct_id`, `sepa_db`, `sepa_country`, `sepa_ep`, `sepa_ci`, `sepa_batch_id`. Exactly as claimed.
- Update (`TransactionSplitUpdate`, 48 properties): 16 writable fields missing: `source_iban`, `destination_iban`, the eight `sepa_*`, the six dates. `budget_name` is `readOnly` in the update schema, so it is not "additionally" missing there; the update count is 16, not 17.
- `error_if_duplicate_hash`: `TransactionUpdate` top level has only `apply_rules`, `fire_webhooks`, `group_title`, `transactions`. E2E default wire body for update: `PUT /api/v1/transactions/5 {"error_if_duplicate_hash":true,"apply_rules":true,"transactions":[...]}` (default from `transactions.resource.ts:134-137`).
- `piggy_bank_id` (number, default 0, `createTransaction.fields.ts:149-154`) and `piggy_bank_name` are offered on update because update reuses `...createTransactionFields`; neither is in the update schema nor in upstream `Transaction/UpdateRequest.php`. E2E: adding the option and leaving its default sends `"piggy_bank_id":0` in the PUT body.
- Top-level `fire_webhooks` and `group_title` are offered by the node (`transactions.resource.ts:161,168`), so they are not gaps.

### C18 - Structural counts: CONFIRMED

Command: `node $W/r2-fable-c18.js $W`

```
file lines: 1955; execute(): lines 264-1954 = 1691 lines; description block: lines 101-261 = 161
getNodeParameter('paginationOptions' reads: 32
getNodeParameter('dateRangeFilters' reads: 18
returnData.push({ json: response }): 85 | all returnData.push: 89
fireflyApiRequest.call: 87 | fireflyApiRequestV2.call: 1 | handleTransaction.call: 2
getNodeParameter calls total: 200
mechanical (strict: no logic of any kind): 65 of 89
mechanical (loose: allows inline String()/split('T')/ternary/synthetic {success}/a||b): 74 of 89
loose mechanical by method: {"GET":50,"POST":7,"PUT":6,"DELETE":11}
```

`paginationOptions` is defined 12 times and `dateRangeFilters` 8 times across `actions/*/`. "74 of 89 mechanical" reproduces under a loose definition; under a strict one (no inline transform at all) it is 65. The nine in between: `createBill`, the three budget transaction lists, `listTransactions`, the three synthetic deletes, `triggerRecurrence`.

### C19 - Packaging: CONFIRMED on a scratch copy

`npm pack --dry-run --ignore-scripts --json` was run in `$W/pack-copy/` (copy of `package.json`, `index.js`, `README.md`, `LICENSE.md`, `.npmignore`, and `dist/` minus `dist/credentials`; npm cache in scratch; nothing written to the repo). Output: `$W/r2-fable-npm-pack.json`.

- 63 entries, 145,036 B packed, 533,634 B unpacked (credential files not included in these numbers).
- `dist/tsconfig.tsbuildinfo` 56,200 B is included. `.npmignore` lists `*.tsbuildinfo`, but `package.json` `files: ["dist"]` takes precedence. Cause: `tsconfig.json` has `incremental: true` with `outDir ./dist/`.
- `dist/package.json` 1,723 B is included (`tsconfig.json` `include` lists `package.json`).
- `dist/nodes/FireFlyIII/fireflyiii.png` 92,608 B is included. The node references `file:fireflyiii.svg`; no reference to the PNG exists in any file I was allowed to read. Whether the credential file references it is **not verified**.
- `index.js` is 0 bytes and is what `main` points to. Also 18 `.d.ts` and 18 `.js.map` files ship.

Caveat: `dist/` is a git-ignored local build. The tarball actually published as 1.1.0 was not downloaded, so "the published tarball includes" is an inference from the current build configuration.

### C20 - README: CONFIRMED

- `README.md:53-56` tells users to create and paste an "API token"; the node declares only `fireflyiiiOAuth2Api` (`Fireflyiii.node.ts:114-119`) and `package.json:39-41` registers only that credential.
- Counts: rules 14 (actual 9), transactions 6 (actual 10), accounts 6 (actual 8), tags 7 "and attachments" (actual 6, no attachments operation).
- `[LICENSE](LICENSE)` points to a file that does not exist; the file is `LICENSE.md`.
- Additional: "Search across all resources" (only transactions and accounts are searchable).

### C21 - Cron CLI token: CONFIRMED, with nuance

- `actions/about/about.resource.ts:43-57`: `cliToken` is a required string node parameter with `typeOptions: { password: true }`. That masks the input in the editor only; the value is an ordinary node parameter and is saved in the workflow JSON (exports, version history, execution data).
- E2E wire: `GET /api/v1/cron/SECRET-CLI-TOKEN-123?date=2026-12-01&force=true` (`Fireflyiii.node.ts:415`).
- "Plain" should read "password-masked but still a node parameter". The token in the URL path is Firefly III's own API design (`/v1/cron/{cliToken}`), so only the storage location is the node's choice; moving it into the credential is the fix.

### C22 - `returnFullResponse` and DELETE body: CONFIRMED

- `utils/ApiRequest.ts:58` sets `returnFullResponse: true`; `:67` calls `this.helpers.requestWithAuthentication`. In `n8n-workflow` types, `returnFullResponse` belongs to `IHttpRequestOptions` (`interfaces.d.ts:308`); the legacy request path honours `resolveWithFullResponse` (`IRequestOptions`, `:358`; core `request-helper-functions.js:540`). `requestWithAuthentication` is marked `@deprecated` (`interfaces.d.ts:519-523`).
- E2E: node output is the parsed body in every run, never `{body, headers, statusCode}`.
- `utils/ApiRequest.ts:48` sets `body: null` for GET/HEAD/DELETE. E2E: every DELETE arrived with body `null`, `content-length: 4`, `content-type: application/json` (`r2-fable-scenarios-a.out:251-258`). GET requests arrived with no body.

---

## Corrections to the analysts' statements

1. **C9 / BUG-11 (changes the fix).** Not "four options with no effect". Only Get Limit Transactions date range is dead. List Budget Limits pagination is dead only because the node does not send it (the server paginates). Transactions Without Budget `type` and Bills -> Get Rules pagination work on the real server; the spec is incomplete there. Do not remove those two; send the third.
2. **C14 / BUG-17 (lowers severity).** A stale `type` does not survive a resource switch in the 1.114.0 editor. The value is only sent when the workflow JSON already contains it (API, import, hand edit). Keep as a naming clean-up; renaming the parameters would itself break saved workflows, so it needs a version bump or migration.
3. **C6 / BUG-06 (mechanism and fix).** The `#` fragment is dropped by URL parsing in axios's http adapter, not by `buildURL`. `encodeURIComponent` alone leaves `.` and `..`. The same flaw affects every interpolated ID, not just tags (see N2).
4. **C17 / API-10 (count).** Update is missing 16 writable split fields; `budget_name` is read-only in the update schema. Create is missing 15.
5. **C2 / BUG-02 (understated).** After a failing item the remaining items are never attempted, yet all input items flow downstream.
6. **C18.** "74 mechanical" depends on the definition; 65 under a strict one. The magnitude is right.
7. **C19.** Verified on a local build copy with credentials excluded, not on the published tarball. "Unused PNG" is unverified for the credential file.
8. **C21.** The parameter is password-masked, not plain; storage in workflow JSON is unchanged by that.

---

## New defects (not in either report)

### N1. Date-typed expressions crash Create Recurrence and Trigger Recurrence

- Code: `Fireflyiii.node.ts:1771` `first_date.split('T')[0]` and `:1941` `date.split('T')[0]`. Both parameters are top-level `type: 'string'` (`recurrences.resource.ts:130-144`, `:75-91`), and `getNodeParameter` returns a Luxon `DateTime` or `Date` object for a top-level expression that evaluates to one.
- E2E (`r2-fable-scenarios-d.out`):

```
Create Recurrence, first_date = {{ $now }}        -> error: first_date.split is not a function, no request sent
Create Recurrence, first_date = {{ $today }}      -> same
Create Recurrence, first_date = {{ new Date() }}  -> same
Trigger Recurrence, date = {{ $now }} / {{ $today }} -> error: date.split is not a function, no request sent
Create Recurrence, first_date = {{ $now.toISO() }} -> success, "first_date":"2026-12-10"
```
- `{{ $now }}` and `{{ $today }}` are the most common ways to supply a date in n8n. Nested date fields (`recurrenceSettings.repeat_until`, `first_date` on update, transaction `date`) are not affected because nested values are stringified by the core. Same root cause as BUG-08 (unguarded `.split` on a parameter cast `as string`), different code path. Gemini mentions these lines only as date formatting.

### N2. Path traversal / request retargeting through any ID parameter (extends BUG-06)

- Every resource ID is interpolated into the path unencoded and the URL is normalised by the HTTP client. E2E:

```
Delete Tag,        tagNameId = "../accounts/5"      -> DELETE /api/v1/accounts/5
Get Transaction,   transactionId = "5/../../accounts" -> GET /api/v1/accounts
Delete Category,   categoryId = "7?x=1"             -> DELETE /api/v1/categories/7?x=1
```
- Impact: when an ID comes from untrusted or dirty upstream data (webhook payload, spreadsheet cell, tag names typed by users), a delete or update can hit a different resource than the one configured in the node. The request stays within the configured host and the credential's own permissions, so this is a correctness and data-safety issue rather than privilege escalation.
- Fix: encode every interpolated segment in one place (`encodeURIComponent`) and reject segments equal to `.` or `..`.

### Minor observations (verified, low severity, not counted as defects)

- Create Transaction with zero split rows posts `{"transactions":[]}`; Update Transaction with nothing configured posts `{"transactions":[{}]}`. Neither is caught in the node before the request is sent.
- `listAllBudgetLimits` throws `NodeOperationError` without `itemIndex` (`Fireflyiii.node.ts:851`).
- BUG-01 (not in my claim list) reproduces on the wire: `triggerGroup` sends `POST /rule-groups/3/trigger body={"start":...,"end":...,"accounts":[...]}`, while `triggerRule` sends the same filters in the query string. Upstream `RuleGroup/TriggerRequest.php` reads the dates from the query string only, so the group variant's date range is ignored (read from source, not run).

### Suspicions (not verified; do not act on without a live test)

- That Firefly III routes `GET /api/v1/tags/` (trailing slash) to the tag list. Inferred from Laravel behaviour, not run.
- How the n8n editor and downstream nodes render or handle an item with `json: undefined`.
- That the published 1.1.0 tarball matches the local `dist/` build.
- That the upstream controller behaviour cited in C9 matches a running 6.4.0 instance (read from source at the tag, not executed).

---

## Reproduction

```
R=<repo>; W=<this directory>/r2-fable-work
NODE_PATH=$R/node_modules node $W/r2-fable-c1.js $R $W          # C1, C10
node $W/r2-fable-c18.js $W                                      # C2 (static), C18
NODE_PATH=$R/node_modules node $W/r2-fable-spec.js $R $W        # spec facts for C3, C7, C9, C10, C16, C17
NODE_PATH=$R/node_modules node $W/r2-fable-shown-vs-read.js $R $W  # C7, C9 (shown but never read)
NODE_PATH=$R/node_modules node $W/r2-fable-params.js $R $W      # C15 normalisation
NODE_PATH=$R/node_modules node $W/r2-fable-c14-editor.js $R $W  # C14
# E2E scenarios (need the core's module path and a scratch n8n home):
REPO=$R WORK=$W N8N_USER_FOLDER=$W/n8n-home N8N_ENCRYPTION_KEY=test \
N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS=false \
NODE_PATH="$R/node_modules/.pnpm/n8n-core@1.114.1_<hash>/node_modules" \
node $W/r2-fable-scenarios-a.js   # then -b, -c, -d
```

Saved outputs: `r2-fable-scenarios-a.out`, `-b.out`, `-c.out`, `-d.out`, `r2-fable-npm-pack.json` in the same directory.
