# n8n-nodes-fireflyiii 1.1.0: audit report

Date: 2026-12-10. Repo state: `master` at `12ba259` (1.1.0), clean tree.
Supporting evidence, with `file:line` for every finding, is in `evidence/` next to this file.

## 1. Verdict

The node works for the common paths and maps the Firefly III API more faithfully than its age suggests. All 86 fixed endpoints it calls exist, the three dynamic operations hit real endpoints except for 12 invalid Insights combinations, and nothing it calls broke between Firefly III 6.4.0 and 6.7.15. Three things are wrong with it.

1. **It has real defects, including two high-severity silent ones.** "Trigger Rule Group" ignores its date range and runs the rules over the whole transaction history. With "On Error: Continue" the node passes its input through as if it were output. Nine more defects make operations fail with a 422, lose data, misroute requests or crash.
2. **It predates how n8n nodes are built and distributed today.** n8n's verification scanner reports 123 errors. The package is unverified and published without provenance, and n8n 3.x refuses to install or update unverified packages unless the instance owner sets an environment variable.
3. **The five open issues are all valid, and all five can ship as additive changes on the current node version.** Personal Access Token authentication (#11) is the most valuable: it unblocks deployments where OAuth cannot work at all.

The structure is the smaller problem. One 1,691-line `execute()` is tedious but not dangerous. It matters because every cross-cutting fix has to be applied at 89 call sites.

Recommended order: targeted correctness fixes, then token authentication, then the fixes that touch every call site (behind snapshot tests), then platform compliance, then a version 2 of the node for the breaking UX corrections. Section 7 has the full list with confidence levels. The fixes are not all free of side effects for saved workflows; section 7 says which ones change behaviour.

## 2. How this was produced

Three rounds, three models. Every claim was checked by a model that did not make it.

| Round | Work | Model |
|---|---|---|
| 1 | Code quality and defects: every `.ts` file under `nodes/` read; all 89 call sites compared to the bundled OpenAPI spec by script | Opus |
| 1 | Architecture against current n8n standards, researched from live n8n docs and source | Fable |
| 1 | API coverage matrix (script-derived), parameter gaps, drift since 6.4.0, issue feasibility | Gemini Neon |
| 2 | n8n platform claims re-checked against n8n source; lint counts re-run on the live scanner | Gemini Neon |
| 2 | Firefly III server behaviour re-checked against upstream PHP source at v6.4.0 and v6.7.15 | Opus |
| 2 | Code-level defects reproduced by running the node inside the installed n8n engine against a mock HTTP server | Fable |
| 3 | Pre-mortem on every proposal: tried to build a saved workflow that each "non-breaking" change would break | Opus |
| 3 | Fact audit of the draft report: 207 statements checked against the evidence, 28 corrected | Gemini Neon |

I read every report in full, confirmed the headline claims in the code or source myself, and resolved the disagreements.

Rounds 2 and 3 changed the picture. Two reported "bugs" (and half of a third) turned out to be correct code against a wrong or incomplete OpenAPI spec, and five of the proposed fixes would have caused new problems if implemented as first written. Section 8 lists what was overturned.

**Limits.**
- The `credentials/` directory is denied by this session's permission settings, so no agent read the credential file. Statements about it rest on `CLAUDE.md`, the node's use of the credential and the issues.
- Nothing was run against a live Firefly III instance. Server behaviour comes from reading upstream source at two tags.
- How strictly n8n's human reviewers apply the UX guidelines to a node this size could not be verified.

## 3. Architecture against n8n standards

### 3.1 Where the node stands

| Fact | Value |
|---|---|
| Style | Programmatic, single class, `version: 1` |
| Verified community node | No (not in n8n's vetted index of 2,928 packages) |
| npm provenance on 1.1.0 | None |
| npm downloads | 24 last week, 56 last month |
| Competing packages | One: `n8n-nodes-firefly-iii-full` 0.1.1, unverified, fewer downloads. n8n has no built-in Firefly III node. |
| n8n scanner (`@n8n/scan-community-package` 1.6.1, `credentials/` excluded) | 123 errors, 54 warnings |
| Local lint (`nodes/` and `package.json`, `credentials/` excluded) | Passes clean |

The last two rows are the same code. The local lint uses the older `eslint-plugin-n8n-nodes-base`, turns three rules off in `.eslintrc.js` and honours inline `eslint-disable` comments. n8n's scanner uses a newer rule set and ignores both.

### 3.2 What n8n 3.x changed

n8n 3.0 (stable since 3.4.1, 2026-11-26) changed the default of `N8N_UNVERIFIED_PACKAGES_ENABLED` to `false`.

- **Blocked by default:** installing, updating or reinstalling an unverified package. This applies to this node.
- **Not blocked today:** a copy already installed on disk still loads. The n8n docs say installed ones "stop loading", but the loader in current source does not check the setting. Treat the docs as the stated intent.
- **Workaround for users:** set `N8N_UNVERIFIED_PACKAGES_ENABLED=true`, or install manually with npm. n8n Cloud only runs verified nodes.

So you and existing users keep working, but nobody on default n8n 3.x can install the node from the UI or receive an update of it, including the fixes proposed here.

### 3.3 Scanner errors

| Count | Rule | Fix | Breaking |
|---|---|---|---|
| 89 | `missing-paired-item` | Add `pairedItem: { item: i }` to each returned item literal | No |
| 26 | Unsorted options / collection / fixedCollection | Sort alphabetically; delete the 14 inline disables | No (display order only) |
| 4 | `no-deprecated-workflow-functions` | Move to `httpRequestWithAuthentication` | No, if done as in 3.5 |
| 2 | `node-connection-type-literal` | `NodeConnectionTypes.Main` | Needs n8n 1.85 or later; see 3.5 |
| 1 | `node-usable-as-tool` | `usableAsTool: true` | No |
| 1 | `no-forbidden-lifecycle-scripts` | Remove `preinstall` from `package.json` | No |

Two notes:
- The `preinstall: "npx only-allow pnpm"` script is more than a lint error. n8n's own installer passes `--ignore-scripts`, but users who follow n8n's manual-install docs (`npm i` in `~/.n8n/nodes`) run it, and it fails their install. On n8n 3.x the manual route is the one left to them.
- The scanner flags each `{ json }` literal, so `pairedItem` has to be added at all 89 sites, or the literals have to leave `execute()`. Credential-file rules did not run because the file was excluded.

### 3.4 Other gaps against the guidelines

| Gap | Standard | State here |
|---|---|---|
| Error handling | Per-item `try/catch`, `continueOnFail()`, `NodeApiError` with `itemIndex` | None of it; see D2 |
| Provenance | Verification requires publishing from GitHub Actions with a provenance statement (since 2026-05-01) | No `.github/`, no CI |
| Output shape | One n8n item per record; "Simplify" when a record has more than 10 fields | List operations return one item holding `{ data: [...], meta, links }` |
| Pagination | "Return All" plus "Limit" | Manual `limit` and `page` only; users build loops |
| Record selection | Resource Locator "whenever possible" | 16 ID parameters, all free-text strings |
| Delete output | `{ "deleted": true }` | Three different shapes, one of them `undefined` |
| Naming | "Get Many"; operation names do not repeat the resource | "Accounts API" → "List Accounts" (47 warnings) |
| AI tool use | `usableAsTool`, plus an "Output" parameter with three modes for large responses | Neither |
| Tooling | `@n8n/node-cli`, ESLint 9 flat config | ESLint 8, gulp, dead `tslint.json`, empty `index.js` as `main` |
| Tests | Not required for verification | None |
| Metadata | Author must match npm and the repository | `JK` / `test@test.com`, empty `homepage`, `LICENSE.md` says "Copyright 2022 n8n" |
| README | Usage, authentication, examples | Tells users to paste an API token, which the node cannot accept; operation counts wrong |

### 3.5 Target architecture

Keep the node **programmatic**, keep its name `fireflyiii` and the credential name `fireflyiiiOAuth2Api`, and restructure behind them.

```
nodes/FireFlyIII/
  Fireflyiii.node.ts        description shell; execute() delegates to the router
  actions/router.ts         the only per-item loop: try/catch, continueOnFail, pairedItem
  actions/<resource>/       one folder per resource; existing values and names unchanged
  transport/index.ts        one request helper; all-pages helper; binary download
  methods/listSearch.ts     pickers backed by Firefly's /autocomplete endpoints
  helpers/params.ts         version-aware parameter reads (fallbacks for v2-only parameters)
  helpers/output.ts         version-aware output shaping
credentials/                existing OAuth2 credential plus a token credential
.github/workflows/          ci.yml, publish.yml (provenance)
```

**Not declarative.** n8n now calls declarative "the default for new nodes", but version 1 is programmatic and has saved workflows, and one node class cannot serve both. Record the reason in the README, because a reviewer will ask.

**Light versioning, not `VersionedNodeType`.** `version: [1, 2]`, properties gated with `@version`, behaviour gated on `typeVersion`. Saved workflows keep version 1 and new nodes get version 2. Do not set `defaultVersion` on an array-versioned node: it is unnecessary and breaks n8n's "Custom API Call" injection.

**What is stored in users' workflows, and therefore breaking to change:**
- Parameter names and option values.
- Parameter **defaults**. A value left at its default is not saved, so a new default silently applies to every old node.
- Parameter **paths**. Moving a top-level parameter such as `xTraceId` into a collection changes where its value lives.

Display names can change freely. On n8n 3.x the node version picker carries parameters over by name, so a version 2 parameter whose meaning changes needs a new name.

**One transport on `httpRequestWithAuthentication`.** This is the riskiest change in the plan, because the new helper behaves differently from the deprecated one in four ways. Each was reproduced on the installed n8n-core.

| Difference | Today | After a naive switch | Handle it by |
|---|---|---|---|
| `returnFullResponse: true` at `utils/ApiRequest.ts:58` | Ignored; users get the parsed body | Every response wrapped in `{ body, headers, statusCode }` | Keeping the flag and unwrapping the body inside the transport |
| Redirects on writes | A POST that meets a 302 fails loudly | Followed as `GET /login`; the node goes green and outputs the login page as data | `disableFollowRedirect` for everything except GET and HEAD; reject any 2xx that is not JSON |
| "Ignore SSL Issues" on the OAuth2 credential | Honoured | Ignored; self-signed instances fail on every call | Setting `skipSslCertificateValidation` from the credential explicitly |
| Empty 204 reply | `undefined` | `""` (a string) | Returning a fixed object per operation, never testing the body |

**Correction, 2026-12-11.** The "Ignore SSL Issues" row assumed the OAuth2 credential has that switch. It does not: the credential file could not be read during the audit, and when it was read afterwards it turned out that n8n's base OAuth2 credential marks the field `doNotInherit`. So OAuth2 against a self-signed instance does not work today either. The helper difference in that row is real, but it only matters once the credential gains the field.

Request snapshots cannot catch any of these. The transport change needs an integration test tier that runs the real n8n helpers against a local mock server.

## 4. Code quality and defects

### 4.1 Structure

| Metric | Value |
|---|---|
| `Fireflyiii.node.ts` | 1,955 lines; `execute()` is 1,691 of them |
| Operation branches | 89, in one if/else chain; 65 to 74 are mechanical copies that differ only in path and which shared collection they forward |
| `paginationOptions` definitions | 12, near-identical |
| `as` casts in the node file | 210; several hid real bugs (D6, D10, D15) |
| Request helpers | Two, with different signatures. `ApiRequestV2.ts` has one caller and always called API v1; "V2" meant the second iteration of the helper. |
| Tests, CI, changelog | None |

Naming is inconsistent in ways that are now frozen: 13 different names for "optional fields" collections, `transactionId` reused for journal IDs, `ruleGroupId` reused for rule IDs, three unrelated `type` parameters. Fix these in version 2 only.

Checked and found sound: every dropdown operation has an `execute()` branch; parameters are read with the correct item index (except D16); no state leaks between items; the CSV export works.

### 4.2 Verified defects

Each was reproduced or confirmed against source in round 2. D10, D11 and the wider scope of D5 were first found in round 2. Paths are relative to `nodes/FireFlyIII/` unless marked.

**High: silent wrong behaviour**

| ID | Defect | Where | Effect |
|---|---|---|---|
| D1 | Trigger Rule Group sends `start` and `end` in the JSON body; the server reads them only from the query string | `Fireflyiii.node.ts:1257-1264` | The date range is validated, then ignored. Every rule in the group runs against the whole history (up to 31,337 transactions per rule), limited only by the account filter. Trigger Rule does it correctly. |
| D2 | No per-item error handling | `Fireflyiii.node.ts:268-1953` | With On Error = Continue, n8n outputs the node's *input* items on the success branch. Items after the failing one are never attempted, results of earlier ones are lost, and the error output stays empty. |

**Medium: the operation fails, loses data or misroutes**

| ID | Defect | Where | Effect |
|---|---|---|---|
| D3 | Transaction type "Opening Balance" sends `opening_balance`; the server accepts only `opening-balance` on create and update | `actions/transactions/createTransaction.fields.ts:14` | Always 422. The same value is correct for the List filter. |
| D4 | No `liability_direction` field | `actions/accounts/updateAccount.fields.ts:139-170` | A liability account can never be created: 422. |
| D5 | IDs and tag names are interpolated into the URL path unencoded | Every `endpoint:` template, e.g. `Fireflyiii.node.ts:1003` | A tag named `#vacation` sends Get Tag to `/api/v1/tags/`. An ID value `../accounts/5` on Delete Tag sends `DELETE /api/v1/accounts/5`. Matters when IDs come from upstream data. |
| D6 | List Accounts "Account Balance Date" is a collection sent whole | `Fireflyiii.node.ts:469,476` | The wire carries `date[date]=…`; the server answers 422. |
| D7 | Update Category always sends `notes`, empty when left blank | `Fireflyiii.node.ts:926-939` | Renaming a category deletes its notes. |
| D8 | Empty 204 replies are returned as-is | 8 deletes, Trigger Rule, Trigger Rule Group | Items with `json: undefined`. With "Continue (using error output)" a *successful* delete crashes n8n's error routing. Three other deletes return `{ success: true }`, two of them with `id`. |
| D9 | Create Recurrence omits both `repeat_until` and `nr_of_repetitions` when neither is set | `Fireflyiii.node.ts:1779-1788` | An open-ended recurrence gets 422. The server wants at least one of the two keys present. |
| D10 | `first_date.split('T')` and `date.split('T')` assume a string | `Fireflyiii.node.ts:1771`, `:1941` | `{{ $now }}` or `{{ $today }}` crashes Create and Trigger Recurrence before any request. |
| D11 | Account options the server rejects | `actions/accounts/accounts.resource.ts:184-199`, `updateAccount.fields.ts:139-170` | Create with type Import, Initialbalance or Reconciliation: 422. Update with Interest Period "Quarterly" or "None", or Liability Type "None": 422. |

**Low**

| ID | Defect | Where |
|---|---|---|
| D12 | Update Recurrence cannot change the source account: the code reads `source_id` but the update form has no such field | `actions/recurrences/recurrences.resource.ts:598-688` |
| D13 | Insights offers 36 scope × group-by combinations; 12 do not exist and return 404 | `actions/general/general.resource.ts:206-252` |
| D14 | Pagination shown but never sent: Accounts → Get Attachments, Get Piggy Banks; Budgets → List Budget Limits. The date range on Get Limit Transactions is ignored by the server. | `Fireflyiii.node.ts:446-461`, `:719-730`, `:833-844` |
| D15 | Comma-separated ID helper throws `value.split is not a function` when an expression yields a number or array | `Fireflyiii.node.ts:88-98`, 7 call sites |
| D16 | `X-Trace-ID` is read from item 0 for every item; a non-UUID value makes Firefly answer 400 | `utils/ApiRequest.ts:34`, `utils/ApiRequestV2.ts:29` |
| D17 | Create Account: the optional "Update Account Name" overrides the required Name. Update Tag always sends `tag`. | `Fireflyiii.node.ts:486-494`, `:1006-1019` |
| D18 | Two dead fields in Create Recurrence (one never shown, one shown and ignored) | `actions/recurrences/recurrences.resource.ts:423-436`, `:537-543` |
| D19 | Update Transaction reuses the create fields: it offers `piggy_bank_id` (default `0`) and `piggy_bank_name`, which the update endpoint does not accept, and sends `error_if_duplicate_hash`, which the server ignores on update | `actions/transactions/createTransaction.fields.ts`, `Fireflyiii.node.ts:73-76` |
| D20 | The cron CLI token is a node parameter: masked in the editor, stored in workflow JSON | `actions/about/about.resource.ts:43-57` |
| D21 | A local `npm pack` carries `tsconfig.tsbuildinfo`, a second `package.json`, a 93 KB PNG the node does not use and the empty `index.js` | `package.json`, `tsconfig.json` (repo root) |

### 4.3 Not bugs: do not "fix" these

The OpenAPI spec is wrong or incomplete in these places and the node is right. Changing the node to match the spec would break working calls.

| Node behaviour | Spec says | Server accepts |
|---|---|---|
| Budget auto-period `half_year` | `half-year` | Only `half_year` |
| Piggy bank `accounts[].account_id` | `accounts[].id` | Only `account_id` |
| Piggy bank `transaction_currency_code` / `_id` | Not listed | One of them required on create |
| Search accounts type `loan`, `debt`, `mortgage` | Capitalised | Both |
| Partial updates without `name` | `name` required | Not required |
| Bills → Get Rules pagination; Transactions Without Budget `type` | Not defined | Both work |

Server behaviours worth a notice in the UI, because users will hit them:
- **Update Transaction** deletes every split that is not sent back with its `transaction_journal_id`, and needs `group_title` when there are two or more splits. The one exception is a single split sent to a single-split transaction.
- **Update Piggy Bank** detaches any account that is not listed. On Firefly 6.4.0 to 6.4.14 it also fails with 422 when no accounts are sent.
- **Half-year auto-budgets** work on create, but upstream starts the first limit today rather than on the calendar half, and its cron job throws for rollover and adjusted types. This is a Firefly bug.
- **`error_if_duplicate_hash`** defaults to `true` in the node; the server default is `false`. Re-running a workflow with identical transactions therefore fails as a duplicate. That is a defensible default; say so in the description.

## 5. Firefly III API coverage

### 5.1 Coverage

The bundled spec is 6.4.0: 229 operations on 163 paths. The node covers **121 (53%)**. Counted by script and recounted independently with the same result.

| Fully covered (10 tags) | Partly covered | Not covered |
|---|---|---|
| about, accounts, available budgets, bills, budgets, insight, object groups, piggy banks, search, transactions | rules 4/7, rule groups 5/8, data 9/12, categories 6/7, tags 6/7, recurrences 6/7 | autocomplete 17, currencies 16, webhooks 13, exchange rates 12, links 11, attachments 7, users 5, charts 4, preferences 4, configuration 3, user groups 3, summary 1 |

The full 229-row matrix is in `evidence/01-api-coverage-and-gaps.md`.

### 5.2 Drift since 6.4.0

- The latest release is **6.7.15** (2026-12-01). The newest published OpenAPI spec is **6.7.8** (244 operations).
- **No endpoint the node calls was removed or renamed.** Three already-deprecated autocomplete endpoints were dropped; the node does not use them.
- Firefly III removed its API v2 in 6.3.0. The node never called it.
- Bills are called "Subscriptions" in the Firefly UI. `/subscriptions` is an alias of `/bills` that already existed at 6.4.0; `/bills` is not deprecated.
- Added on the server since 6.4.0: `GET /search/transactions/count`, `POST /batch/finish`, the `active` filter on `GET /accounts`, `fire_webhooks` on budget writes, interest period `daily` on account create.
- Several endpoints that are new in the 6.7.8 *spec* already existed on the 6.4.0 *server* and were only undocumented, among them `GET /piggy-banks/{id}/accounts`, `GET /rules/validate-expression`, `GET /currencies/default` and `GET /currencies/{code}/cer`.
- Worth knowing before adding rule features: trigger keyword `notes_start` became `notes_starts`; rule trigger type gained `manual-activation`.

Update the bundled spec to 6.7.8, and where spec and server disagree, trust the server's request validation (section 4.3).

### 5.3 Parameter gaps on operations that exist

| Operation | Missing |
|---|---|
| Create Transaction | `budget_name`, `book_date`, `interest_date`, `process_date`, `due_date`, `payment_date`, `invoice_date`, eight `sepa_*` fields |
| Update Transaction | The same dates and `sepa_*` fields, plus `source_iban` and `destination_iban` |
| Create / Update Account | `liability_direction` (D4), `liability_amount`, `liability_start_date`; interest periods `weekly`, `half-year`, `daily` |
| Get Account / Bill / Category | `start`, `end` (and `date` for accounts) |
| Bills / Categories / Tags → transactions | `type` filter |
| Create / Update Bill | `end_date`, `extension_date` |
| Tags | `latitude`, `longitude`, `zoom_level` |
| Every list operation | No "Return All". The API reports `meta.pagination.total_pages`; the default page size is 50. |

### 5.4 API behaviour the transport should handle

- **Validation errors** arrive as `{ message, errors: { "<field>": [...] } }`. Put the `errors` map in the n8n error description so users see which field failed.
- **Headers.** A bad `Accept` gets 406; a missing or wrong `Content-Type` on POST or PUT gets 415. `X-Trace-Id` must be a UUID or the request fails with 400.
- **Bodies.** Deletes and triggers answer 204 with no body. The current helper sends a literal `null` body on DELETE; omit it.
- **Limits.** No rate limiting. `limit` is clamped to 65,536 on most endpoints and rejected above 131,337 on some.
- **Amounts** are strings. Bills use `type: 'number'` in the UI and stringify later.

## 6. Open issues

| Issue | Finding | Fix |
|---|---|---|
| **#11** Personal Access Token | Valid. Under `AUTHENTICATION_GUARD=remote_user_guard` Firefly's OAuth authorize step throws exactly the reported `StatefulGuard` error. Upstream documents it and says to use a token. A Bearer token works in that mode and users can still create one in the UI. | Second credential type with a token; an `authentication` selector on the node defaulting to OAuth2, so saved workflows keep resolving the existing credential. |
| **#5** Cloudflare Access headers | Valid. Needs `CF-Access-Client-Id` and `CF-Access-Client-Secret` on every request. | Optional custom headers on the token credential. With OAuth2 the node can add headers to API calls, but n8n performs the token exchange itself with no hook for extra headers. Token plus headers is the route that works. |
| **#14** Create / modify rules | Valid. The node has 9 rule operations, all read, test or trigger. README and `CLAUDE.md` claim "Full CRUD (14 operations)"; that is wrong. | Add create, update and delete for rules and rule groups (6 endpoints). Offer triggers and actions as a form and as JSON. |
| **#15** Dynamic splits | Valid and structural. n8n discards an expression placed on a fixedCollection before `execute()` runs, so the number of splits is fixed at design time. Reproduced. | Add "Splits Input: Fields / JSON", default Fields. This is n8n's own convention (HTTP Request `specifyBody`, Edit Fields `mode: raw`). |
| **#16** Exchange rates | Valid. None of the 12 `/exchange-rates` or 16 `/currencies` operations exist in the node. | New Exchange Rate resource, then core Currency operations. `date` is required when storing a rate. |

Five closed issues (#2, #4, #9, #10, #12) were OAuth setup failures. Three were solved by their reporters: reverse-proxy authentication in front of Firefly (#2), n8n's webhook URL environment variable (#4), and container networking for the token URL (#12). Two (#9, #10) were closed without a diagnosis. The README does not explain OAuth setup at all. A token credential removes the callback and token-exchange steps where these failed; an OAuth troubleshooting section covers the rest.

## 7. Proposals

Effort: S is under a day, M is one to three days, L is more than three. Confidence is in the finding and in the fix as worded here. The fixes are worded as corrected by the round-3 pre-mortem; where a naive version would cause harm, the row says so.

### Release 1 (1.2.0): targeted fixes and reachability

Each item touches one operation. Ship as a minor release with a changelog.

| # | Proposal | Fixes | Effort | Confidence |
|---|---|---|---|---|
| 1.1 | Send Trigger Rule Group filters as query parameters | D1 | S | High |
| 1.2 | Map `opening_balance` to `opening-balance` inside `handleTransaction` only; keep the stored option value and leave the List filter alone | D3 | S | High |
| 1.3 | Send `accountBalanceDate.date` | D6 | S | High |
| 1.4 | Send category `notes` only when filled, and add an explicit "Clear Notes" option | D7 | S | High |
| 1.5 | Give empty replies a fixed output per operation: the 8 deletes return `{ deleted: true }`, the 2 triggers return `{ success: true }`. Do not test the body for emptiness. Leave the three existing `{ success: true }` deletes alone until version 2. | D8 | S | High |
| 1.6 | Recurrences: on **create only**, send `repeat_until: null` when neither end condition is set; convert date values with Luxon in the workflow timezone; add `source_id` to the update form; remove the dead fields | D9, D10, D12, D18 | M | High |
| 1.7 | Accounts: add `liability_direction`, `liability_amount`, `liability_start_date` and the missing interest periods; remove the three create-only types the server rejects; for update-only restrictions, validate in `execute()` and throw a clear error | D4, D11 | M | High for `liability_direction`; Medium for the rest (one source) |
| 1.8 | Hide the 12 invalid Insights combinations | D13 | S | High |
| 1.9 | Remove `preinstall`; add the n8n 3.x install note to the README; start `CHANGELOG.md` | 3.2, 3.3 | S | High |

Why the wording matters:
- **1.6.** Sending `repeat_until: null` next to a repetition count makes working creates fail, and sending it on update wipes stored end dates.
- **1.7.** The account options are shared by create and update. "Quarterly" is valid on create, and "None" is how users clear Account Role and Credit Card Type on update, so removing those values would break working nodes.
- **1.9** belongs here because without it Release 1 cannot reach n8n 3.x users who install manually.

### Release 2 (1.3.0): authentication and dynamic splits

Closes #11, #5 and #15. Independent of Release 3; the two can swap.

| # | Proposal | Fixes | Effort | Confidence |
|---|---|---|---|---|
| 2.1 | Token credential: `baseUrl`, token, optional custom headers, "Ignore SSL Issues", credential test against `/about/user`. `authentication` selector on the node, default OAuth2, never changed afterwards. Switch **both** request helpers, or Export Data fails in token mode. | #11, #5 | M | High on feasibility and on saved workflows resolving correctly (tested); Medium on wiring, since the existing credential file was not inspected |
| 2.2 | Run the n8n scanner with `credentials/` included before shipping, since this adds a credential file and those rules have never run | 3.3 | S | High |
| 2.3 | Rewrite the README authentication section for both methods, with OAuth troubleshooting | Closed OAuth issues | S | High |
| 2.4 | "Splits Input: Fields / JSON" on create and update transaction, default Fields | #15 | S | High |

### Release 3 (1.4.0): fixes that touch every call site

Tests come first, because these changes go through all 89 branches.

| # | Proposal | Fixes | Effort | Confidence |
|---|---|---|---|---|
| 3.1 | Snapshot tests: method, URL, query and body per operation, plus a description snapshot that freezes every parameter name, option value and **default** | Section 3.5 | M | High |
| 3.2 | Per-item `try/catch` with `continueOnFail()`. Set the item index on the caught error instead of re-wrapping it. In continue mode emit `{ json: { error }, error, pairedItem }`. | D2 | M | High |
| 3.3 | Encode every path segment in one helper: keep valid `%XX` escapes, reject empty segments, `.` and `..` | D5 | M | High |
| 3.4 | Add `pairedItem` to all 89 item literals | 89 scanner errors | S | High |
| 3.5 | Per-item trace ID (drop an invalid value with a warning; do not throw); ID-list helper that accepts numbers and arrays; send the unsent pagination; fix the account name override and the forced tag rename; stop offering piggy bank fields on Update Transaction | D14–D17, D19 | M | High |

Behaviour changes to put in the changelog:
- **3.2** is visible to anyone who already set On Error = Continue. The node turns green, later items now run, and a wired error output starts receiving items. That is the intended behaviour, but it is a change. Re-wrapping a `NodeApiError` in a new one returns the same object, which is why the index has to be set on the caught error.
- **3.5** changes results where a `limit` was silently ignored before, and where both account names were set.

### Release 4 (1.5.0): platform compliance

| # | Proposal | Effort | Confidence |
|---|---|---|---|
| 4.1 | One transport on `httpRequestWithAuthentication`, with the four safeguards in section 3.5; delete `ApiRequestV2.ts`. Ship only together with an integration test tier (real n8n helpers against a mock server: 204, 422, 302 on a write, self-signed TLS, an HTML 200). | L | High that the hazards are real (each reproduced) |
| 4.2 | Sort option lists; `usableAsTool: true`; `NodeConnectionTypes.Main` with a declared minimum of n8n 1.85 and `n8n-workflow >=1.83.0` as peer dependency | S | High |
| 4.3 | `@n8n/node-cli`, ESLint 9 flat config (this surfaces 9 more TypeScript lint errors to fix), `ci.yml`, `publish.yml` with npm provenance; delete `tslint.json`, gulp, `index.js` | M | High |
| 4.4 | `package.json` author, homepage and `files`; `LICENSE.md`; codex node name; correct `CLAUDE.md` and README counts; update the bundled spec to 6.7.8 | S | High |
| 4.5 | Router and per-resource handlers, table-driven for the mechanical operations, guarded by 3.1 | L | High that it is safe with the snapshots in place |

`usableAsTool` exposes the delete operations to AI agents. That is how n8n tools work, but say so in the README.

### Release 5 (1.6.x): requested features, additive on version 1

| # | Proposal | Fixes | Effort | Confidence |
|---|---|---|---|---|
| 5.1 | Rule and rule-group create, update, delete, with form and JSON input for triggers and actions | #14 | L | High |
| 5.2 | Exchange Rate resource (12 operations) | #16 | M | High |
| 5.3 | Core Currency operations | #16 | M | High |
| 5.4 | Missing transaction split fields | 5.3 | S–M | High |

These come after the router so each new operation is written once, in the new structure.

### Release 6 (2.0.0): node version 2

Breaking changes, gated by `typeVersion` so saved workflows are untouched.

| # | Proposal | Effort | Confidence |
|---|---|---|---|
| 6.1 | `version: [1, 2]`; one item per record; Simplify; `{ deleted: true }` everywhere | L | High on mechanism (tested); Medium on how reviewers judge it |
| 6.2 | Return All + Limit with an all-pages helper; read every v2-only parameter with a fallback | M | High |
| 6.3 | Resource locators backed by `/autocomplete`, resource by resource. Readers must accept a plain string, and the transport needs a load-options path. | L | Medium |
| 6.4 | Display-name cleanup; split Rules and Rule Groups; consistent ID parameter names (new names, version 2 only) | M | High |
| 6.5 | Submit for verification through the n8n Creator Portal (review takes up to four weeks) | S | Medium (outcome depends on reviewers) |

Version 1 is never removed. Decide and state which fixes are backported to it: transport and security fixes yes, features no.

### Later

| # | Proposal | Effort | Notes |
|---|---|---|---|
| 7.1 | Webhook trigger node in the same package | M | Feasible and high value. The server must be 6.4.0 or later with webhooks enabled (`ALLOW_WEBHOOKS`, off by default; 404 otherwise). Create with plural `triggers`, `responses`, `deliveries`; the spec's singular form is rejected. Verify the `Signature` header with HMAC SHA3-256 over `timestamp.rawBody`. |
| 7.2 | Attachments: two-step upload, binary download | M | Needed for receipt workflows |
| 7.3 | Summary and chart endpoints, transaction links, `search/transactions/count` | S–M | Low effort, moderate demand |
| 7.4 | Move the cron CLI token into a credential | S | Low value: the token stays in the URL either way. Keep the parameter as a fallback if you do it. |

### Release mechanics

The repo has no changelog, no declared minimum versions and no staging step. Before Release 1:
- State the supported range in the README: Firefly III 6.4.0 and later (what was verified), and the minimum n8n version once 4.2 lands.
- Publish each release to an npm `next` dist-tag first and test it against a real Firefly III, including one behind a proxy and one with a self-signed certificate. Nothing in this audit was run against a live instance.
- On a bad release, `npm deprecate` it and publish a fix; do not unpublish. Rollback for users is installing `n8n-nodes-fireflyiii@1.1.0`.

### The decision that is yours

**Releases 1 to 3 are worth doing regardless.** They fix the two silent defects, close three of the five open issues and unblock users who cannot use the node at all. Budget two to three weeks, not days. Most of the changes are invisible to saved workflows; the ones that are not are listed above and belong in the changelog.

**Releases 4 and 6 are the price of being installable by default on n8n 3.x and on n8n Cloud.** At 56 downloads a month that is a real question. If the node is mainly for you and a handful of self-hosters, do Releases 1 to 3 and 5, keep the environment-variable note in the README, and skip verification. If you want it to stay a usable public node, 4 and 6 are required, and the only competitor has not done them either. Before committing to Release 6, ask n8n through the Creator Portal whether verification really requires the version 2 changes for an existing node.

## 8. What verification overturned

**Round 2: findings**

| Round-1 claim | Ruling |
|---|---|
| Budget `half_year` is a bug | Refuted. The server accepts only `half_year`. |
| Search account types `loan` / `debt` / `mortgage` are wrong | Refuted. Lowercase is valid. |
| The node returns `{ statusCode, headers, body }` | Refuted. The legacy helper ignores `returnFullResponse`; users get the body. |
| List Accounts balance date is silently ignored | Refuted. It is a 422. |
| On n8n 3.x installed unverified nodes stop loading | Partly. Install and update are blocked; installed copies load. |
| Every community node must be published with provenance | Partly. It is a verification requirement. |
| `preinstall` is only a lint problem | Refuted. It breaks manual npm installs. |
| Use `defaultVersion` with `version: [1, 2]` | Refuted. Omit it. |
| `n8n.strict: true` is required for Cloud | Refuted. It is a local CLI guard. |
| Four UI options have no effect | Partly. Two of them work on the server. |
| A stale `type` value survives switching resource | Partly. Not in the editor; only when the value is already in the workflow JSON (API, import, hand edit). |
| Webhook URL must be https | Refuted. |
| `date` on exchange-rate store became required in 6.7 | Refuted. It was already required at 6.4.0; only the spec changed. |
| Spec-required `name` on update | Refuted. The server does not require it. |

**Round 3: proposals**

| Draft proposal | Problem found | Now |
|---|---|---|
| Switch the request helper and delete the `returnFullResponse` line | Three more differences: redirects on writes, the SSL setting, the 204 shape | 4.1 with four safeguards and integration tests |
| Wrap errors in `NodeApiError` with `itemIndex` | Re-wrapping returns the same object; a `{ error, errors }` item is routed to the success branch | 3.2 |
| Send `repeat_until: null` | Breaks creates that use a repetition count; wipes end dates on update | 1.6, create only |
| Drop account option values the server rejects | The collection is shared; some values are valid on create | 1.7, per-operation validation |
| Return `{ deleted: true }` where the reply is empty | Also hits the two trigger operations | 1.5, per operation |
| `encodeURIComponent` on every segment | Double-encodes tags users already percent-encoded | 3.3 |
| "Renaming is breaking" | So is changing a default or a parameter path | Section 3.5 |
| Releases A and B: "a few days, no risk" | Five items change saved-workflow results; about two to three weeks | Section 7 |

## 9. Not verified

- The credential file (access denied in this session).
- Any behaviour against a live Firefly III or a running n8n editor.
- Whether the published 1.1.0 tarball matches a local build.
- How n8n reviewers treat a programmatic CRUD node with 89 operations.
- The Account Update interest-period and liability-type rules rest on one reading of upstream source.
- Whether a resource locator returns a stored plain string unchanged on every supported n8n version.
- Whether Firefly III versions before 6.4.0 validate `X-Trace-Id`.

## Evidence files

| File | Contents |
|---|---|
| `evidence/01-api-coverage-and-gaps.md` | Round 1, Gemini Neon: 229-operation coverage matrix, parameter gaps, drift |
| `evidence/02-code-quality.md` | Round 1, Opus: defects, structure, hygiene |
| `evidence/03-n8n-architecture.md` | Round 1, Fable: n8n standards gap analysis, verification checklist |
| `evidence/04-verify-n8n-platform.md` | Round 2, Gemini Neon: n8n claims against source, lint re-run, ecosystem facts |
| `evidence/05-verify-firefly-server.md` | Round 2, Opus: server behaviour against upstream PHP |
| `evidence/06-verify-code-defects.md` | Round 2, Fable: defects reproduced in the installed engine |
| `evidence/07-fact-audit.md` | Round 3, Gemini Neon: fact audit of the draft |
| `evidence/08-premortem.md` | Round 3, Opus: pre-mortem on the proposals |

Round-1 files contain claims that later rounds refuted. Where they disagree, the later round wins; section 8 lists the reversals.
