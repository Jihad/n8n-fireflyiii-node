# Version 2, slice 1 (daily use): implementation summary

Date: 2026-12-11. Branch: `v2`. Seven commits after `0ed5f8f`, local only (not pushed). Design: `DESIGN_V2.md`, sections 5 and 14.

## Outcome

Transaction and Account are built, reviewed by two other models, and run against real Firefly III 6.4.0 and 6.7.17. Every check below passes. The real servers behaved differently from the specification in more than twenty places; each one is handled in the node and pinned by a test. The n8n editor has still not been opened with this node.

## What exists

| Area | Files | Lines |
|---|---|---|
| Transaction | `actions/transaction/`: Create, Update, Get, Get Many, Search, Delete, Delete Split, Get Links | 1,975 |
| Account | `actions/account/`: Create, Update, Get, Get Many, Search, Delete | 1,014 |
| Field tables | `helpers/fields.ts`: one declaration per field gives the parameter, the API key, the conversion and the clearing rule | 281 |
| Pickers | Currency (By Code), Tag (By Name or ID), By Name where Firefly III takes a name; all work inside collections and split lists; source and destination accounts are narrowed by the transaction type | |
| Live tests | `test/live/`, run with `pnpm test:live` | 1,648 |

The Resource list is now Account, System, Transaction. The default resource is Transaction, the default operation Create.

## Checks

| Check | Command | Result |
|---|---|---|
| Format | `pnpm format:check` | pass |
| Lint, n8n strict mode | `pnpm lint` | pass, no warnings |
| Types, sources and tests | `pnpm typecheck` | pass |
| Unit tests | `vitest run test/unit` | 497 pass (13 files) |
| Integration tests, the built node inside n8n-core 3.5.5 | `vitest run test/integration` | 70 pass (5 files) |
| Live tests, Firefly III 6.4.0 and 6.7.17 in Docker | `pnpm test:live` | 148 pass (74 per version), about one minute |
| n8n package scanner, local mode | `pnpm dlx @n8n/scan-community-package@1 .` | pass |
| Tarball | `npm pack --dry-run` | 120 files, 66 KB packed, 338 KB unpacked |

Not checked:

- The n8n editor: how the forms render, the pickers in the browser, the credential test button, the OAuth2 connect step.
- Any n8n version other than 3.5.5. The stated minimum is 1.85.
- Firefly III with MySQL or PostgreSQL. Both servers used SQLite.
- Firefly III versions between 6.4.0 and 6.7.17. Where the two differ, the node sends what both accept, but the version where each change happened is not known.
- CI on GitHub for these commits: they are not pushed.

## The live tier

`pnpm test:live` builds the node, starts one fresh Firefly III per version in Docker, signs up a user, creates a personal access token, runs the built node inside n8n-core against each server, and removes the containers.

- `FIREFLY_LIVE_VERSIONS`: tags of `fireflyiii/core`, comma-separated. Default `version-6.4.0,latest`.
- `FIREFLY_LIVE_KEEP=1` leaves the containers running.
- It is not part of `pnpm test` or of CI. Run it before each beta and release (design, section 12).
- A newer Firefly III needs `php artisan passport:client --personal` before it can issue a personal access token. The setup runs it when the first attempt fails.

## What the real servers taught

Each row was seen on both versions unless it names one.

**Updating a transaction**

| Server behaviour | What the node does |
|---|---|
| A split that is not sent back with its ID is deleted | Single Transaction mode reads the transaction first and stops when it has several splits |
| 6.7.17 answers 422 to two or more splits without `group_title`, even when the transaction has one | Looks the title up and sends it again |
| A new split without `type` is refused | Gives it the type of the transaction |
| A new split that lacks an account its type needs is dropped, and the answer is still 200 | Refuses before the request |
| `null` clears most fields; a list is cleared with `[]` | Sent for a field that was added and left empty |
| `null` is refused or ignored for date, amount, description, currency, foreign currency | Refuses: "Date cannot be empty" |
| `foreign_amount: null` is ignored; `"0"` removes the foreign amount and its currency | Sends `"0"` |
| A foreign currency without a foreign amount is ignored | Refuses on update. On create the server answers 422 itself. |
| Changing the type alone worked on 6.4.0 and is ignored on 6.7.17 | The field description says to change the accounts in the same update |

**Listing transactions**

| Server behaviour | What the node does |
|---|---|
| 6.7.17 reads `types` on the lists of an account and of a bill, and ignores `type`; without it every type comes back, opening balances included | Sends both, and `types=default` when no type is chosen |
| On those two lists 6.7.17 answers 422 to a date range with one end, or with the same day at both ends | Fills in the missing end; sends a one-day range as `… 23:59:59` |
| 6.4.0 returns every transaction for a recurrence that has created none | Keeps only the transactions that name the recurrence |
| A tag name with a slash gives 404, encoded or not | Looks the tag up and uses its ID |
| A type the list does not know is treated as no filter | Checks the type before the request |
| Splits come back in another order than they were sent | Nothing; noted for the tests |

**Accounts**

| Server behaviour | What the node does |
|---|---|
| `liability_direction` is accepted on update, though the specification does not list it | Offered in Update Fields |
| A new opening balance for a liability without its direction gives HTTP 500 | Reads the direction and sends it again |
| A place needs latitude, longitude and zoom level together; a part is refused or silently ignored | Refuses a part |
| `null` is refused or ignored for name, currency, interest, monthly payment date, opening balance date | Refuses: "Name cannot be empty" |
| `opening_balance: null` removes the opening balance and its transaction | Sent when Opening Balance is left empty; the description says so |
| Create and update accept different interest periods | Two option lists |
| The account number is searched as a whole; name and IBAN in part | The option description says so |
| 6.4.0 does not return the card type and payment date of a credit card | Nothing; the fields are stored |

## Independent review

Claude Opus and Gemini Neon each read the finished slice. Thirty findings; each was checked against the n8n source or a real server before anything changed. Fixed, with a test each: the group title, the type and the accounts of a new split; the fields that cannot be cleared; a list field that could wipe tags when given something unreadable; the liability direction; the place; values that carried over between resources because two parameters shared a name (`accountType`, `typeFilter`); an optional picker that the editor marked as wrong when left empty; the picker reading a leftover Type on Update.

One finding did not hold: two `Filters` collections of the same name on Get Many. Filter By takes no expression, so n8n always knows which one is shown. A test now requires that for every such pair.

## Differences from the design

- **Update, Multiple Splits and JSON** read the transaction first when the group title or the type of a new split is missing. The design had a lookup only in Single Transaction mode.
- **A field left empty** is not always cleared. Each field declares what the server accepts: `null`, a special value, or nothing.
- **Account Create** names its type parameter `accountType`, and the type filters `typeFilter`, so that no value carries over from a transaction.
- **The live tier** is a test suite in the repository, not a script.

## Still open

- **Simplified output drops fields that are `null`** (design, section 16). A transaction without a category has no `category_name` key at all, so items differ in their keys. Raw and Selected Fields keep them. Not decided; it is the owner's call, best made on a real workflow.
- Open the node in a running n8n editor once, on n8n 1.85 and on a current version.
- OAuth2 Client Secret is still required; the connect step with an empty secret is untested.
- `LICENSE.md` still says "Copyright 2022 n8n".
- `meta.pagination.total` on 6.7.17 counts splits, not transactions. The node pages by `total_pages` and reads the right records; a Limit is counted in transactions.
- Currency codes are case-sensitive on the server (`eur` gives 422). The node passes them on unchanged.
- The worktrees and the branch `t3/add-account-resource-operations` of the delegates are still on disk under `~/.t3/worktrees/n8n-fireflyiii-node/`.

## For slice 2

- Declare the fields of each resource in a field table and give every field a `clear` rule from a real server, not from the specification.
- Never name an options parameter like one that holds other values elsewhere in the node; `test/unit/node.test.ts` fails if two lists of the same name differ.
- Budget Limit, Bill and Tag already have pickers and list filters on the Transaction side; reuse them.
- Add a live test file per resource. Names in a file start with a prefix of its own, because the files share the servers.
