# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is an n8n community node package that integrates with **Firefly III**, a self-hosted personal finance manager. The node manages transactions, accounts, budgets, categories, tags, rules and other Firefly III resources from n8n workflows. A second node, Firefly III Trigger, starts a workflow when Firefly III sends a webhook message.

**Version 2 is a rewrite, released as 2.0.0 on 2026-12-11.** It is not compatible with version 1 (npm 1.1.x, the tag `v1.1.1`). It has nineteen resources with 100 operations, which cover everything version 1 did and add writing rules, currencies, exchange rates, transaction links, attachment upload and download and the report summary and charts, and the trigger node. It was built in eight slices, 0 to 7; the last one was the release.

- Design: `.claude/tasks/v2/DESIGN_V2.md` (resources, conventions, transport, slices)
- Status: `.claude/tasks/v2/SLICE_<n>_IMPLEMENTATION_SUMMARY.md`, one per slice
- Why: `.claude/tasks/audit-2026-12/AUDIT_REPORT.md` (the audit of version 1)

**Key Technologies:**
- TypeScript (strict mode), no runtime dependencies
- `@n8n/node-cli` (build, lint, dev), ESLint 9 flat config, Vitest
- n8n 1.93 or later (the node runs from 1.85, but the installer of 1.85 to 1.92 fails on the peer dependency `n8n-workflow`); Firefly III REST API v1 (6.4.0 or later)
- Two credentials: Personal Access Token (default) and OAuth2 (PKCE)

## Development Commands

```bash
pnpm install        # pnpm is required

pnpm build          # n8n-node build: compile to dist/ and copy icons
pnpm dev            # n8n-node dev: n8n in a container with this node linked
pnpm start          # build + restart the n8n-dev Docker container + tail logs

pnpm lint           # n8n-node lint (strict mode; the config must stay the default)
pnpm lint:fix
pnpm format         # prettier over nodes, credentials and test
pnpm format:check
pnpm typecheck      # sources and tests
pnpm test           # builds first, then unit and integration tests
pnpm test:unit      # unit tests only, no build needed
pnpm test:live      # builds, then runs the node against Firefly III in Docker (6.4.0 and latest)

pnpm dlx @n8n/scan-community-package@1 .   # the checks n8n runs before verifying a package
```

Before calling work done, run `pnpm format:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test`. Run `pnpm test:live` as well when a request or a field changed, and before each beta and release. It needs Docker and takes about four minutes; `FIREFLY_LIVE_VERSIONS` picks the image tags and `FIREFLY_LIVE_KEEP=1` leaves the servers running. The servers reach the listener of the webhook tests through `host.docker.internal`, which listens on `0.0.0.0`.

## Code Layout

```
icons/fireflyiii.svg          shared by the node and both credentials
nodes/FireFlyIII/
  Fireflyiii.node.ts          description, methods, execute() → router
  FireflyiiiTrigger.node.ts   the trigger: description, the webhook's lifecycle methods, webhook()
  trigger/
    settings.ts               Events, Payload and Options, read and checked
    lifecycle.ts              checkExists, create and delete of the webhook in Firefly III; what the node knows of it, in static data
    receive.ts                one message: signature, age, then the items
    output.ts                 the Simplified and Raw items of a message
  actions/
    router.ts                 the only item loop: try/catch, continue-on-fail, paired items
    <resource>/index.ts       the resource's Operation options, fields and handlers
    <resource>/<operation>.ts description + execute(this, itemIndex) → plain objects
  transport/index.ts          every request: URL, query, headers, errors, all pages
  methods/listSearch.ts       one search function per record picker
  helpers/
    descriptions.ts           shared parameters: Return All, Limit, Output, Trace ID
    fields.ts                 field tables: parameter, API key, conversion and clearing rule
    files.ts                  a record that carries files; the router stores them as binary data
    locators.ts               record picker factory and readers
    output.ts                 Simplified / Raw / Selected Fields
    location.ts               latitude, longitude and zoom level come together (accounts, tags)
    params.ts                 typed parameter readers that name the field in their error; `asRows` for the rows of a list in the form
    ranges.ts                 Start Date and End Date: read, refuse text that is no date and a start after the end, fill a missing end
    signature.ts              the Signature header of a webhook message: parse, HMAC SHA3-256, age
    values.ts                 dates, amounts, lists (pure functions)
credentials/
  FireflyiiiApi.credentials.ts        access token, custom headers, Ignore SSL Issues
  FireflyiiiOAuth2Api.credentials.ts  OAuth2 with PKCE
test/
  unit/                       helpers, and the request each action builds (fake context)
  integration/                the built node inside n8n-core against a local mock server
  live/                       the built node against real Firefly III servers (pnpm test:live)
  support/                    fake-context.ts, fake-trigger.ts, mock-server.mjs, webhook-routes.mjs, n8n-harness.mjs, trigger.mjs
.claude/docs/firefly-iii-6.4.0-v1.yaml   OpenAPI spec of Firefly III API v1
```

## Rules for the Node Code

- **An operation returns plain objects.** Only the router creates n8n items, pairs them with their input item, and handles continue-on-fail. An operation that has a file returns a `RecordWithFiles` (`helpers/files.ts`), and the router stores the bytes.
- **Every request goes through the transport** (`apiRequest`, `apiRequestNoContent`, `apiRequestAllItems`, `apiRequestFile`, `apiRequestUpload`). Pass path segments as an array; the transport encodes each one. Never build a URL by hand.
- **Read parameters with the readers in `helpers/params.ts` and `helpers/locators.ts`**, not with `as` casts. A parameter holds whatever an expression evaluated to.
- **Dates and amounts go through `asDate`, `asDateTime` and `asAmount`.** `{{ $now }}` arrives as a Luxon `DateTime`, not a string. A date for a query string goes through `asQueryDate` (`helpers/ranges.ts`): in a query the server often takes text it cannot read as a date without an error, and answers with an empty or an unfiltered list.
- **Every parameter that names a record is a record picker** (`recordLocator`) backed by an `/autocomplete/*` search.
- **An update sends only the fields the user added.** No field is sent empty by default.
- **The fields of a resource are declared once, in a field table** (`helpers/fields.ts`). A field that was added and left empty is cleared the way its `clear` rule says: `null` by default, a special value, or a refusal when the server cannot clear it. Take the rule from a real server, not from the specification.
- **An options parameter never shares its name with one that offers other values**, in the same place of another resource or operation. n8n keeps the value when the user switches, and it would not be among the new options.
- **An action label has no article** ("Create account"), and the description of an operation names its resource. n8n's UX guidelines ask for both; `test/unit/node.test.ts` checks the first.
- **A message or a description names a parameter or a field in single quotation marks** (`'Start Date' must not be after 'End Date'`), which n8n's UX guidelines ask for as well. The readers put the marks around the label they are given (`quoted` in `helpers/params.ts`), so pass the bare name; a label that says where it is goes as `{ name, where }`. A picker is named after its record, so its message speaks of "the ID in 'Account'"; a parameter that takes an ID as text is read with `asEnteredId` and named whole (`'Split ID'`). Option values, values the user gave and the server's own sentences get no marks.
- **No secret and no request address in an error message.**
- **No source file is named `test.ts`.** The n8n lint rules take it for a leftover. The Test operations are `testRule.ts` and `testRuleGroup.ts`.
- **No new runtime dependencies**, and none of Node's built-in modules (`node:*` imports) or the globals `process`, `setTimeout` and `globalThis`: the n8n lint rules forbid them in every `.ts` file of the package. The one exception is `node:crypto`, which the rules allow and `helpers/signature.ts` needs. Test support that needs the others is written as `.mjs`. The rule against hard-coded secrets reads test files too, so captured webhook messages are in `test/support/webhook-messages.json`.
- **The trigger checks the signature of every message, over the bytes that arrived**, never over JSON that was parsed and written again. There is no switch for it. The secret of a webhook is kept in the static data of the workflow only, by the address of the webhook. A workflow has a production and a test address; the entry of the test address is marked `test`, a new entry takes the place of the others of its kind, and the `webhooks` object is replaced as a whole on each write, which is the change n8n saves. A message is accepted with the secret of the webhook of its own address only. The node never changes or deletes a webhook that sends to another address, so `delete` reads the list first. `delete` never throws: it writes to the log and returns `false`.
- Throw `NodeOperationError` or `NodeApiError` with `itemIndex`. Inside a `catch`, the lint rules do not allow `throw error` or `throw new Error()`.

### Adding a Resource or Operation

1. Read the resource's section in `DESIGN_V2.md` and the endpoint in the OpenAPI spec. Where the two disagree with the server, the audit's section 4.3 says which is right.
2. Add `actions/<resource>/<operation>.ts` with a `description` and an `execute`, and list it in `actions/<resource>/index.ts`.
3. Register the resource in `actions/router.ts` and in the Resource options of `Fireflyiii.node.ts`. `test/unit/node.test.ts` fails if the two disagree, if an operation has no `action` label, or if options are not in alphabetical order.
4. Add unit tests for the request each operation builds, an integration test for behaviour that depends on n8n, and a live test file in `test/live/` for what the server does with it. Live test files share the servers, so the names of the records in a file start with a prefix of its own.
5. Slices 4 to 6 need a short design note in `.claude/tasks/v2/` first.
6. When a slice is done, write `.claude/tasks/v2/SLICE_<n>_IMPLEMENTATION_SUMMARY.md`: what exists, which checks ran with their results, what differs from the design, and what is still open.

### Facts About n8n That Shaped the Transport

Checked against n8n-core 3.5.5; see the design, section 7.

- `httpRequestWithAuthentication` always throws its own `NodeApiError`, which cannot be re-wrapped. The transport builds a new one.
- n8n repeats a request answered with 401 once. For OAuth2 it refreshes the token first, but only when the request throws, so `ignoreHttpStatusErrors` must not be used.
- Redirects are never followed. n8n would forward the credential's custom headers to the redirect's host, and a redirected write would be reported as a success.
- Only `skipSslCertificateValidation: true` turns certificate checks off.
- A continue-on-fail item must be `{ json: { error }, pairedItem }` and nothing else, to reach the error output on every supported n8n version.
- When a node set to continue throws, n8n passes its input items on unchanged.
- A trigger with a webhook (read in the server's source and seen in n8n 1.85.0 and 3.5.6): `checkExists` and `create` run in the mode `trigger`, and in `manual` for "Listen for test event"; `delete` runs in `internal` for both; a message arrives in `webhook`, and in `manual` at the test address. In a webhook call `getNodeWebhookUrl` always gives the production address. When `create` throws, n8n runs `delete` with the static data it had saved. When `delete` throws, 1.85.0 deactivates the workflow but keeps the address registered and goes on starting the workflow; 3.5.6 calls `delete` three times and then gives the webhook up.
- Installing from the interface (seen in n8n 1.93.0 and 3.5.6 with 2.0.0-beta.1): since 3.0.0 `N8N_UNVERIFIED_PACKAGES_ENABLED` is `false` unless set, and n8n then refuses a package it has not verified ("not vetted for installation"). A pre-release is installed as `n8n-nodes-fireflyiii@<version>`. A package that is installed is not installed again in another version: uninstall it first. After that, 1.93.0 goes on serving the old node until n8n restarts, because the file has the same path; 3.5.6 serves the new one at once.
- Of an activation that failed, n8n shows half of the error: 1.85.0 the description of a `NodeApiError` alone, 3.5.6 the message alone. So in a lifecycle method the transport repeats the message in the description, and a `NodeOperationError` there says what to do in its message. 3.5.6 activates in the background: the call returns before `create` has run, and a workflow whose activation failed stays marked as active.

## Firefly III API Gotchas

- **Transaction types.** Withdrawal: asset → expense. Deposit: revenue → asset. Transfer: asset → asset. The API value for an opening balance is `opening-balance` on create and update, and `opening_balance` in the list filter.
- **Splits.** One transaction holds one or more journals (splits). On update, give `transaction_journal_id` to change a split and leave it out to add one. A split that is not sent back with its ID is deleted. See [Firefly III API special cases](https://docs.firefly-iii.org/references/firefly-iii/api/specials/).
- **Updating splits.** Newer versions (seen on 6.7.17) answer 422 to two or more splits without `group_title`, even when the transaction has one. A new split needs `type`. A new split that lacks an account its type needs is dropped, and the answer is still 200. Splits come back in another order than they were sent.
- **Clearing a field on update.** `null` clears most fields and `[]` clears tags. It is refused or ignored for a transaction's date, amount, description and currencies, and for an account's name, currency, interest, monthly payment date and opening balance date. Only `foreign_amount: "0"` removes a foreign amount, together with its currency.
- **Lists of an account and of a bill.** Newer versions read `types` instead of `type`, return every type without it (`types=default` gives withdrawals, deposits and transfers), and answer 422 to a date range with one end or with the same day at both ends. `/recurrences/{id}/transactions` on 6.4.0 returns every transaction when the recurrence has created none.
- **Tags in a path.** `/tags/{x}` looks for a tag named x before it tries the ID x, so the tag picker stores the name. A name with a slash cannot be used in a path, encoded or not: `actions/tag/segment.ts` looks up its ID, asks `/tags/{ID}` which tag that reaches, and refuses when it is another one. The tag search cannot answer that: it returns at most 50 of the tags that have the text in their name.
- **Updating a tag** removes its location unless the location is sent again. Accounts keep theirs.
- **Category sums** (`spent`, `earned`, `transferred`) are reported only when both `start` and `end` are given, on Get and on the list. One end alone gives `null` without an error.
- **Bills.** `repeat_freq` takes `weekly`, `monthly`, `quarterly`, `half-year` and `yearly`. A bill created without `active` is inactive. `order` is ignored on create. An end date or an extension date cannot be removed, and 6.4.0 cannot clear the notes. Payment dates need `start` and `end` together; newer versions answer 422 to the same day at both ends unless `end` is `YYYY-MM-DD 23:59:59`.
- **Budgets.** Auto-budget type, amount and period go together: the server drops or ignores a part sent alone, and answers HTTP 500 to some combinations. The period is `half_year`, the type also takes `adjusted`. `order` is ignored. An unknown currency code becomes the primary currency without a word. `spent` needs `start` and `end`.
- **Budget limits.** A date that crosses the other on update is stored and answered with HTTP 500, so the node reads the limit first. `/budget-limits` needs a range with two ends on 6.4.0; the same day at both ends needs `end` as `YYYY-MM-DD 23:59:59` on newer versions. Available budgets follow the limits and cannot be written.
- **Rules and rule groups.** Test and trigger read `start`, `end` and `accounts[]` from the query string only; dates in a body are ignored and the rule runs on everything. `accounts=1,2` gives HTTP 500. A test ignores `limit` and `page`, and on 6.4.0 it finds nothing without accounts. A group without rules gives HTTP 500.
- **Writing rules.** The trigger and action keywords come from the server's configuration (`actions/rule/keywords.ts`), not from the specification, which lists actions the server refuses. Every trigger and action needs the `value` key: without it an action gives HTTP 500 on create and a trigger on update. A trigger that takes no value is stored with `"true"` and takes nothing else; six of them have a second name that is not offered (`TRIGGER_ALIASES_WITHOUT_VALUE`). On update, `triggers` and `actions` each replace the whole list, and a list that is not sent is kept. 6.4.0 stores a replaced action inactive unless `active` is sent, and on update takes no `trigger` but `store-journal`. The API creates a rule non-strict. Deleting a rule group deletes its rules.
- **Accounts.** `liability_direction` is accepted on update, and a new opening balance for a liability without it gives HTTP 500. Latitude, longitude and zoom level are stored only together. The account number is searched as a whole.
- **A fresh server for tests.** Newer versions need `php artisan passport:client --personal` before a personal access token can be created.
- **Dates.** `YYYY-MM-DD` for date fields; ISO 8601 with offset for the transaction date.
- **Query parameters.** Booleans are the strings `true` and `false`. Lists are `name[]=a&name[]=b`, except `types` on autocomplete and `accounts` on export, which are one comma-separated value.
- **Writes need `Content-Type: application/json`**, even without a body, or the server answers 415.
- **Removed endpoints.** `/autocomplete/currencies-with-code`, `transactions-with-id` and `piggy-banks-with-balance` do not exist in newer versions. Use the plain ones.
- **Object groups** cannot be created directly. Creating a bill or piggy bank with `object_group_title` creates the group. A group that has lost its last member stays, whatever the documentation says. Only `title` and `order` can be updated. Deleting a group takes its piggy banks out but not its bills, and on 6.4.0 such a bill and the whole list of bills then answer HTTP 500, so the node takes the bills out first.
- **Piggy banks.** The accounts are a list of `account_id` entries, and only asset accounts and liabilities are taken (HTTP 500 otherwise). The currency goes as `transaction_currency_id`: given a code, the server stores the primary currency. An update must send the accounts again (6.4.0 answers 422 without them, and an account that is not listed is taken off), and on 6.4.0 the target date with a start date. 6.4.0 with SQLite answers HTTP 500 to an update that lists an account the piggy bank already has, after it has saved the other fields. `object_group_title: null` takes a piggy bank out of its group on newer versions only. A target date is compared with the start date only when both are sent, so the node sends the stored one along.
- **Recurrences.** Every update must carry `transactions`, each with its ID: one that is not sent back is deleted. Accounts are taken by ID only: a name gives HTTP 500 on 6.4.0 and a cash account on newer versions. A category, budget, bill or piggy bank given by name is ignored. A transfer takes asset accounts only. `repeat_until` and `nr_of_repetitions` exclude each other. A repetition's `moment` is always text. The list takes no filter. Trigger needs `date` in the query and answers with an empty list when nothing was due. A foreign amount that is removed leaves its currency behind, and a new one needs its currency again (422).
- **Export and insight.** `/data/export/piggy-banks` answers HTTP 500 once a piggy bank exists. The transaction export takes `accounts` as one comma-separated value, needs both ends of a range, and refuses the same day at both ends. `/insight` has 24 pairs of scope and group; the other twelve answer 404. An insight needs `start` and `end`. The CSV files are written as PHP writes them: a quote is doubled, but a quote after a backslash is written once.
- **Summary and charts.** Both need `start` and `end`, and take no date after 2038-01-16. `/summary/basic` answers 422 to the same day at both ends on 6.4.0 and takes `end` as `YYYY-MM-DD 23:59:59` on both; `currency_code` narrows it on 6.4.0 only, so the node narrows it too. Of the four charts, budget and category overview answer 422 to the same day twice on newer versions and take the end with a time on both; account overview and balance take the same day twice, and 6.4.0 answers HTTP 500 to them when the end has a time. Only those two read `period`, `preselected` and `accounts[]`; `preselected` takes `all`, `assets` and `liabilities` (not `empty`) and wins over `accounts[]` without a word. 6.4.0 gives the account balances by day, whatever the period.
- **Webhooks.** Off unless turned on: up to 6.4.x with `ALLOW_WEBHOOKS=true` in the environment, in newer versions with the administrator's setting `configuration.allow_webhooks`, of which the variable is only the default. Off, every `/webhooks` address answers a plain 404. Create and update take the lists `triggers`, `responses` and `deliveries`, by name, and an update needs all three every time; the specification lists the singular keys, which give 422. `active` is false unless sent. The title is unique per user (422). The ID of a webhook that is gone gives 404 on 6.4.0 and 401 on newer versions, as a revoked token does, so the node reads the list. Newer versions refuse a URL whose host does not resolve to an IPv4 address on the server (422), and a message whose host does not resolve when it is sent is marked as sent and never arrives. A message is signed in the `Signature` header, `t=<unix seconds>,v1=<hex>`: an HMAC SHA3-256 with the secret of the webhook over the timestamp, a dot and the body, which writes `/` as `\/` and every character outside ASCII as `\uXXXX`. Messages go out at once; one that was refused is sent again only when something else happens or the cron job runs, three times in all, and each attempt has a new timestamp. A webhook for `ANY` names the real event in `trigger`. Newer versions send a deleted transaction without its splits and its `ACCOUNTS` as `[]`. A budget limit: 6.4.0 sends `STORE_UPDATE_BUDGET_LIMIT` with the limit when it is created or changed and nothing when it is deleted; newer versions send it all three times, with the budget and without the limit. In a transaction message `id` and `user` are numbers.
- **Attachments.** Made in two steps: `POST /attachments` for the record (`filename`, `attachable_type`, `attachable_id`), then `POST /attachments/{id}/upload` for the bytes, as `application/octet-stream` (6.4.0 answers 415 to any other type). `attachable_type` is `Account`, `Bill`, `Budget`, `Category`, `PiggyBank`, `Tag` or `TransactionJournal`, with capitals. `Transaction` is taken too, but it is not the transaction of the API, so the node sends the journal of a split. A tag goes by its ID. The server works the type of a file out from its bytes and answers 422 with `[]` as its whole answer to an empty file and to a type outside its list: CSV, archives, scripts, audio and video, and XML on 6.4.0. Over 100 MB the Docker image answers 413 with a page of nginx (6.7.17) or HTTP 500 "The POST data is too large" (6.4.0). A record without a file answers HTTP 500 to a download. A download says `application/octet-stream` for every file and garbles a name that is not ASCII, while the record has the type and the name; the record keeps a name with its folders, so the node takes the last part. File name, title and notes cannot be cleared. n8n leaves an empty `Buffer` out of a request.
- **Transaction links.** A link joins two splits (journals), not two transactions: `inward_id` and `outward_id` are journal IDs, and `/transaction-journals/{id}/links` lists the links a journal has on either side. The node calls a journal ID a Split ID, and without one it takes the split with the lowest ID, because the splits of a transaction come back in another order than they were created in. `inward_id` is stored as the source of the link, and Firefly III shows the outward phrase of the type on it: the inward transaction "(partially) refunds" the outward one. The specification says it the other way round. The type goes as `link_type_id`. An update sends the type, both journals and the notes again: 6.4.0 clears notes that are not sent, answers HTTP 500 without a type, and stores the type `0` for `link_type_name` or for notes alone, and such a link answers 404 to everything from then on. The server's check for a duplicate on update is incomplete, so the node reads the links of the new inward split first and refuses. A side that is given again with the transaction it is on keeps its split. Deleting a transaction deletes its links.
- **Currencies.** The switch for the primary currency is `default`, on create and update; `primary` is ignored. Disabling the primary currency, the only enabled one or one in use gives 409 with an empty body. No field can be cleared. Decimal places go up to 12. Codes keep their case, and `t4c` is not `T4C`. Deleting a currency leaves its exchange rates behind, and every list of rates then answers HTTP 500, so the node refuses to delete a currency that has rates. On 6.4.0 a currency that was created or updated through the API is no longer found by the currency search until an account uses it.
- **Exchange rates.** Each direction is stored on its own. On SQLite a second rate for the same pair and day is added, not replaced. `DELETE /exchange-rates/{from}/{to}` removes every day of that direction and ignores `date`; the address with a date deletes nothing on SQLite (204 on 6.4.0, HTTP 500 on 6.7.17). An update needs `rate` and ignores `from` and `to`. 6.4.0 does not show the rates it comes with: they belong to no user group.
- **Where the spec is wrong** (audit section 4.3): budget auto-period is `half_year`; piggy bank accounts use `account_id`; a currency is required on piggy bank create; `name` is not required on updates; a currency's decimal places end at 12, and its primary switch is `default`; the inward transaction of a link is the one that refunds or pays, not the one that is refunded or paid.

## Git Workflow

- `master`: version 2, since 2.0.0. Version 1 ends at the tag `v1.1.1`, its last release.
- Commits: imperative summary, small and focused. Never push unless asked.
- Releases: `npm version <new version>`, then `git push --follow-tags`. The tag `v*.*.*` starts `.github/workflows/publish.yml`, which publishes with npm provenance; a version with a hyphen goes to the dist-tag `next`, and a stable version takes that tag away again. npm trusts that workflow file name (trusted publishing), so no token is stored. If a pushed tag does not start the workflow, delete the tag on the remote and push it again.
