# n8n-nodes-fireflyiii v1.1.0: code quality, structure and correctness audit

Analyst lane: code quality, structure, correctness defects.
Repo: `<repo>` (branch `master`, clean tree, HEAD `12ba259 1.1.0`).
Date of audit: 2026-12-10.

## 0. Scope and method

- Read in full: every `.ts` file under `nodes/` (18 files, 6,902 lines), `Fireflyiii.node.json`, `package.json`, `tsconfig.json`, `.eslintrc.js`, `.eslintrc.prepublish.js`, `tslint.json`, `gulpfile.js`, `index.js`, `.npmignore`, `.gitignore`, `README.md`. CLAUDE.md and `.claude/docs/API_REQUEST_COMPARISON.md` were spot-checked for claims.
- `credentials/` was **not** read by any route. Lint and type-check were scoped to exclude it (see section C).
- Runtime behaviour was verified against the **installed** runtime, not from memory: `n8n-core@1.114.1` and `axios@1.12.0` and `qs@6.11.0` are present in `node_modules/.pnpm/` (they are what an n8n 1.114 host runs). `n8n-workflow@1.114.0` type definitions and `NodeHelpers.getNodeParameters` were used for SDK facts.
- API shape was verified against `.claude/docs/firefly-iii-6.4.0-v1.yaml` with a script (js-yaml from the pnpm store) that resolves `$ref`/`allOf` and compares, for all 89 operations, the HTTP method, path, query names and body keys the code sends against the spec.
- The node was transpiled into the scratchpad and its `description` was introspected programmatically (operations vs `execute()` branches, parameters shown vs read, duplicate parameter names). Saved-parameter normalisation was exercised by calling `NodeHelpers.getNodeParameters` exactly as the `Workflow` constructor does (`n8n-workflow/dist/cjs/workflow.js:98`).
- Scratch artifacts (all in `<scratch>/`): `opus-spec-check.js/.out` (spec diff per call site), `opus-analyze.js/.out` (ops/branches/params/collisions), `opus-params.js/.out` (parameter normalisation experiments incl. issue #15), `opus-dup.js` (duplication classifier), `opus-insight.js` (insight combinations), `opus-eslint-strict.txt` (lint with disabled rules re-enabled).

Abbreviations used below: `NODE` = `nodes/FireFlyIII/Fireflyiii.node.ts`; `CORE` = `node_modules/.pnpm/n8n-core@1.114.1_@opentelemetry+api@1.9.0_@opentelemetry+sdk-trace-base@1.30.1_@opentelemetry+api@1.9.0_/node_modules/n8n-core/dist`; `WF` = `node_modules/n8n-workflow/dist/cjs`; `SPEC` = `.claude/docs/firefly-iii-6.4.0-v1.yaml`.

### Executive summary

- 17 verified defects: **0 Critical, 2 High, 4 Medium, 11 Low**. Plus 9 unverified suspicions listed separately.
- The two High items: (1) "Trigger Rule Group" sends its date/account filters in the JSON body while the API defines them as query parameters (the sibling "Trigger Rule" does it correctly); (2) the node has no per-item error handling, so n8n's "On Error: Continue" setting passes the *input* items through as if they were results and routes them all to the success branch.
- Every operation in every dropdown has an `execute()` branch, and no branch is unreachable. Parameter objects are not mutated across items (n8n returns fresh copies). The query filter does not drop `false`/`0`. Export (CSV to binary) works. These were checked and are not defects.
- Issue #14 is valid: the node has 9 rule/rule-group operations, all read/test/trigger; none creates, updates or deletes a rule or group. README and CLAUDE.md claim "Full CRUD (14 operations)".
- Issue #15 is valid and structural: the number of splits is fixed at design time. n8n's parameter normaliser discards an expression placed on the `transactionsData` fixedCollection (or on a split's field collection) before `execute()` ever runs. Demonstrated, not inferred.
- Structure: one 1,691-line `execute()`; 74 of 89 operation branches are mechanical copies (50 GET, 7 POST, 6 PUT, 11 DELETE) that differ only in path and which of three shared collections they pass. The helper used everywhere is the deprecated `requestWithAuthentication`, with a `returnFullResponse: true` flag that this API silently ignores. That flag is a trap for the obvious refactor: moving to the non-deprecated `httpRequestWithAuthentication` would turn it on and change the output of every operation in every saved workflow.

---

## A. Defects

### A.1 Summary table

| ID | Sev | Conf | Location | One line |
|---|---|---|---|---|
| BUG-01 | High | Medium | `NODE:1249-1266` | Trigger Rule Group sends `start`/`end`/`accounts` in the body. The spec defines them as query parameters and the operation has no requestBody. |
| BUG-02 | High | High | `NODE:268-1953` | No try/catch, no `continueOnFail`. With On Error = Continue, n8n passes the input items through as output, and with "error output" they all leave by the success branch. |
| BUG-03 | Medium | High | `utils/ApiRequest.ts:67`, `NODE:521,599,716,786,947,1027,1104,1173,1266,1329` | 10 operations whose API reply is 204 output items with `json: undefined`. This also crashes n8n's error-output router. |
| BUG-04 | Medium | High | `NODE:469,476`; `actions/accounts/accounts.resource.ts:289-310` | The List Accounts balance date is a collection that is sent as an object, so the query becomes `date[date]=YYYY-MM-DD`. The filter never works. |
| BUG-05 | Medium | Medium | `NODE:926-939`; `actions/categories/categories.resource.ts:89-101` | Update Category always sends `notes: ""`. Renaming a category wipes its notes. |
| BUG-06 | Medium | High | `NODE:1003,1013,1025,1039` | The tag name/ID is interpolated into the URL path without encoding. `#`, `?` and `/` in tag names hit the wrong endpoint. |
| BUG-07 | Low | High | `NODE:446-461`; `accounts.resource.ts:229-230` | Account Get Attachments / Get Piggy Banks show Pagination Options but never send them. |
| BUG-08 | Low | High | `NODE:88-98` (call sites 321,1235,1255,1300,1318,1745,1834) | `parseCommaSeparatedFields` throws a TypeError when an "IDs" field evaluates to a number or an array. |
| BUG-09 | Low | Medium | `actions/budgets/budgets.resource.ts:249,362` | Auto Budget Period "Half Year" sends `half_year`. The spec enum is `half-year`. |
| BUG-10 | Low | High | `actions/general/general.resource.ts:121-123` | Search accounts sends type `loan`/`debt`/`mortgage`. The spec enum values are `Loan`/`Debt`/`Mortgage`. |
| BUG-11 | Low | High | `budgets.resource.ts:567,607,668`; `bills.resource.ts:400` | Four UI options do nothing: they are either never read or sent to endpoints that don't define them. |
| BUG-12 | Low | High | `general.resource.ts:206-252`; `NODE:325` | 12 of the 36 Insight × Group-By combinations offered don't exist in the API and return 404. |
| BUG-13 | Low | High | `utils/ApiRequest.ts:34`; `utils/ApiRequestV2.ts:29` | X-Trace-ID is always read from item 0, so per-item expressions are ignored. |
| BUG-14 | Low | High | `actions/recurrences/recurrences.resource.ts:423-436,537-543` | Create Recurrence has a field that can never be shown, and a "Source Account ID" field that is shown but ignored. |
| BUG-15 | Low | High | `NODE:486-494`; `actions/accounts/updateAccount.fields.ts:16-27` | On Create Account, the optional "Update Account Name" overrides the required Name. |
| BUG-16 | Low | High | `NODE:1006-1019`; `actions/tags/tags.resource.ts:68-81` | Update Tag forces a `tag` (rename) value on every update. The spec requires nothing. |
| BUG-17 | Low | Medium | `general.resource.ts:101`; `accounts.resource.ts:184`; `recurrences.resource.ts:97` | Three different `type` parameters share one name, so a stale value carries across resources and is sent. |

### A.2 Details

#### BUG-01: "Trigger Rule Group" puts its filters in the request body (High, confidence Medium)
- **Where:** `NODE:1249-1266`
  ```ts
  endpoint: `/rule-groups/${ruleGroupId}/trigger`,
  body: { ...dateRangeFilters, ...parsedAcconuts },
  ```
  Compare `NODE:1320-1327` (`triggerRule`), which correctly uses `query:`.
- **Wrong behaviour:** For POST `/v1/rule-groups/{id}/trigger` (operationId `fireRuleGroup`), the spec declares `start`, `end` and `accounts[]` as `in: query` and declares **no requestBody**. Confirmed by script: params = `X-Trace-Id@header, id@path, start@query, end@query, accounts[]@query`, `requestBody: false`. `SPEC` path at line 11690.
- **Trigger:** Trigger Rule Group with ID `3`, Date Range Filters start `2026-11-01`, end `2026-11-30`, Account IDs `1`.
  - Request sent: `POST /api/v1/rule-groups/3/trigger` with body `{"start":"2026-11-01","end":"2026-11-30","accounts":["1"]}` and no query string.
  - Spec-conformant request: `POST /api/v1/rule-groups/3/trigger?start=2026-11-01&end=2026-11-30&accounts[]=1`.
- **Impact:** If Firefly reads these with `query()` (as the spec states), it applies the rule group's actions with no date or account restriction, i.e. across the user's entire transaction history. Rule actions mutate transactions (category, budget, tags, description...). That is why the severity is High despite the uncertainty.
- **Confidence:** Medium. The spec mismatch is certain. Whether Firefly's server also reads JSON-body input for this request was not verifiable offline: Laravel's `input()`/`get()` would see body values, while `query()` would not.

#### BUG-02: No per-item error handling; "On Error: Continue" produces misleading output (High, confidence High)
- **Where:** the whole loop `NODE:268-1952`. `grep` finds 0 occurrences of `continueOnFail` and 0 of `pairedItem`, and there is no try/catch anywhere in `execute()`. The lint rule that would flag this is disabled in `.eslintrc.js` (and would not fire anyway; see C.2).
- **Wrong behaviour:** The first failing item aborts the node run. When the user sets node Settings → On Error:
  - **"Continue (regular output)":** the engine sets `nodeSuccessData = [executionData.data.main[0]]`, i.e. the original **input** items (`CORE/execution-engine/workflow-execute.js:1054-1059`). API results of items that already succeeded (created IDs etc.) are discarded, and the failing item carries no error.
  - **"Continue (using error output)":** in the throw path, `handleNodeErrorOutput` is only called on the success path (`workflow-execute.js:959`). The passed-through input items therefore all go to output 0 (**success**), and the error output is empty.
- **Trigger:** 10 input items → Create Transaction, with item 7 having an invalid account → items 1-6 are created in Firefly. The node output is the 10 original input items on the success branch, with no Firefly IDs. Downstream "mark as imported" logic runs for all 10. A re-run re-submits items 1-6; this is mitigated only by this node's default `error_if_duplicate_hash: true` (`actions/transactions/transactions.resource.ts:134-137`).
- **Evidence:** the engine code cited above. The plugin rule `n8n-nodes-base/node-execute-block-missing-continue-on-fail` is turned off at `.eslintrc.js:46`.
- **Confidence:** High (read from the installed engine).
- **Related, minor:**
  - `NodeOperationError` at `NODE:851` lacks `{ itemIndex: i }`.
  - API errors reach the user as `NodeApiError` without an item index, wrapped by `CORE/.../request-helper-functions.js:1017-1021`.
  - `pairedItem` is never set. The core back-fills it only because each input produces exactly one output (`workflow-execute.js:1460-1488`), so lineage works today by accident.

#### BUG-03: 204 responses become items with `json: undefined` (Medium, confidence High)
- **Where:** `utils/ApiRequest.ts:67` returns whatever `requestWithAuthentication` returns. For an empty body the core returns `undefined`: `CORE/execution-engine/node-execution-context/utils/request-helper-functions.js:536-537` (`else if (body === '') body = ... : undefined`).
- **Affected operations:** the spec lists 204 for these 10, and all of them push `{ json: response }`: deleteAccount (`NODE:521`), deleteBill (599), deleteBudget (716), deleteBudgetLimit (786), deleteCategory (947), deleteTag (1027), deleteTransaction (1104), deleteTransactionSplit (1173), triggerGroup (1266), triggerRule (1329).
- **Inconsistency:** three other deletes synthesise output instead: deletePiggyBank `{success:true,id}` (`NODE:1520`), deleteObjectGroup `{success:true,id}` (1609), deleteRecurrence `{success:true}` (1935, no id).
- **Trigger:** Delete Transaction ID `42` → output item `{ json: undefined, pairedItem: {item:0} }`. In a following node, `{{ $json.id }}` throws "Cannot read properties of undefined".
- **Worse with "Continue (using error output)":** `handleNodeErrorOutput` evaluates `item.json.error` for every item without `item.error` (`workflow-execute.js:1415-1419`). On a *successful* delete this throws a TypeError inside the engine's try (`workflow-execute.js:898` … `1002`). The node is marked failed and its input is passed through as in BUG-02.
- **Confidence:** High that `json` is `undefined` (engine code). Medium on exactly how each downstream consumer and the editor UI render it.

#### BUG-04: List Accounts "Account Balance Date" never applies (Medium, confidence High)
- **Where:** `NODE:469` `this.getNodeParameter('accountBalanceDate', i) as string`, sent as `date: accountBalanceDate` (`NODE:476`). The parameter is a **collection** `{ date: string }` (`accounts.resource.ts:289-310`).
- **Trigger:** Account Balance Date → Date = `2025-01-31`.
  - Query produced with the core's serializer (qs 6.11 `arrayFormat: 'indices'`, `request-helper-functions.js:76-81`; reproduced with that qs): `type=asset&date%5Bdate%5D=2025-01-31`, i.e. `date[date]=2025-01-31`.
  - Spec: `GET /v1/accounts` `date: string (date)`.
- **Wrong output:** Firefly receives a non-scalar `date`. The balance is not computed "on that day": the parameter is either ignored or rejected. The `as string` cast hid this from the compiler.
- **Fix (non-breaking):** send `accountBalanceDate.date` and keep the parameter name and type.
- **Confidence:** High (serialization reproduced; spec type is a scalar date).

#### BUG-05: Update Category clears the category's notes (Medium, confidence Medium)
- **Where:** `NODE:926-939`. `notes` is a top-level string with default `''` (`categories.resource.ts:89-101`) and is always included: `body: { name, notes }`.
- **Trigger:** Update Category 7, Name "Groceries", Notes left empty → `PUT /api/v1/categories/7 {"name":"Groceries","notes":""}`.
- **Wrong output:** the spec marks `notes` as nullable, so the request legitimately asks Firefly to set notes to empty. The user only intended a rename and loses existing notes.
- **Confidence:** Medium. The request content is certain (code). That Firefly deletes the note on an empty string is from knowledge of Firefly's update services, not verified here.

#### BUG-06: Tag name in the URL path is not encoded (Medium, confidence High)
- **Where:** `/tags/${tagNameId}` at `NODE:1003, 1013, 1025, 1039`. The spec explicitly allows the tag text itself (`/v1/tags/{tag}`: "Either the tag itself or the tag ID"), and the UI hint says so (`tags.resource.ts:65-66`).
- **Trigger and result** (WHATWG URL / axios `buildURL`, which drops `#…`; verified with Node `new URL()` and `axios/lib/helpers/buildURL.js`):
  - `#vacation` → path `/api/v1/tags/`. Get Tag hits the **list** endpoint and returns wrong data silently; Delete/Update hit a non-existent route.
  - `what?x=1` → path `/api/v1/tags/what` plus query `x=1`.
  - `a/b` → path `/api/v1/tags/a/b` (404 or wrong route).
- **Fix:** `encodeURIComponent` all path segments (IDs too, defensively). This is non-breaking.
- **Confidence:** High.

#### BUG-07: Accounts → Get Attachments / Get Piggy Banks ignore pagination (Low, confidence High)
- **Where:** the fields show `paginationOptions` for these operations (`accounts.resource.ts:229-230`), but `NODE:446-461` never reads it. The spec supports `limit`/`page` on both endpoints.
- **Trigger:** Page = 2 → `GET /accounts/5/attachments` with no query, so page 1 is always returned. A pagination loop never advances.
- **Confidence:** High (introspection script: "shown-but-unread=[paginationOptions]").

#### BUG-08: comma-separated ID helper crashes on non-string input (Low, confidence High)
- **Where:** `NODE:88-98` (`value.split(',')` at :93). The `as string` casts at the call sites hide it:
  - Insights `accounts/categories/tags/bills/budgets` (`NODE:312-321`)
  - Test/Trigger rule and rule-group `accounts` (`NODE:1232-1235, 1252-1255, 1297-1300, 1315-1318`)
  - Recurrence `tags` (`NODE:1745, 1834`)
- **Trigger:** Account IDs = `{{ $json.accountIds }}` where the value is `[1,2]`, or `{{ 5 }}`. n8n does not coerce string parameters: `validateValueAgainstSchema` only acts when `validateType` is set (`CORE/.../utils/validate-value-against-schema.js`). Result: `TypeError: value.split is not a function` and the run aborts (see BUG-02).
- **Also:** trailing commas produce empty IDs (`"1,2,"` → `accounts[2]=`).
- **Confidence:** High.

#### BUG-09: Auto Budget Period "Half Year" sends `half_year` (Low, confidence Medium)
- **Where:** `budgets.resource.ts:249` (create) and `:362` (update): `value: 'half_year'`.
- **Spec:** `AutoBudgetPeriod` enum is `daily|weekly|monthly|quarterly|"half-year"|yearly|null` (`SPEC:24753-24766`). Bills in this same node correctly use `half-year` (`bills.resource.ts:163,337`). The budgets design note (`.claude/tasks/DESIGN_BUDGETS_ENDPOINT.md:49`) lists `half_year` without citing a source.
- **Trigger:** Create Budget, Auto Budget Period = Half Year → `{"auto_budget_period":"half_year"}`. This is invalid per spec, so expect a 422.
- **Confidence:** Medium. The spec mismatch is certain. Firefly's server-side validation list was not checked, and Firefly is internally inconsistent about this spelling elsewhere.

#### BUG-10: Search → Accounts type values `loan`/`debt`/`mortgage` are not spec values (Low, confidence High for the mismatch)
- **Where:** `general.resource.ts:121-123`.
- **Spec:** `GET /v1/search/accounts` `type` enum `…|Loan|Debt|Mortgage` (capitalised; also `Default account`, `Asset account`, etc.). List Accounts in the same node uses the correct `Loan`/`Debt`/`Mortgage` (`accounts.resource.ts:143,150,151`, fixed in PR #13).
- **Trigger:** Search accounts with Account Type = Loan → `type=loan`.
- **Expected effect:** the filter is not honoured; from memory Firefly maps unknown types to "all", but that was not verified.

#### BUG-11: Four options with no effect (Low, confidence High)
| Option shown | Code | Spec |
|---|---|---|
| Budgets → List Budget Limits → Pagination (`budgets.resource.ts:607`) | never read (`NODE:719-730`) | `/budgets/{id}/limits` has no `limit`/`page` |
| Budgets → Get Limit Transactions → Date Range (`budgets.resource.ts:567`) | sent as `start`/`end` (`NODE:833-843`) | endpoint defines only `limit`, `page`, `type` |
| Budgets → Transactions Without Budget → Transaction Type (`budgets.resource.ts:668`) | sent as `type` (`NODE:872-881`) | endpoint defines no `type` |
| Bills → Get Rules → Pagination (`bills.resource.ts:400`) | sent (`NODE:624-630`) | `/bills/{id}/rules` defines no query params |

Users set filters that silently do nothing. Removing the options from the UI is non-breaking for execution, but saved values become hidden.

#### BUG-12: Insights offers 12 non-existent endpoints (Low, confidence High)
- **Where:** Insight `expense|income|transfer` × Group By 12 values (`general.resource.ts:206-210, 239-252`) → `/insight/${insight}/${groupBy}` (`NODE:325`).
- **Spec has 24 of the 36:** missing are `expense/revenue`, `income/expense`, `income/{budget,no-budget,bill,no-bill}`, `transfer/{expense,revenue,budget,no-budget,bill,no-bill}` (script `opus-insight.js`).
- **Trigger:** Income + Bill → `GET /insight/income/bill` → 404.
- A notice says "Some Group by options doesn't work"; `displayOptions` could hide invalid pairs instead.

#### BUG-13: X-Trace-ID is read from item 0 for every request (Low, confidence High)
- **Where:** `this.getNodeParameter('xTraceId', 0, '')` at `utils/ApiRequest.ts:34` and `utils/ApiRequestV2.ts:29`.
- **Trigger:** X-Trace-ID = `{{ $json.uuid }}` with 3 items → all 3 requests carry item 0's UUID. Debug traces are wrong for items 1..n.

#### BUG-14: Dead fields in Create Recurrence (Low, confidence High)
- `transactions.transaction.id` (`recurrences.resource.ts:423-436`) sits inside the **create-only** fixedCollection with `displayOptions.show['/operation'] = ['updateRecurrence']`, so it can never be shown.
- `transactionDetails.source_id` (`recurrences.resource.ts:537-543`) is shown, but the create branch reads only the top-level `txn.source_id` (`NODE:1754`). A value entered there is silently ignored.

#### BUG-15: Create Account: the optional name overrides the required one (Low, confidence High)
- `accountFields` is shown for create **and** update (`updateAccount.fields.ts:16`) and contains `name` ("Update Account Name … Use only when updating"). Create spreads it last: `{ name, type, ...accountFields }` (`NODE:489-493`).
- **Trigger:** Name = "Checking", Account Fields → Update Account Name = "X" → account created as "X".

#### BUG-16: Update Tag cannot update description/date without restating the tag (Low, confidence High)
- `name` is `required: true` for `updateTag` (`tags.resource.ts:68-81`) and always sent as `tag` (`NODE:1014-1017`). The spec's `TagModelUpdate` has no required fields (`SPEC:23010`).
- If the value is an expression that resolves to `""`, the request is `{"tag":""}`.

#### BUG-17: The `type` parameter-name collision carries stale values across resources (Low, confidence Medium)
- Three top-level `type` parameters with disjoint option sets:
  - general/searchAll (`general.resource.ts:101`)
  - accounts/createAccount (`accounts.resource.ts:184`)
  - recurrences/createRecurrence (`recurrences.resource.ts:97`)
- Normalising `{resource:'recurrences', operation:'createRecurrence', type:'expense'}` through `NodeHelpers.getNodeParameters` keeps `type: "expense"` (`opus-params.out`). If a user switches a node from Accounts→Create (type Expense) to Recurrences→Create, `POST /recurrences` is sent with `type: "expense"`.
- Whether the editor visibly flags the invalid value was not verified.

### A.3 Checked and found NOT defective (for the re-checker)

- **Dropdown vs execute():** all 89 operations across 13 resources have a branch. There are no unreachable branches and no parameter is read that isn't defined for its operation (`opus-analyze.out`).
- **Return value of the request helper:** `requestWithAuthentication` takes `IRequestOptions` (`WF/interfaces.d.ts:519-523`, `@deprecated Use .httpRequestWithAuthentication`). The OAuth2 path goes through `requestOAuth2` → `helpers.request` → `proxyRequestToAxios`, which honours only `resolveWithFullResponse` (`request-helper-functions.js:540-546`).
  - The `returnFullResponse: true` at `utils/ApiRequest.ts:58` (an `IHttpRequestOptions` field, `WF/interfaces.d.ts:308`) is therefore ignored. Users receive the **parsed JSON body**.
  - `.claude/docs/API_REQUEST_COMPARISON.md:110,171-172` states the opposite (that ApiRequest returns `{statusCode, headers, body}` and V2 returns the body only); that document is wrong.
- **List responses** are pushed as **one item per API call** (`{data:[…], meta:{pagination}, links}`), consistently across all 50 GET operations. There is no per-record splitting and no "Return All". This is a design/convention issue (n8n expects one item per record), not a correctness bug. Changing it is breaking (see B.6).
- **GET bodies:** the helper sets `body: null` for GET/HEAD/DELETE (`ApiRequest.ts:48`). The core's `removeEmptyBody` deletes it for GET/HEAD/OPTIONS (`request-helper-functions.js:676-681`), so GETs send no body. DELETEs are not in that list, so axios serialises `null` with the forced JSON content type and sends the literal body `null` (`axios/lib/defaults/index.js` transformRequest). This is harmless in practice; tidy it up during the transport rewrite.
- **Query filter** `value != null && value !== ''` keeps `false` and `0` (reproduced: `{a:false,b:0,c:'',d:null}` → `a=false&b=0`). Arrays serialise as `accounts[0]=1&accounts[1]=2`, which PHP reads like `accounts[]`.
- **Mutation of `getNodeParameter` results** (`transactionFields.tags = …` at `NODE:65`, `updateFields.amount_min = …` at `NODE:579-584`) does not leak across items. `Expression.getParameterValue` builds new arrays/objects on every call (`WF/expression.js`, `getParameterValue`).
- **Per-item indexes:** every `getNodeParameter` in `execute()` uses `i`; the only index-0 read is BUG-13. There is no module-level state.
- **Export** (`NODE:332-377` via `ApiRequestV2`): the options merge `{encoding:null, resolveWithFullResponse:true}`, so the core returns `{body: Buffer, headers, statusCode}`. `prepareBinaryData(Buffer, name)` works and the CSV lands in `binary.data` with `json: {}`. `accounts` is correctly sent as a comma string (the spec types it as `string` here).
- **Bodies of the remaining 78 call sites** match spec property names and types, except where listed above or in A.4 (see `opus-spec-check.out`).

### A.4 Unverified suspicions (not counted as defects)

1. **Piggy bank account items.** Create sends `accounts:[{account_id, name, current_amount}]` (`NODE:1370-1385`). The spec's `PiggyBankAccountStore` requires `id` (no `account_id`). `PiggyBankAccountUpdate` has `account_id` but `required: [id]` (`SPEC:21518` ff.). The spec is self-inconsistent, and `PiggyBankStore.required` also lists `account_id`, which is not among its properties. The real server may well expect `accounts.*.account_id`.
2. **Piggy bank currency.** The node sends `transaction_currency_code` / `transaction_currency_id` (`NODE:1395-1401, 1479-1486`). The spec's PiggyBankStore has no currency fields and PiggyBankUpdate has read-only `currency_id`/`currency_code`. These may be silently ignored.
3. **Spec-required `name` on updates.** `AccountUpdate` requires `name` and `type` (though `type` is not a property), and `BillUpdate`/`BudgetUpdate` require `name` (`SPEC:19413, 20213, 20493`). The node allows partial updates without them. Firefly probably accepts partial updates; per the spec it should not.
4. **`repeat_until`.** `RecurrenceStore` lists it as required (nullable) (`SPEC:21835`). The node omits the key when it is unset (`NODE:1785`, `undefined` is dropped by JSON).
5. **`preinstall: "npx only-allow pnpm"`** ships in the published `package.json`. If n8n's community-package installer runs `npm install` with scripts enabled, this may abort or slow the install (`npx` downloads `only-allow`). It depends on n8n's install flags and on only-allow's "installed as dependency" detection, neither of which was verified.
6. **Export filename.** `/filename=(.+)/` (`NODE:363`) keeps surrounding quotes or trailing `; filename*=` parts if Firefly ever sends them.
7. **Server-side effect** of BUG-01, BUG-05, BUG-09 and BUG-10 (see each entry).
8. **Editor rendering** of `json: undefined` items (BUG-03).
9. **Default `apply_rules: true`.** `transactionSettings` defaults to `{error_if_duplicate_hash:true, apply_rules:true}` (`transactions.resource.ts:134-137`) while the sub-option's own default is `false` (:156). Every update therefore re-applies rules unless the user removes the option. Whether that differs from Firefly's own default was not verified. `error_if_duplicate_hash` is also sent on PUT, where `TransactionUpdate` doesn't define it.

### A.5 GitHub issue #14: "a rule cannot be created or modified"

- **What exists:** 9 operations (`actions/rules/rulesAndGroups.resource.ts:16-73`, branches `NODE:1181-1330`).
  - Rule groups: `listGroups`, `getGroup`, `listGroupRules`, `testGroup`, `triggerGroup`.
  - Rules: `listRules`, `getRule`, `testRule`, `triggerRule`.
- **What doesn't exist:** create, update or delete for either rules or rule groups. The spec has all six (`POST /v1/rules` storeRule, `PUT|DELETE /v1/rules/{id}`, `POST /v1/rule-groups` storeRuleGroup, `PUT|DELETE /v1/rule-groups/{id}`).
- **Claims contradicted:** README ("/api/v1/rules (14 operations): Full CRUD for rules and rule groups") and CLAUDE.md:89. The issue is valid. It is a missing feature, mis-documented, not a broken operation.
- **Do the existing operations work?**
  - The 4 list/get operations and the two test operations match the spec.
  - `triggerRule` matches the spec.
  - `triggerGroup` is BUG-01.
  - `getRule`/`testRule`/`triggerRule` read a parameter named `ruleGroupId` labelled "Rule/Group ID" (`rulesAndGroups.resource.ts:80-100`). This is confusing but functional.
- **Implementing CRUD** needs nested `triggers[]`/`actions[]` arrays. Given issue #15, offer a JSON-input mode next to a fixedCollection (see A.6).

### A.6 GitHub issue #15: variable-length split transactions

- **How the body is built today** (`handleTransaction`, `NODE:48-86`): `transactionsData.transaction[]` → each entry's `transactionFields` collection object, with `tags` split on commas → `{...transactionSettings, transactions: [...]}`.
  - The number of entries equals the number of "Transaction Data" rows the user added in the editor.
  - Each field value inside a row can be an expression, evaluated per input item.
- **Can an expression feed the array? No.** Demonstrated by running saved parameters through `NodeHelpers.getNodeParameters` with the same arguments the `Workflow` constructor uses (`WF/workflow.js:98`); see `opus-params.out`:
  - `transactionsData: "={{ $json.splits }}"` → normalised to `transactionsData: {}`, so the expression is dropped.
  - `transactionsData: { transaction: [{ transactionFields: "={{ $json.split }}" }] }` → `transactionFields: {}`, so the expression is dropped (collection branch at `WF/node-helpers.js:547`).
  - `transactionsData: { transaction: "={{ $json.splits }}" }` (possible only via hand-edited JSON) → **19 empty splits**, one per character of the expression string (`WF/node-helpers.js:672-677` iterates the string).
- **Conclusion:** the split count is fixed at design time. Pre-creating N rows and mapping `{{$json.splits[k]…}}` sends empty rows whenever fewer than N splits exist. The issue is valid; the only workaround today is the HTTP Request node with this credential.
- **Non-breaking fix:** add `splitsInputMode: 'fields' | 'json'` (default `fields`) plus a `json`-type `splitsJson` parameter, and build `transactions` from it when the mode is `json`. Old workflows keep `transactionsData` untouched. The same pattern serves rule triggers/actions (#14) and recurrence repetitions/transactions.

---

## B. Structural quality

### B.1 Size and shape
| Metric | Value |
|---|---|
| TS lines under `nodes/` | 6,902 in 18 files |
| `Fireflyiii.node.ts` | 1,955 lines; `description` 163 lines; `execute()` **1,691 lines**: one `for` loop with an if/else chain over 13 resources and 89 operation branches |
| API call sites | 87 `fireflyApiRequest.call` (86 inline + 1 in `handleTransaction`, used by 2 ops) + 1 `fireflyApiRequestV2.call` = 89 operations |
| Methods | GET 55, POST 11, PUT 9, DELETE 11 (+ 2 via `handleTransaction`, 1 via V2) |
| Top-level `properties` | 126 |
| `as` casts in `NODE` | 210 |
| Explicit `any` | 7 (`ApiRequest.ts:26`, `ApiRequestV2.ts:17,21`, `NODE:1724,1737,1810,1825`) |

### B.2 Duplication (quantified)
- **execute() branches** (`opus-dup.js`): **74 of 89 (83%) are mechanical.** They read an ID, optionally `paginationOptions`/`dateRangeFilters`/a type filter, make one call and push the body. Breakdown: 50 GET, 7 POST, 6 PUT, 11 DELETE. Only 15 contain real logic: getInsights, exportData, runCronJobs, updateBill, listAllBudgetLimits, create/updateTransaction, test/triggerGroup, test/triggerRule, create/updatePiggyBank, create/updateRecurrence.
- **Repeated reads:** `getNodeParameter('paginationOptions', …)` 32×; `'dateRangeFilters'` 18×; `returnData.push({ json: response })` 85×.
- **Repeated field definitions:**
  - `paginationOptions` collection defined **12×**, near-identical: `minValue` is missing on Page in categories/tags, and the display name is "Options" in piggy banks.
  - `dateRangeFilters` 8×.
  - Create/update pairs duplicated wholesale: `transactionsData` 2×, recurrence `repetitions` 2×, recurrence `transactions` 2×, bills `billFields`/`updateFields`, budgets `budgetFields`/`updateFields`, piggy bank create vs update fields.
- **Duplicated logic:**
  - Piggy bank account mapping (`NODE:1370-1385` ≡ `1447-1463`).
  - Recurrence repetition and transaction mapping (`NODE:1724-1768` vs `1810-1891`).
  - The accounts parse appears 4× (with the typo `parsedAcconuts` 4×).
  - Both request helpers re-implement credentials lookup, trace header and query filtering.

### B.3 Type safety
- `getNodeParameter(...) as string` is used on values that aren't strings:
  - `accountBalanceDate` (a collection): this hid BUG-04.
  - `accounts` with fallback `['']` but cast to `string` (`NODE:313,1232,1252,1297,1315`).
  - "IDs" strings that may be arrays or numbers at runtime: BUG-08.
- Helpers return `Promise<any>`. Recurrence builders use `any[]` and index untyped `rep.*`/`txn.*`.
- `fireflyApiRequest` claims to support `ILoadOptionsFunctions` but calls `getNodeParameter('xTraceId', 0, '')`, an execute-context signature. There are no load-options methods, so this is dead typing.
- `strict`/`noImplicitAny` are on, but `useUnknownInCatchVariables: false`. Casts, not types, carry the contract with the UI definitions; nothing ties a field's `name` to the string literal read in `execute()`.

### B.4 Naming consistency
- **ID parameters:** `accountId`, `billId`, `budgetId`, `categoryId`, `tagNameId`, `transactionId` (also used for **journal** IDs in 3 ops), `ruleGroupId` (also used for **rule** IDs in 3 ops), `piggyBankId`, `objectGroupId`, `availableBudgetId`, `recurrenceId`.
- **"Optional fields" collections, 13 names for one concept:** `accountFields`, `billFields`, `budgetFields`, `budgetLimitFields`, `extraOptions`, `additionalFields`, `additionalOptions`, `updateFields`, `updateLimitFields`, `recurrenceSettings`, `transactionSettings`, `testLimits`, `filters`.
- **Type filter:** `transactionsType` (accounts), `transactionType` (budgets), `filters.type` + `filters.customType` (transactions).
- **Operation values:** `getTransactions` (accounts/bills/budgets) vs `getTransactionsByCategory`/`getTransactionsByTag`; `getEvents` (piggy banks) vs `getPiggyBankEvents` (transactions); `listGroups`/`getGroup` vs `listRules`/`getRule`.
- **Field casing:** bills/budgets/recurrences use API snake_case names (`amount_min`, `repeat_freq`, `first_date`); piggy banks use camelCase and remap (`targetAmount`, `startDate`, `currencyCode`, `objectGroupId`).
- **Copy-paste text:** Group By's description is "The type of transaction" (`general.resource.ts:254`); the notice description is "No description" (`transactions.resource.ts:96`).
- **Resource display names** mix "General" with "… API". The subtitle renders raw values ("listAccounts: accounts").

### B.5 Dead code and leftovers
- `utils/ApiRequestV2.ts`: used once (export). It is misnamed (it also calls `/api/v1`); CLAUDE.md:58 calls it an "API v2 request handler".
- In `ApiRequest.ts`: unused `uri` and `headers` options; a `body` assigned twice (:48 and :62-64); an unreachable `if (!credentials) throw new Error(...)` (`getCredentials` throws itself); `returnFullResponse` (no-op, see A.3).
- Commented-out `console.log`s at `NODE:356-358`; leftover comments ("Change to return a single object" :54, "New operation" `general.resource.ts:22`, "Only this?" `accounts.resource.ts:298`).
- Notice parameters named `Tip` (×3) and `Info`. Harmless (notices hold no data) but unconventional.
- The two dead recurrence fields (BUG-14); `budgetLimitFields`/`updateLimitFields` naming; `default: undefined` on a number option (`recurrences.resource.ts:208`).
- Repo leftovers: empty `index.js` (still `main`), `tslint.json` (TSLint is deprecated, not installed and not run), `README_TEMPLATE.md` (starter), unused `fireflyiii.png` (93 KB, 1363×2022; the node uses the SVG), committed `.serena/`.

### B.6 Parameter-name collisions (n8n semantics)

n8n allows several properties with one `name` if their `displayOptions` are mutually exclusive. `getNodeParameters` tracks `duplicateParameterNames` and resolves to the displayed one (`WF/node-helpers.js:516-562`), and `validateValueAgainstSchema` does the same at runtime. The node relies on this heavily:

- **Identical shape, low risk:** `paginationOptions` 12×, `accounts` 3×, `name` 6×, `start`/`end` 2×, `date` 2×, `title` 2×, `Tip` 3×.
- **Different defaults or required flags:**
  - `dateRangeFilters` 8×: general/getInsights uses default `{start:'',end:''}` and `required:true`; rules uses `required:true`, which is meaningless on a collection.
  - `transactionsData` 2×: create default `{}`, update default `{transaction:[{}]}`.
  - `repetitions` and `transactions` 2× each.
- **Different sub-option sets:** `updateFields` 4× (bills, budgets, piggy banks, object groups). Shared keys (`name`, `notes`, `active`, `order`) carry over when a node is switched between resources; others are dropped by normalisation.
- **Different option sets, the risky one:** `type` 3×, see BUG-17.

All of these names are now persisted in users' workflows, so **renaming any of them is breaking**.

### B.7 Proposed target structure

```
nodes/FireFlyIII/
  Fireflyiii.node.ts          // assembles description; execute(): per-item loop, try/catch +
                              // continueOnFail + pairedItem, delegates to router
  transport/request.ts        // ONE helper on httpRequestWithAuthentication:
                              //  - encodeURIComponent on every path segment
                              //  - per-item X-Trace-Id (itemIndex parameter)
                              //  - body only for POST/PUT; explicit 204 → {} (or documented shape)
                              //  - binary mode for export (encoding/arraybuffer, returnFullResponse
                              //    only inside this branch)
                              //  - NO returnFullResponse for JSON calls (keeps today's output)
  shared/fields.ts            // factories: idField(), paginationOptions(resource, ops),
                              // dateRangeFilters(resource, ops, {required}) – emit byte-identical
                              // name/type/default to today's definitions
  shared/parse.ts             // toIdList(string|number|array), splitTags(), toDate()
  actions/router.ts           // resource → operation → handler; unknown → NodeOperationError
  actions/<resource>/index.ts // operations + fields (unchanged names/values) + handler map
  actions/<resource>/endpoints.ts
                              // table for the 74 mechanical ops, e.g.
                              // getBill: { method:'GET', path:p=>`/bills/${p.billId}`,
                              //            query:['paginationOptions','dateRangeFilters'] }
  actions/<resource>/<op>.ts  // only the 15 custom handlers
test/
  description.snapshot.test.ts // freezes every property name/type/default/option value
  <resource>.test.ts           // mocked helpers; assert method/url/qs/body per op, and
                               // validate request shapes against the OpenAPI YAML
```

The declarative/`routing` style would remove even more code, but it cannot coexist with a programmatic `execute()` in one node version, and it changes output handling. Keep it as a candidate for a v2 rewrite, not for v1.

### B.8 Refactor safety for existing saved workflows

| Change | Breaking? | Notes |
|---|---|---|
| Split `execute()` into router/handlers/table; shared field factories that emit identical properties | **Safe** | Guard it with a snapshot test of `description.properties`. |
| Per-item try/catch with `continueOnFail()` returning `{json:{error}, pairedItem}`; explicit `pairedItem`; `NodeOperationError({itemIndex})` | **Safe** (behaviour changes only for users who enabled continue-on-fail, and it changes for the better) | Fixes BUG-02. |
| Migrate to `httpRequestWithAuthentication` | **Safe only if** `returnFullResponse` is dropped and 204 handling is defined | Keeping `returnFullResponse:true` would wrap every response in `{body,headers,statusCode,…}`, breaking every workflow. |
| URL-encode path segments; per-item trace id; read `accountBalanceDate.date`; send category `notes` only if non-empty; send triggerGroup filters as query; accept both `half_year` and `half-year` | **Safe** (bug fixes; parameter names and values unchanged) | BUG-01/04/05/06/09/13. |
| Replace `json: undefined` for 204s with `{}` or `{success:true,id}` | Low risk | Today's value is unusable anyway; document it in the changelog. |
| Fix option *values* (`loan`→`Loan`, `half_year`→`half-year`) | **Breaking for stored values** unless execute maps old→new | Map old values in code; then changing the option value is safe. |
| Alphabetise dropdowns (lint) | Safe | Only `name` order changes; values unchanged. |
| Add operations or fields (rules CRUD, JSON split mode, Return All) | Safe if additive with defaults that keep old behaviour | |
| Rename any parameter (`ruleGroupId`→`ruleId`, `transactionsType`, unify `*Fields` collections, split `rulesAndGroups` resource) | **Breaking** | Needs node versioning. |
| Emit one item per record or unwrap `data` | **Breaking** | Every downstream `$json.data[…]` expression breaks. Do it in v2 only. |
| Change a parameter's *type* (e.g. `accountBalanceDate` collection→string) | **Breaking** | Fix by reading `.date` instead. |

To version safely, change to `version: [1, 2]` with `defaultVersion: 2`, gate v2-only fields with `displayOptions.show['@version']`, and keep v1 behaviour byte-for-byte for existing nodes.

### B.9 Top 5 structural recommendations
1. **Add per-item error isolation now:** try/catch per item, `continueOnFail`, `pairedItem`, `itemIndex` on errors. It is the highest-value, non-breaking change (BUG-02/03).
2. **One transport helper** on `httpRequestWithAuthentication`. It should encode path segments, take a per-item trace id, handle bodies only for POST/PUT, give 204s an explicit shape, and keep a dedicated binary branch for export. Delete `ApiRequestV2.ts`, and do **not** carry over `returnFullResponse` for JSON calls.
3. **Make the 74 mechanical operations table-driven** behind a router, with resource modules owning their 15 custom handlers. Freeze the UI contract with a snapshot test so no persisted name or value can drift.
4. **Introduce node versioning before any behaviour or shape change.** v2 is where to split list results into items, add Return All with auto-pagination, unify parameter naming, and fix the `type`/ID naming; v1 stays frozen.
5. **Add tests and CI.** Handler tests with mocked helpers that assert method/URL/query/body, validated automatically against the bundled OpenAPI YAML (that would have caught BUG-01/04/09/10/11/12). Run lint, tsc and tests on every PR.

---

## C. Project hygiene

### C.1 Lint and type-check (actual output)
- **Lint:** `pnpm exec eslint nodes package.json` → **exit 0, no output**. This is `pnpm lint` minus `credentials/`, which I excluded to honour the access restriction.
- **Type-check:** `tsc` (5.9.3) with a scratch tsconfig that `extends` the repo's and includes only `nodes/**` + `package.json`, with `incremental:false`/`noEmit` → **exit 0, no output**.
  - Note: the repo's tsconfig has `incremental: true`, so plain `tsc --noEmit -p .` would write a `.tsbuildinfo`; and `-p .` would also compile `credentials/`. Hence the scoped config.
- **Prettier:** `pnpm exec prettier --check nodes` → 5 files not formatted: `about.resource.ts`, `accounts.resource.ts`, `updateAccount.fields.ts`, `general.resource.ts`, `Fireflyiii.node.json` (these files mix tabs and spaces). Prettier is not enforced by any script.

### C.2 ESLint configuration and what it hides
- `.eslintrc.js` disables, for nodes:
  - `node-execute-block-missing-continue-on-fail`
  - `node-resource-description-filename-against-convention`
  - `node-param-fixed-collection-type-unsorted-items`
  
  and, for credentials, the two documentation-URL rules.
- 13 file-level `eslint-disable` comments turn off `node-param-options-type-unsorted-items` in 12 files, plus `node-param-collection-type-unsorted-items` in one.
- **Re-enabling everything and ignoring inline disables** gives 26 problems, all ordering rules (24 options-unsorted, 1 collection-unsorted, 1 fixedCollection-unsorted; `opus-eslint-strict.txt`). 25 of them are autofixable and value-safe.
- **The continue-on-fail rule would not fire even if enabled.** It only recognises an `execute()` whose body is exactly one `for` statement (`eslint-plugin-n8n-nodes-base/dist/lib/rules/node-execute-block-missing-continue-on-fail.js:65-70`), and this `execute()` has four statements. The lint gate therefore gives no protection on error handling. Do not read "lint passes" as "n8n-compliant".
- `.eslintrc.prepublish.js` only re-enables `community-package-json-name-still-default`.

### C.3 package.json
| Item | Finding |
|---|---|
| Metadata | `author` `{name:"JK", email:"test@test.com"}` (placeholder), `homepage: ""`. The only keyword is `n8n-community-node-package`, so the package is not discoverable as "firefly". |
| `main: "index.js"` | Points at an empty 0-byte file, which is shipped. |
| `files: ["dist"]` | Correct intent, but `dist` also ships `dist/tsconfig.tsbuildinfo` (56 KB), `dist/package.json` (emitted because tsconfig `include`s `package.json`), all `.d.ts` and `.js.map`, and the unused 93 KB PNG. Verified with `npm pack --dry-run --ignore-scripts`: 66 files, 146 KB packed, 539 KB unpacked. A root `.npmignore` cannot remove files whitelisted by `files`. |
| `preinstall: "npx only-allow pnpm"` | A dev-workflow guard published to consumers. See A.4-5; remove it from the published manifest (n8n's current starter does not ship it). |
| `engines` | `pnpm >=9.1` is published to npm consumers (n8n installs with npm), so npm prints an engine warning. `node >=18.10` is fine. |
| Scripts | `start` hard-codes a `docker restart n8n-dev`; `prepublishOnly` = build + lint, with **no tests** (none exist); no `typecheck` script; `format` is not enforced. |
| Dependencies | `n8n-workflow: "*"` as both dev and peer dependency. `*` is the starter's convention for the peer dependency; the devDependency should be pinned. `@typescript-eslint/parser ^7` with `eslint ^8` (EOL). `gulp ^4` only to copy icons. |

### C.4 Other config files
- **`tsconfig.json`:** `strict` on, but `useUnknownInCatchVariables:false`. `include` covers `package.json` (emitted into dist). `incremental:true` writes the tsbuildinfo into `dist`, which is then published. The trailing commas are tolerated by tsc.
- **`tslint.json`:** dead (TSLint is deprecated and not a dependency or script). Its rules (`no-any`, `switch-default`, …) give a false impression of enforcement.
- **`gulpfile.js`:** the starter's icon copier. The first stream is not returned or awaited, which is harmless in practice. It copies both PNG and SVG.
- **`.npmignore`:** only `.DS_Store`, `*.tsbuildinfo`. Ineffective given `files` (see above).
- **`index.js`:** empty.
- **Codex `Fireflyiii.node.json`:** `"node": "n8n-nodes-base.Fireflyiii"` is a wrong identifier for a community node (it should be `n8n-nodes-fireflyiii.fireflyiii`). This is cosmetic: n8n's loader reads only categories, subcategories, alias and resources (`CORE/nodes-loader/directory-loader.js:220-231`). The category is valid. `primaryDocumentation` points to the general Firefly docs, not to node docs.
- **Icons:** `fireflyiii.svg` (1.7 KB, from SVG Repo) is the one used. `fireflyiii.png` (93 KB) is unused but copied and published.
- **Tests and CI:** none. There is no test runner, no test file and no `.github/` directory.

### C.5 Documentation accuracy
README.md versus the code:

| Claim | Reality |
|---|---|
| Rules: "14 operations, Full CRUD for rules and rule groups" | 9 operations; no create, update or delete (issue #14) |
| Transactions: 6 operations | 10 |
| Accounts: 6 operations | 8 |
| Tags: "7 operations … transactions and attachments" | 6; no attachments |
| Search: "across all resources" | transactions and accounts only |
| "83+ operations across 14 API resources" | 89 operations across 13 resources (dropdown) |
| Configuration: "Create a new API token. Copy the token and paste it" | The node's only credential is OAuth2 with PKCE (client ID/secret plus the authorize/token URLs, per CLAUDE.md). The instructions describe a different auth model. |
| License link `[LICENSE](LICENSE)` | The file is `LICENSE.md`, so the link is broken |

CLAUDE.md is stale in the same ways (counts at :78-91; "Budgets … spent amounts" has no such operation; "current branch v1.0 with uncommitted changes" and "v0.1.2" are outdated; `ApiRequestV2` is called an "API v2 request handler"). `.claude/docs/API_REQUEST_COMPARISON.md` has the response-shape behaviour of the two helpers backwards (A.3).

---

## Appendix: notes for the other two lanes (tripped over; not investigated in depth)

**n8n best practice / architecture**
- Uses deprecated `helpers.requestWithAuthentication` (`WF/interfaces.d.ts:519-523`).
- No `usableAsTool`. No "Return All"/auto-pagination (`requestWithAuthenticationPaginated` exists in the SDK).
- List results are not split into items. There is no node versioning (`version: 1`).
- `inputs/outputs: ['main']` strings rather than `NodeConnectionTypes.Main`.
- The Cron **CLI token is a plain node parameter** (`about.resource.ts:43-57`), so it is stored in workflow JSON and sent in the URL path. It belongs in a credential.
- X-Trace-ID is exposed on every operation.
- The subtitle shows raw values.

**API coverage**
- Missing resources: rules and rule-group CRUD (6 endpoints), attachments, currencies, links, webhooks, preferences, summary, charts, autocomplete, configuration.
- `type` filters the API supports but the node doesn't expose on bills/categories/tags/budget-limit transaction lists. Insights' `/insight/expense/expense` is offered.
- Missing options: `interest_period` lacks `weekly` and `half-year`; List Accounts types lack `Cash account`, `Asset account`, `Expense account`, `Revenue account`; transaction type filters in budgets are a 4-value subset; `getAccount`/`getBill`/`getCategory` support `start`/`end`/`date`, which are not exposed.
- Piggy bank `current_amount`/`active` and transaction-split fields beyond the 26 exposed (e.g. `interest_date`, `book_date`, `sepa_*`) are not available.
