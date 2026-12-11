# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is an n8n community node package that integrates with **Firefly III**, a self-hosted personal finance manager. The node manages transactions, accounts, budgets, categories, tags, rules and other Firefly III resources from n8n workflows.

**Version 2 is a rewrite in progress on the branch `v2`.** It is not compatible with version 1 (`master`, npm 1.1.x). Slices 0 and 1 are done: the foundation and the resources System, Transaction and Account. The other resources are added slice by slice.

- Design: `.claude/tasks/v2/DESIGN_V2.md` (resources, conventions, transport, slices)
- Status: `.claude/tasks/v2/SLICE_<n>_IMPLEMENTATION_SUMMARY.md`, one per finished slice
- Why: `.claude/tasks/audit-2026-12/AUDIT_REPORT.md` (the audit of version 1)

**Key Technologies:**
- TypeScript (strict mode), no runtime dependencies
- `@n8n/node-cli` (build, lint, dev), ESLint 9 flat config, Vitest
- n8n 1.85 or later; Firefly III REST API v1 (6.4.0 or later)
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

Before calling work done, run `pnpm format:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test`. Run `pnpm test:live` as well when a request or a field changed, and before each beta and release. It needs Docker and takes about a minute; `FIREFLY_LIVE_VERSIONS` picks the image tags and `FIREFLY_LIVE_KEEP=1` leaves the servers running.

## Code Layout

```
icons/fireflyiii.svg          shared by the node and both credentials
nodes/FireFlyIII/
  Fireflyiii.node.ts          description, methods, execute() → router
  actions/
    router.ts                 the only item loop: try/catch, continue-on-fail, paired items
    <resource>/index.ts       the resource's Operation options, fields and handlers
    <resource>/<operation>.ts description + execute(this, itemIndex) → plain objects
  transport/index.ts          every request: URL, query, headers, errors, all pages
  methods/listSearch.ts       one search function per record picker
  helpers/
    descriptions.ts           shared parameters: Return All, Limit, Output, Trace ID
    fields.ts                 field tables: parameter, API key, conversion and clearing rule
    locators.ts               record picker factory and readers
    output.ts                 Simplified / Raw / Selected Fields
    location.ts               latitude, longitude and zoom level come together (accounts, tags)
    params.ts                 typed parameter readers that name the field in their error
    ranges.ts                 Start Date and End Date: read, refuse a start after the end, fill a missing end
    values.ts                 dates, amounts, lists (pure functions)
credentials/
  FireflyiiiApi.credentials.ts        access token, custom headers, Ignore SSL Issues
  FireflyiiiOAuth2Api.credentials.ts  OAuth2 with PKCE
test/
  unit/                       helpers, and the request each action builds (fake context)
  integration/                the built node inside n8n-core against a local mock server
  live/                       the built node against real Firefly III servers (pnpm test:live)
  support/                    fake-context.ts, mock-server.mjs, n8n-harness.mjs
.claude/docs/firefly-iii-6.4.0-v1.yaml   OpenAPI spec of Firefly III API v1
```

## Rules for the Node Code

- **An operation returns plain objects.** Only the router creates n8n items, pairs them with their input item, and handles continue-on-fail.
- **Every request goes through the transport** (`apiRequest`, `apiRequestNoContent`, `apiRequestAllItems`). Pass path segments as an array; the transport encodes each one. Never build a URL by hand.
- **Read parameters with the readers in `helpers/params.ts` and `helpers/locators.ts`**, not with `as` casts. A parameter holds whatever an expression evaluated to.
- **Dates and amounts go through `asDate`, `asDateTime` and `asAmount`.** `{{ $now }}` arrives as a Luxon `DateTime`, not a string.
- **Every parameter that names a record is a record picker** (`recordLocator`) backed by an `/autocomplete/*` search.
- **An update sends only the fields the user added.** No field is sent empty by default.
- **The fields of a resource are declared once, in a field table** (`helpers/fields.ts`). A field that was added and left empty is cleared the way its `clear` rule says: `null` by default, a special value, or a refusal when the server cannot clear it. Take the rule from a real server, not from the specification.
- **An options parameter never shares its name with one that offers other values**, in the same place of another resource or operation. n8n keeps the value when the user switches, and it would not be among the new options.
- **No secret and no request address in an error message.**
- **No source file is named `test.ts`.** The n8n lint rules take it for a leftover. The Test operations are `testRule.ts` and `testRuleGroup.ts`.
- **No new runtime dependencies**, and none of Node's built-in modules (`node:*` imports) or the globals `process`, `setTimeout` and `globalThis`: the n8n lint rules forbid them in every `.ts` file of the package. Test support that needs them is written as `.mjs`.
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

## Firefly III API Gotchas

- **Transaction types.** Withdrawal: asset → expense. Deposit: revenue → asset. Transfer: asset → asset. The API value for an opening balance is `opening-balance` on create and update, and `opening_balance` in the list filter.
- **Splits.** One transaction holds one or more journals (splits). On update, give `transaction_journal_id` to change a split and leave it out to add one. A split that is not sent back with its ID is deleted. See [Firefly III API special cases](https://docs.firefly-iii.org/references/firefly-iii/api/specials/).
- **Updating splits.** Newer versions (seen on 6.7.17) answer 422 to two or more splits without `group_title`, even when the transaction has one. A new split needs `type`. A new split that lacks an account its type needs is dropped, and the answer is still 200. Splits come back in another order than they were sent.
- **Clearing a field on update.** `null` clears most fields and `[]` clears tags. It is refused or ignored for a transaction's date, amount, description and currencies, and for an account's name, currency, interest, monthly payment date and opening balance date. Only `foreign_amount: "0"` removes a foreign amount, together with its currency.
- **Lists of an account and of a bill.** Newer versions read `types` instead of `type`, return every type without it (`types=default` gives withdrawals, deposits and transfers), and answer 422 to a date range with one end or with the same day at both ends. `/recurrences/{id}/transactions` on 6.4.0 returns every transaction when the recurrence has created none.
- **Tags in a path.** `/tags/{x}` looks for a tag named x before it tries the ID x, so the tag picker stores the name. A name with a slash cannot be used in a path, encoded or not: `actions/tag/segment.ts` looks up its ID, and refuses when another tag is named like that ID.
- **Updating a tag** removes its location unless the location is sent again. Accounts keep theirs.
- **Category sums** (`spent`, `earned`, `transferred`) are reported only when both `start` and `end` are given, on Get and on the list. One end alone gives `null` without an error.
- **Bills.** `repeat_freq` takes `weekly`, `monthly`, `quarterly`, `half-year` and `yearly`. A bill created without `active` is inactive. `order` is ignored on create. An end date or an extension date cannot be removed, and 6.4.0 cannot clear the notes. Payment dates need `start` and `end` together; newer versions answer 422 to the same day at both ends unless `end` is `YYYY-MM-DD 23:59:59`.
- **Budgets.** Auto-budget type, amount and period go together: the server drops or ignores a part sent alone, and answers HTTP 500 to some combinations. The period is `half_year`, the type also takes `adjusted`. `order` is ignored. An unknown currency code becomes the primary currency without a word. `spent` needs `start` and `end`.
- **Budget limits.** A date that crosses the other on update is stored and answered with HTTP 500, so the node reads the limit first. `/budget-limits` needs a range with two ends on 6.4.0; the same day at both ends needs `end` as `YYYY-MM-DD 23:59:59` on newer versions. Available budgets follow the limits and cannot be written.
- **Rules and rule groups.** Test and trigger read `start`, `end` and `accounts[]` from the query string only; dates in a body are ignored and the rule runs on everything. `accounts=1,2` gives HTTP 500. A test ignores `limit` and `page`, and on 6.4.0 it finds nothing without accounts. A group without rules gives HTTP 500.
- **Writing rules.** The trigger and action keywords come from the server's configuration (`actions/rule/keywords.ts`), not from the specification, which lists actions the server refuses. Every trigger and action needs the `value` key: without it an action gives HTTP 500 on create and a trigger on update. A trigger that takes no value is stored with `"true"` and takes nothing else. On update, `triggers` and `actions` each replace the whole list, and a list that is not sent is kept. 6.4.0 stores a replaced action inactive unless `active` is sent, and on update takes no `trigger` but `store-journal`. The API creates a rule non-strict. Deleting a rule group deletes its rules.
- **Accounts.** `liability_direction` is accepted on update, and a new opening balance for a liability without it gives HTTP 500. Latitude, longitude and zoom level are stored only together. The account number is searched as a whole.
- **A fresh server for tests.** Newer versions need `php artisan passport:client --personal` before a personal access token can be created.
- **Dates.** `YYYY-MM-DD` for date fields; ISO 8601 with offset for the transaction date.
- **Query parameters.** Booleans are the strings `true` and `false`. Lists are `name[]=a&name[]=b`, except `types` on autocomplete and `accounts` on export, which are one comma-separated value.
- **Writes need `Content-Type: application/json`**, even without a body, or the server answers 415.
- **Removed endpoints.** `/autocomplete/currencies-with-code`, `transactions-with-id` and `piggy-banks-with-balance` do not exist in newer versions. Use the plain ones.
- **Object groups** cannot be created directly. Creating a bill or piggy bank with `object_group_title` creates the group, and a group with no members is deleted. Only `title` and `order` can be updated.
- **Where the spec is wrong** (audit section 4.3): budget auto-period is `half_year`; piggy bank accounts use `account_id`; a currency is required on piggy bank create; `name` is not required on updates.

## Git Workflow

- `master`: version 1 as published; 1.1.1 is the last 1.x release. `v2`: the rewrite.
- Commits: imperative summary, small and focused. Never push unless asked.
- Releases: `npm version <new version>`, then `git push --follow-tags`. The tag `v*.*.*` starts `.github/workflows/publish.yml`, which publishes with npm provenance; a version with a hyphen goes to the dist-tag `next`. npm trusts that workflow file name (trusted publishing), so no token is stored. If a pushed tag does not start the workflow, delete the tag on the remote and push it again.
