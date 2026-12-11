# Firefly III node version 2: design

**Status:** built. Slices 0 to 6 are done (2026-12-11), and of slice 7 the README, the upgrade guide and the changelog; the release itself is open. This is the design as the owner accepted it (draft 2, 2026-12-11; section 15). Where the build differs, the implementation summary of the slice says so, and for slices 4 to 6 its design note, all next to this file.

**Inputs:** the December 2026 audit (`../audit-2026-12/AUDIT_REPORT.md`), the bundled OpenAPI spec (`../../docs/firefly-iii-6.4.0-v1.yaml`), and the generated action map (`V1_TO_V2_MAP.md`, next to this file).

## 1. Summary

Version 2 is a rewrite, published as `n8n-nodes-fireflyiii` 2.0.0. It replaces version 1 instead of sitting beside it.

What users get:

- **71 actions in 16 resources** instead of 89 in 13 for today's coverage, with the same five verbs on every resource. The features added before 2.0.0 (section 14) bring it to about 98 actions in 19 resources, plus a trigger node. As built: 100 actions in 19 resources, and the trigger node.
- **Filters instead of "list X of Y" actions.** "List account transactions" becomes Transaction → Get Many, filtered by account.
- **Pickers.** Accounts, categories, budgets and the rest are chosen from a searchable list instead of pasted as IDs.
- **One n8n item per record**, with Return All and Limit on every list.
- **Token authentication with custom headers**, next to OAuth2.
- **Per-item errors** that work with n8n's On Error settings.

The audit's 21 defects are not patched one by one. They become the acceptance checklist in section 11.

## 2. Decisions

| Topic | Decision | Reason |
|---|---|---|
| Version 1 | Dropped. No frozen copy in the package. | Owner's direction, 2026-12-11: few real users, and the owner's own use is a handful of workflows, mostly create and get transaction. |
| Package | Same npm name, version 2.0.0. 1.1.0 stays on npm. | One name, one repository; the Update button is how existing users learn version 2 exists. |
| Node identity | Internal name `fireflyiii` unchanged; `version: 2`; a single version. | Nodes saved by 1.x stay recognisable, so they can be rejected with a clear message (section 10). |
| Style | Programmatic. | Filters that switch URL, split transactions and file transfer need code in either style. |
| Grouping | Resource → Operation, standard verbs, no third level. | n8n's Actions panel has two levels: the header is the resource name plus "Actions" and each row is one operation (`useActionsGeneration.ts`). The verification scanner also forces alphabetical resource order. |
| Coverage | Curated, not complete. | A generated package (`n8n-nodes-firefly-iii-full`, 231 operations) already offers every endpoint. This node competes on usability. |
| Scope of 2.0.0 | Every proposal in the audit, including its "Later" list. No 2.1 cut line. | Owner, 2026-12-11: "lets have 2.0.0 covers everything". Read as every audit proposal, not every API endpoint; the admin endpoints stay out. |
| Authentication | Access token (default) and OAuth2. | Closes issues #11 and #5. OAuth2 cannot work under `remote_user_guard`, and n8n offers no hook to add headers to the OAuth2 token exchange. |
| Credential names | Keep `fireflyiiiOAuth2Api`; add `fireflyiiiApi`. | Existing OAuth2 connections keep working. |
| Supported versions | n8n 1.85 or later; Firefly III 6.4.0 or later. | 1.85 is where `NodeConnectionTypes` exists; 6.4.0 is what the audit verified against. |

## 3. Resources and actions

"Standard five" means Create, Delete, Get, Get Many, Update.

| Resource | Value | Actions |
|---|---|---|
| Account | `account` | Standard five, Search |
| Attachment | `attachment` | Get Many |
| Available Budget | `availableBudget` | Get, Get Many |
| Bill | `bill` | Standard five |
| Budget | `budget` | Standard five |
| Budget Limit | `budgetLimit` | Standard five |
| Category | `category` | Standard five |
| Object Group | `objectGroup` | Delete, Get, Get Many, Update |
| Piggy Bank | `piggyBank` | Standard five, Get Events |
| Recurrence | `recurrence` | Standard five, Trigger |
| Report | `report` | Export Data, Get Insight |
| Rule | `rule` | Get, Get Many, Test, Trigger |
| Rule Group | `ruleGroup` | Get, Get Many, Test, Trigger |
| System | `system` | Get Current User, Get Info, Run Cron Jobs |
| Tag | `tag` | Standard five |
| Transaction | `transaction` | Standard five, Delete Split, Get Links, Search |

That is 71 actions. `V1_TO_V2_MAP.md` maps each of the 89 version 1 actions to its version 2 action; the count is produced by a script, not by hand.

Firefly's interface calls bills "Subscriptions". The resource keeps the API name "Bill" and says so in its description.

### 3.1 Naming rules

- Resource names are singular and carry no "API" suffix, so the panel header reads "TRANSACTION ACTIONS".
- Operation values: `create`, `delete`, `get`, `getAll`, `update`, plus `search`, `deleteSplit`, `getLinks`, `getEvents`, `test`, `trigger`, `exportData`, `getInsight`, `getCurrentUser`, `getInfo`, `runCron`.
- Operation names do not repeat the resource ("Get Many", not "List Transactions"). The `action` label does ("Get many transactions").
- All option lists are alphabetical.

### 3.2 Filters that replace actions

Each filter value selects a different endpoint, so a Get Many takes **one** filter at a time. Combined conditions belong in Transaction → Search, which accepts Firefly's query language.

**Transaction → Get Many**, parameter `filterBy`:

| Filter | Endpoint | Other filters the endpoint accepts |
|---|---|---|
| None | `/transactions` | Start, end, type |
| Account | `/accounts/{id}/transactions` | Start, end, type |
| Bill | `/bills/{id}/transactions` | Start, end, type |
| Budget | `/budgets/{id}/transactions` | Start, end, type |
| Budget Limit | `/budgets/{id}/limits/{limitId}/transactions` | Type only; the server ignores a date range here |
| Category | `/categories/{id}/transactions` | Start, end, type |
| Recurrence | `/recurrences/{id}/transactions` | Start, end, type (new coverage) |
| Tag | `/tags/{tag}/transactions` | Start, end, type |
| Without Budget | `/budgets/transactions-without-budget` | Start, end, type |

Filters the chosen endpoint does not accept are hidden, not shown and ignored.

**Other filtered actions:**

| Action | Parameter | Values and endpoints |
|---|---|---|
| Attachment → Get Many | `attachedTo` | Anything `/attachments`; Account, Bill, Budget, Category, Piggy Bank, Tag, Transaction → `/<resource>/{id}/attachments` |
| Bill → Get Many | `billFilterBy` | None `/bills`; Object Group `/object-groups/{id}/bills` |
| Budget Limit → Get Many | `budgetLimitFilterBy` | None `/budget-limits` (start and end required); Budget `/budgets/{id}/limits` |
| Piggy Bank → Get Many | `piggyBankFilterBy` | None `/piggy-banks`; Account `/accounts/{id}/piggy-banks`; Object Group `/object-groups/{id}/piggy-banks` |
| Piggy Bank → Get Events | `eventsOf` | Piggy Bank `/piggy-banks/{id}/events`; Transaction `/transactions/{id}/piggy-bank-events` |
| Rule → Get Many | `ruleFilterBy` | None `/rules`; Bill `/bills/{id}/rules`; Rule Group `/rule-groups/{id}/rules` |
| Transaction → Get | `lookUpBy` | Transaction ID `/transactions/{id}`; Split ID `/transaction-journals/{id}` |

Each selector has a name of its own. n8n keeps the value of a parameter when the user switches to another resource that has one of the same name, and a value such as `budget` would not be among the new options. `test/unit/node.test.ts` fails on such a clash. Every selector is set with `noDataExpression`, so the parameters it shows and hides can be told apart.

## 4. Parameter conventions

These apply to every resource. Sections 5 and later only list what differs.

**Record pickers.** Every parameter that names an existing record is a resource locator backed by Firefly's autocomplete endpoints.

| Picker | Endpoint | Modes |
|---|---|---|
| Account | `/autocomplete/accounts` (narrowed with `types`) | From List, By ID |
| Bill | `/autocomplete/bills` | From List, By ID |
| Budget | `/autocomplete/budgets` | From List, By ID |
| Category | `/autocomplete/categories` | From List, By ID |
| Currency | `/autocomplete/currencies` | From List, By Code |
| Object Group | `/autocomplete/object-groups` | From List, By ID |
| Piggy Bank | `/autocomplete/piggy-banks` | From List, By ID |
| Recurrence | `/autocomplete/recurring` | From List, By ID |
| Rule | `/autocomplete/rules` | From List, By ID |
| Rule Group | `/autocomplete/rule-groups` | From List, By ID |
| Tag | `/autocomplete/tags` | From List, By Name or ID |
| Transaction | `/autocomplete/transactions` | From List, By ID |

The `-with-code`, `-with-id` and `-with-balance` variants of these endpoints are not used: Firefly III removed them after 6.4.0 (audit evidence 05, F1). The plain endpoints return the same fields.

Inside Transaction → Create and Update, the Account, Bill, Budget, Category and Piggy Bank pickers gain a **By Name** mode. It sends the API's `*_name` field instead of `*_id`; Firefly then creates a missing category or expense/revenue account itself.

Budget limits, available budgets and attachments have no autocomplete endpoint and stay plain ID fields.

**Lists.** `Return All` (default off) and `Limit` (default 50), then a `Filters` collection. No page number.

**Create.** Required fields at the top level, everything else in an `Additional Fields` collection.

**Update.** The record picker plus an `Update Fields` collection. Only keys the user added are sent. No field is ever sent empty by default.

**Dates.** One helper accepts a string, a Luxon `DateTime` (what `{{ $now }}` yields) or a JavaScript `Date`, and formats in the workflow's timezone: `YYYY-MM-DD` for date fields, ISO 8601 with offset for the transaction date. The rules:

- A value that is an instant (a `DateTime`, a `Date`, or text with a UTC offset) falls on the date it has in the workflow timezone. An expression therefore gives the same date at the top level and inside a collection, where n8n hands a `DateTime` over as text.
- Text with a time but no offset is wall-clock time in the workflow timezone. For a date field its date part is used as written; for a date-time field it gets the zone's offset.
- A time skipped by a clock change moves forward by the length of the gap. A time that occurs twice means its first occurrence.
- A plain `YYYY-MM-DD` and any text that is not a date-time pass through for Firefly III to judge. A date that does not exist (30 February) is passed through as well, not rolled over.

**Amounts** are sent as strings. Fields accept a number or a string.

**ID lists and tags** accept a comma-separated string, a number or an array.

**Options.** Per-request switches go in an `Options` collection, including an optional Trace ID (validated as a UUID, read per item).

## 5. First slice in detail

### 5.1 Transaction

**Create**

| Parameter | Notes |
|---|---|
| Input Mode | `Single Transaction` (default), `Multiple Splits`, `JSON` |
| Type | Withdrawal, Deposit, Transfer, Opening Balance, Reconciliation. Wire values come from one mapping table; create and update send `opening-balance`, the list filter sends `opening_balance`. |
| Date, Amount, Description | Required |
| Source Account, Destination Account | Pickers. The list is narrowed by Type: asset and liability accounts where money leaves or arrives, expense or revenue accounts on the other side. |
| Additional Fields | Bill, Budget, Category, Currency, Foreign Amount, Foreign Currency, Tags, Notes, Piggy Bank, Reconciled, Order, External ID, External URL, Internal Reference, the six extra dates, the eight SEPA fields |
| Options | Apply Rules (on), Error on Duplicate (on), Fire Webhooks (on) |

- **Multiple Splits** shows Group Title and a list of splits with the same fields. Group Title is required from two splits up.
- **JSON** takes an array of split objects in API field names. This is the fix for issue #15: n8n discards an expression placed on a list-of-fields parameter, so a dynamic number of splits needs a JSON input.

**Update**

- The same three input modes, with every field optional.
- **Single Transaction mode reads the transaction first.** If it has more than one split, the node stops and tells the user to switch mode. Otherwise it sends the one split with its split ID. Reason: Firefly deletes every split that is not sent back with its ID, and a finance ledger should not lose data silently.
- **Multiple Splits mode** has a Split ID per split (empty means a new split) and a notice that unlisted splits are deleted.
- No piggy bank fields and no Error on Duplicate: the update endpoint does not accept them.

Added in slice 1, from runs against Firefly III 6.4.0 and 6.7.17 (details in `SLICE_1_IMPLEMENTATION_SUMMARY.md`):

- **Multiple Splits and JSON also read the transaction first** when two or more splits come without a group title, or a new split without a type. Newer servers refuse the first; every server refuses the second.
- **A new split** needs a date, an amount, a description and the accounts of its type. The server would drop it and still answer 200.
- **A field left empty is cleared the way the server clears it**: `null`, `[]` for tags, `"0"` for a foreign amount. A field the server cannot clear (date, amount, description, currency, foreign currency) is refused.
- The list of splits is the parameter `updateSplits` here and `splits` on Create.

**Other actions**

| Action | Parameters |
|---|---|
| Get | Look Up By (Transaction ID, Split ID), the ID |
| Get Many | Filter By and its picker (3.2), Return All, Limit, Filters (Type, Start Date, End Date) |
| Search | Query (required, Firefly search syntax, with a link to its documentation), Return All, Limit |
| Delete | Transaction |
| Delete Split | Split ID |
| Get Links | Split ID, Return All, Limit |

### 5.2 Account

| Action | Parameters |
|---|---|
| Create | Name, Type (Asset, Expense, Revenue, Liability). Asset shows Account Role; role Credit Card shows Card Type and Monthly Payment Date; Liability shows Liability Type and Liability Direction (both required), Interest and Interest Period. Everything else in Additional Fields. |
| Get | Account, Options (Balance Date) |
| Get Many | Return All, Limit, Filters (Type, Balance Date) |
| Search | Query, Search In (All, IBAN, ID, Name, Number), Type |
| Update | Account, Update Fields. Create and update have **separate** option lists, because the server accepts different values on each. |
| Delete | Account |

Changed in slice 1: the type on Create is the parameter `accountType` and the type filters are `typeFilter`, so that no value carries over from a transaction, whose `type` holds other values. Update Fields has Liability Direction, which the server accepts although the specification does not list it. Latitude, Longitude and Zoom Level must be set together. Name, Currency, Interest, Monthly Payment Date and Opening Balance Date cannot be cleared.

The option lists for account type, role, liability type and interest period come from the server's validation as recorded in `../audit-2026-12/evidence/05-verify-firefly-server.md`, not from the spec.

### 5.3 System

Get Info (`/about`), Get Current User (`/about/user`, also the credential test) and Run Cron Jobs (`/cron/{token}`, token as a masked parameter).

The masked parameter hides the token in the editor only; n8n stores it in the workflow JSON in plain text (audit D20). The slice 0 review recommended an optional field on both credentials instead; the owner decided on 2026-12-11 to keep the masked parameter.

## 6. Output

- **One item per record.** A list response becomes one item per element; pagination metadata is not returned.
- **Output mode** on Get, Get Many and Search: `Simplified` (default), `Raw`, `Selected Fields`. This is n8n's convention for nodes usable as AI tools.
  - Simplified: `id` plus the record's attributes at the top level, without `links` and without keys whose value is `null`.
  - Raw: the record as Firefly returns it (`type`, `id`, `attributes`, `links`).
  - Selected Fields: `id` plus the named top-level fields. A named field stays when it is `null`, so every item has the same keys. Fields is required in this mode.
- **Transactions.** One item per transaction, with its splits in `transactions`. An option `Split Out Splits` emits one item per split instead, each carrying the transaction ID and group title. See open question 1.
- **Delete** returns `{ "deleted": true }`. **Trigger** returns `{ "success": true }`. Never the empty body. **Run Cron Jobs** returns Firefly's own result, which lists each job and whether it ran.
- **A failed item** under continue-on-fail becomes `{ "error": "<message>" }`, paired to its input item. That single key is the only shape every supported n8n version routes to the error output with the input fields merged in; setting `error` on the item itself makes n8n 2.x and later replace the JSON. Validation errors therefore carry the failing fields in the message.
- **Export Data** returns the CSV as a binary property.
- **Paired items** are set by the router on every output item.

## 7. Transport

One module, `transport/index.ts`, used by actions and by the pickers.

| Concern | Rule |
|---|---|
| Helper | `httpRequestWithAuthentication` with the credential type chosen by the `authentication` parameter |
| URL | `{baseUrl}/api/v1/` plus path segments. Every segment goes through `encodeURIComponent`; an empty segment, `.` or `..` is rejected before the request. |
| Query | `undefined` and empty strings dropped; booleans sent as `true` / `false` strings; arrays as `name[]` |
| Body | JSON on POST and PUT only. Nothing on GET and DELETE. |
| Base URL | Trimmed; trailing slashes and a pasted `/api` or `/api/v1` removed; a sub-folder kept. A user name, a query or a fragment is rejected before any request. |
| Redirects | Never followed, on any method. A proxy that answers a write with a redirect to a login page must fail, not succeed; and n8n forwards every header except `Authorization` and `Cookie` to the redirect's host, which would leak the credential's custom headers. |
| Non-JSON success | A 2xx reply that is not JSON on a JSON endpoint is an error ("a login page or proxy answered instead of Firefly III") |
| TLS | "Ignore SSL Issues" on either credential is passed to the helper explicitly |
| Empty reply | 204 yields no body; the action supplies the fixed output from section 6 |
| Errors | Thrown as a new `NodeApiError` with the item index (n8n's own error cannot be re-wrapped, and carries the request headers). Message from Firefly's `message`. For a validation error the message is "Firefly III rejected the data:" plus the `errors` map (field → messages), because the message is all an AI agent or an error item shows. An error status with a body that is not JSON is reported as not coming from Firefly III. No request address appears in any error text. |
| 401 | n8n repeats a request answered with 401 once for every credential type; for OAuth2 it refreshes the token first. `ignoreHttpStatusErrors` must not be used, since the refresh only happens when the request throws. |
| All pages | A helper asks for page 1, 2, … until `meta.pagination.total_pages` or the limit is reached. An endpoint without pagination metadata is treated as one page. A reply that reports another page than the one asked for is an error, not a reason to go on. |

The three redirect, TLS and empty-reply rules exist because the newer n8n request helper behaves differently from the deprecated one version 1 uses. The audit reproduced each difference.

## 8. Credentials

| Credential | Fields | Notes |
|---|---|---|
| `fireflyiiiApi` (new) | Base URL, Access Token, Custom Headers (name and value pairs), Ignore SSL Issues | Custom headers cover Cloudflare Access (`CF-Access-Client-Id`, `CF-Access-Client-Secret`). A custom header never replaces `Authorization`, a header the request sets, or `Host`, `Content-Length`, `Transfer-Encoding` and `Connection`. Test request: `GET /api/v1/about/user`, redirects not followed. |
| `fireflyiiiOAuth2Api` (existing) | Same fields, plus Ignore SSL Issues | Type name kept so saved connections survive. The node reports a credential that was never connected before it sends anything. |

The node's `authentication` parameter chooses between them and defaults to Access Token. The README recommends the token and explains when OAuth2 cannot work.

### 8.1 Review of the existing credential file

The file was reviewed on 2026-12-11. Until then a global Claude Code deny rule blocked every path containing "credentials"; the owner approved narrowing it. All findings are handled in slice 0.

| Finding | Action |
|---|---|
| It extends n8n's `oAuth2Api` with the PKCE grant, header authentication and an empty scope. Type name `fireflyiiiOAuth2Api`. | Keep. |
| It has no "Ignore SSL Issues" switch. n8n's base OAuth2 credential marks that field `doNotInherit`, so a credential that extends it does not get it. OAuth2 against an instance with a self-signed certificate cannot work today. | Add a boolean named `ignoreSSLIssues`. n8n's own OAuth2 code reads that name for the token exchange; the transport passes it on for API calls. |
| Authorization URL and Access Token URL default to a placeholder host, so the user types the host three times. | Keep both fields, because they can differ: the browser opens the first and the n8n server calls the second (closed issue #12). Rewrite the hints to say so. The defaults are now empty with a placeholder: the old default host is a domain anyone can register, and a field left at it would send the authorization code and client secret there. |
| Client Secret is marked required. Firefly III can issue public (non-confidential) clients, which have none. | Still required. The token refresh works with an empty secret (checked against n8n-core 3.5.5); the connect step lives in n8n's server package and is checked in the live tier (section 16). |
| `typeOptions.regex` on Base URL is not an n8n option and does nothing. | Remove it. The transport strips a trailing slash anyway. |
| The display name says "FireFly III"; the notice field is named `API URL & Permissions`; a comment says `extends` is not needed, which is wrong; the file fails the Prettier check. | Fix. None of these is stored in saved credentials. |
| The project's own lint passes on the file. The n8n scanner's credential rules have still not been run on it. | Covered by the scanner step in slice 0's CI. |

## 9. Code layout

```
icons/fireflyiii.svg        shared by the node and both credentials
nodes/FireFlyIII/           folder name kept from version 1
  Fireflyiii.node.ts        description, methods, execute() → router
  actions/
    router.ts               the only item loop: try/catch, continue-on-fail, paired items
    <resource>/
      index.ts              the resource's operations and fields
      <operation>.ts        description + execute(this, itemIndex) → plain objects
  transport/index.ts        request, all-pages, binary download
  methods/listSearch.ts     one search function per picker
  helpers/
    descriptions.ts         shared parameters: Return All, Limit, Output, Trace ID
    locators.ts             picker factories and readers
    output.ts               simplify, selected fields, split out
    params.ts               typed parameter readers
    values.ts               dates, amounts, ID lists
credentials/
  FireflyiiiApi.credentials.ts
  FireflyiiiOAuth2Api.credentials.ts
test/
  unit/                     pure helpers, and the request built per action (fake context)
  integration/              the built node inside n8n-core against a local mock server
  support/                  fake context (.ts); mock server and n8n harness (.mjs)
```

Test support that needs Node built-ins is written as `.mjs`: the n8n lint rules forbid those imports in every `.ts` file of the package, tests included.

Rules:

- An operation returns plain objects. Only the router creates n8n items.
- Get, Delete and unfiltered Get Many are produced from a small per-resource definition (path, picker, filters). Create, Update and anything with logic are written by hand.
- Parameters are read through typed readers, not `as` casts. The audit traced three defects to casts.
- No runtime dependencies. Dates are formatted without importing Luxon.

## 10. Old nodes and migration

- n8n hands a node saved by 1.x to the version 2 code, because a single-version node answers for every saved version. `execute()` therefore starts by checking the saved version and throws: "This node was created with n8n-nodes-fireflyiii 1.x. Replace it with a new Firefly III node, or reinstall version 1.1.0." When the node is set to continue on error it returns one error item per input item instead: n8n passes the input through unchanged when such a node throws, and the workflow would go on as if the call had worked.
- `MIGRATION.md` is written from `V1_TO_V2_MAP.md`.
- The README gets a "Upgrading from 1.x" section at the top.
- A last 1.x release, 1.1.1, carries two one-line changes: Trigger Rule Group sends its filters as query parameters, and the `preinstall` script is removed. Both edits were made on 2026-12-11 and checked (the action now sends `start`, `end` and `accounts` in the query string, as Trigger Rule does). They were published as 1.1.1 on 2026-12-11 from `master`, through a GitHub Actions workflow with npm trusted publishing and provenance.

## 11. Acceptance checklist

Each row is a test that must exist before 2.0.0. IDs refer to the audit.

| Audit ID | Version 2 requirement |
|---|---|
| D1 | Rule Group → Trigger sends start, end and accounts in the query string |
| D2 | One failing item does not stop the others; continue-on-fail emits an error item paired to its input |
| D3 | Create and Update Transaction send `opening-balance`; the list filter sends `opening_balance` |
| D4, D11 | A liability account can be created; no account option is offered that the server rejects on that action |
| D5 | A tag named `#vacation` reaches `/tags/%23vacation`; `../accounts/5` as an ID is rejected |
| D6 | Balance Date is sent as `date=YYYY-MM-DD` |
| D7, D17 | An update sends only the fields the user added |
| D8 | No action returns an item without JSON |
| D9 | An open-ended recurrence can be created (`repeat_until: null` on create only, when no end condition is set) |
| D10 | `{{ $now }}` and `{{ $today }}` work in every date field |
| D12, D18, D19 | Every field shown reaches the wire, and every field read exists in the form. Create and update have separate field sets. |
| D13 | Get Insight offers only the 24 combinations that exist |
| D14 | Pagination is sent wherever the endpoint supports it and not offered where it does not |
| D15, D16 | ID lists accept numbers and arrays; Trace ID is per item and validated |
| D21 | The packed tarball contains `dist`, the README, the licence and `package.json`, and nothing else |

Server behaviours where the spec is wrong and must not be followed (audit section 4.3): budget auto-period `half_year`; piggy bank `accounts[].account_id`; a currency required on piggy bank create; `name` not required on updates.

## 12. Tests

| Tier | What it proves | How |
|---|---|---|
| Unit | Each action builds the right method, path, query and body | A fake execution context; one or more cases per action; section 11 rows included |
| Integration | The transport behaves on 204, 422, a redirect, a self-signed certificate, an HTML 200 and an OAuth2 token refresh; error items reach the error output with their input fields | The built node inside n8n-core's real execution context and workflow engine, against a local mock server. Runs against the n8n-core in `devDependencies` only; the oldest supported n8n is covered by the live tier. |
| Live | The node works against real Firefly III | `pnpm test:live`: the built node inside n8n-core against one fresh Firefly III per version in Docker (6.4.0 and the latest by default). Run before each beta and release; not part of CI. |

The scanner (`@n8n/scan-community-package`) and a packed-tarball check run in CI.

## 13. Tooling and release

- `@n8n/node-cli`, ESLint 9 flat config, strict TypeScript. Gulp, `tslint.json`, the empty `index.js` and the `preinstall` script are removed.
- `package.json`: real author, homepage and repository; a `files` allow-list; `n8n-workflow` as a peer dependency. The n8n lint rules require the peer range to be exactly `*`, so the minimum n8n version (1.85) is stated in the README instead. As released: 1.93, the first version whose installer leaves the peer dependency out (seen with a real install on 1.92.0 and 1.93.0; summary of slice 6).
- GitHub Actions: `ci.yml` (format, lint, types, build, tests, scanner, tarball listing) and `publish.yml` (npm publish with provenance, on a `v*.*.*` tag).
- Releasing: `npm version <new version>` and `git push --follow-tags`, as for 1.x. `n8n-node release` cannot be used locally because it insists on a branch named `main`; inside GitHub Actions the same command lints, builds and publishes.
- Betas go to the `next` dist-tag: the publish workflow sets it for any version with a hyphen. `latest` moves to 2.0.0 only after the live tier passes.
- `CHANGELOG.md` starts at 2.0.0 and is written by hand.
- The TypeScript build cache (`tsconfig.tsbuildinfo`) is no longer emitted; it made up two thirds of the published size.

## 14. Slices

Effort: S is under a day, M is one to three days, L is more than three. These are estimates.

| Slice | Contents | Effort | Ships as |
|---|---|---|---|
| 0. Foundation | Tooling, CI, transport with integration tests, both credentials, router, old-node check, output and value helpers, picker infrastructure | L | — |
| 1. Daily use | Transaction, Account, System | L | `2.0.0-beta.1` |
| 2. Classification and budgets | Category, Tag, Budget, Budget Limit, Available Budget, Bill | M | `2.0.0-beta.2` |
| 3. The rest of today's coverage | Piggy Bank, Object Group, Recurrence, Rule, Rule Group, Report, Attachment | L | `2.0.0-beta.3` |
| 4. Requested features | Rule and Rule Group create, update, delete (#14); Exchange Rate and Currency (#16) | L | `2.0.0-beta.4` |
| 5. Files and reporting | Attachment create with upload, download, get, update, delete; Report → Get Summary and Get Chart; Transaction Link as its own resource | L | `2.0.0-beta.5` |
| 6. Trigger | A "Firefly III Trigger" node on Firefly's webhooks, with signature verification | M | `2.0.0-beta.6` |
| 7. Release | README, `MIGRATION.md`, scanner clean, provenance, submission for n8n verification | M | `2.0.0` |

There is no cut line: 2.0.0 ships when all slices are done. The betas are what keep that affordable, since slice 1 already covers the owner's own workflows.

As built: no beta was published per slice. The owner decided on 2026-12-11 to finish every slice first and push once.

Slices 4 to 6 each get their own short design note before they start, in this folder. Three server facts from the audit apply to them:

- **Rules.** Trigger keyword `notes_start` became `notes_starts`, and the trigger type gained `manual-activation`.
- **Exchange rates.** `date` is required when storing a rate.
- **Webhooks.** The server must have them enabled (`ALLOW_WEBHOOKS`, off by default; the endpoints answer 404 otherwise). Create with the plural fields `triggers`, `responses`, `deliveries`; the spec's singular form is rejected. The `Signature` header is an HMAC SHA3-256 over `timestamp.rawBody`.

Total effort is roughly six weeks of focused work. That is an estimate.

## 15. Owner's decisions

Draft 1 asked five questions. The owner answered "OK for all; lets have 2.0.0 covers everything" on 2026-12-11.

| Question | Decision |
|---|---|
| Transaction output | One item per transaction with its splits nested, plus a `Split Out Splits` option that emits one item per split |
| Error on Duplicate | On by default, as in version 1. The server's own default is off; the field description says so. |
| Issues #14 and #16 | In 2.0.0, along with everything else in the audit (section 14) |
| n8n verification | Submit through the Creator Portal as part of the 2.0.0 release |
| Final 1.1.1 | Yes (section 10) |

## 16. To verify during implementation

These are design assumptions, not established facts.

- How the editor displays a node saved by 1.x once only version 2 exists.
- ~~That pickers work inside the splits list and can read the split's Type to narrow accounts.~~ Settled in slice 1: they do, inside n8n-core and against both servers. Nobody has clicked one in the editor yet.
- ~~The exact `types` values `/autocomplete/accounts` accepts.~~ Settled in slice 1: the account type names of the API (`Asset account`, `Expense account`, `Revenue account`, `Cash account`, `Loan`, `Debt`, `Mortgage`), as one comma-separated value.
- That the credential test request sends the custom headers. It goes through the credential's `authenticate` function, which the integration tests cover; the test button itself needs a running n8n.
- That the credential test fails on a web page answered with HTTP 200. A declarative test only fails on an error status, so it probably passes; check in the live tier.
- That n8n's PKCE flow accepts an empty client secret, so Client Secret can become optional on the OAuth2 credential. The refresh step does (slice 0); the connect step is unchecked.
- ~~How the request helper serialises array query parameters (`accounts[]`).~~ Settled in slice 0: the transport writes the query string itself (`name[]=a&name[]=b`) and n8n sends it unchanged. The two parameters the spec marks `explode: false` (`types` on autocomplete, `accounts` on export) must be passed as one comma-separated string.
- Whether dropping `null` keys in Simplified output suits real transaction data. Still open after slice 1: it needs one of the owner's workflows.

## Sources

| Source | Used for |
|---|---|
| `../audit-2026-12/AUDIT_REPORT.md` and its `evidence/` folder | Defects, server behaviour, n8n platform rules, transport differences |
| `V1_TO_V2_MAP.md` | The 89 → 71 mapping, generated from the built 1.1.0 description |
| `../../docs/firefly-iii-6.4.0-v1.yaml` | Endpoints, query parameters, autocomplete, schemas |
| n8n `useActionsGeneration.ts` (editor source, read 2026-12-11) | How the Actions panel groups entries |
| `n8n-nodes-firefly-iii-full` 0.1.1 on npm (read as text, 2026-12-11) | Competing package profile |
