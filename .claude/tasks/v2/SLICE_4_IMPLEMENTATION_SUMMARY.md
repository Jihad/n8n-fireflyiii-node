# Version 2, slice 4 (requested features): implementation summary

Date: 2026-12-11. Branch: `v2`. Local only (not pushed). Design: `DESIGN_V2.md`, section 14, and `SLICE_4_DESIGN_NOTE.md`.

**Done. Both reviews are in and their findings are fixed.**

## Outcome

Seventeen operations are added, for the two feature requests of the repository: Create, Update and Delete for Rule and for Rule Group (issue #14), and the new resources Currency (Create, Delete, Get, Get Many, Update) and Exchange Rate (Create, Delete, Get, Get Many, Set Many, Update) (issue #16). The node now has eighteen resources.

Writing rules was built in the main checkout. Currency and Exchange Rate were built by a delegated agent (Opus) in a worktree of its own and merged commit by commit.

## What exists

| Area | Files | Lines |
|---|---|---|
| Rule, written | `actions/rule/`: `create.ts`, `update.ts`, `delete.ts`, `fields.ts`; `parts.ts` reads triggers and actions from form rows or from JSON; `keywords.ts` holds 144 triggers and 23 actions, generated from the servers' configuration | 974 |
| Rule Group, written | `actions/ruleGroup/`: `create.ts`, `update.ts`, `delete.ts`, `fields.ts` | 268 |
| Currency | `actions/currency/`: Create, Update, Get (a chosen one or the primary one), Get Many, Delete | 565 |
| Exchange Rate | `actions/exchangeRate/`: Create, Update, Get, Get Many (all, or of a pair), Set Many (several currencies on a day, or several days of a pair), Delete (one rate, or all from one currency to another) | 734 |
| Shared | `readJsonList` in `helpers/params.ts`, used by the transaction splits and the rule parts | |
| Tests | unit: ruleWrite 50, currency 36, exchangeRate 46; integration: 5, 5, 4; live: `ruleWrite.test.ts` (20 per version), `currency.test.ts`, `exchangeRate.test.ts` | |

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

In `SLICE_4_DESIGN_NOTE.md`, sections 2 to 4, which were brought up to date after the slice was built, and in short in `CLAUDE.md` ("Writing rules", "Currencies", "Exchange rates"). The points that changed the node most:

- **Rules.** The keywords come from the server's configuration; the specification lists ten actions the server refuses. Every trigger and action needs the `value` key, or the server answers HTTP 500. 6.4.0 stores a replaced action inactive unless `active` is sent, so the node always sends it. 6.4.0 takes no `trigger` but `store-journal` on update. The API creates a rule non-strict while Firefly III's own form starts strict, so the node sends `strict: true` unless the user sets it.
- **Currencies.** The primary switch is `default`, not `primary`. No field can be cleared. A refusal to disable a currency is a 409 with an empty body. Deleting a currency that has exchange rates breaks every list of rates, so the node refuses.
- **Exchange rates.** Each direction is stored on its own. The delete by pair removes every day of one direction. On SQLite a second rate for the same day is added, and the delete of one day does nothing.

## Independent review

Two reviewers read the slice without the author's notes: Claude Opus 5.5 and Gemini 4 Neon.

**Opus** found no bug that changes or deletes data the user did not name: rules are stored as entered, and the deletes do what they say. It reported five points. All are fixed.

| Finding | Checked | Fix |
|---|---|---|
| Currency → Delete looked for rates of the code as typed. A database that does not tell cases apart (MySQL by default) deletes EUR when asked for `eur`, and the check would have looked for rates of `eur`. | Read in the code; the test servers use SQLite, which tells them apart. | Delete reads the currency first and looks for rates of the code as stored. |
| A rate from a currency to itself was stored, by Create and by Set Many of a pair. | Seen on both servers by the reviewer. | Both refuse it. Get Many and Delete still take such a pair, so that one can be found and removed. A live test pins both. |
| A trigger that takes a day refused `{{ $today }}` in JSON input, and passed a date with a time on from a form row. | Confirmed. | The 27 triggers that take a day, and Set Transaction Date, turn a date into the day in the workflow's timezone. Other text is passed on. |
| Every 409 to a currency update was explained as a refusal to disable. | No other 409 was found on the servers. | Only when the update disables. |
| The Strict field of Rule → Update described what Create does. | | Update has its own description. |

**Gemini** reported seven points. Two were Opus's as well (the rate from a currency to itself, the triggers that take a day). The other five are fixed.

| Finding | Checked | Fix |
|---|---|---|
| Six triggers that take no value have a second name, which the list of keywords did not mark: `has_any_external_id`, `has_any_external_url`, `has_any_notes`, `has_any_subscription`, `has_no_subscription`, `has_notes`. From JSON without a value they were sent with an empty one. | Seen on both servers: 422 to an empty value. | `TRIGGER_ALIASES_WITHOUT_VALUE` in `keywords.ts`; they are stored with `"true"`. A live test stores two of them. |
| JSON input from an expression that found nothing was refused, also on Update, where the list is optional. An entry that is no object was refused without its place in the list. | Unit tests. | `readJsonList` gives an empty list for nothing, and names the entry. |
| A currency update that disables explained every 409 as a refusal to disable. | The servers send that refusal with an empty body. | Only a 409 without a body is explained; one with a message is passed on. |
| A unit test used `toMatchObject` to show that keys are left out, so it could not fail. | | `toEqual`. |
| Order on Rule → Update had the description of Create. | | Its own description. |

## Differences from the design note

- Rule: the selector between form rows and JSON is `ruleInputMode`. A trigger that takes no value hides its Value field and is stored with `"true"`.
- Currency → Delete reads the exchange rates before it deletes, which no other Delete of a plain record does.
- Currency → Get has the selector `currencyChoice` (Chosen Currency or Primary Currency). The other selectors are `exchangeRateDeleteBy`, `exchangeRateFilterBy` and `exchangeRateSetBy`.
- Set Many has two lists, `ratesByCurrency` and `ratesByDate`, and returns the stored records.
- Primary is sent as `default`. Update refuses Primary turned off; Create and Update refuse Primary together with Enabled off.

## Still open

- On Firefly III 6.4.0 an update cannot change what a rule fires on, except to New Transaction. The field says so.
- A second exchange rate for the same pair and day is added on SQLite. Whether MySQL and PostgreSQL replace it, and whether their delete of one day works, was read in the server's source and not tried.
- A delete of one day's rate could be built in the node: list the pair, pick the rates of that day and direction, delete them by ID. Not built.
- On 6.4.0 a currency that was created or updated through the API is not offered by any currency picker until an account uses it. A hint in the shared picker ("on 6.4.0, enter the code") would help; not added.
