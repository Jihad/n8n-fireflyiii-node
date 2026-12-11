# Version 2, slice 4 (requested features): design note

Date: 2026-12-11. Status: the slice is built; see `SLICE_4_IMPLEMENTATION_SUMMARY.md`. Covers issue #14 (create and change rules) and issue #16 (exchange rates and currencies). Design: `DESIGN_V2.md`, section 14.

Everything under "What the servers do" was seen on Firefly III 6.4.0 and 6.7.17 on 2026-12-11, through the API, on fresh servers. The same on both unless a version is named. The rows that were marked "recheck" are settled: they say what the servers did when the slice was built.

## 1. What is added

| Resource | New operations | Total after the slice |
|---|---|---|
| Rule | Create, Delete, Update | 7 |
| Rule Group | Create, Delete, Update | 7 |
| Currency (`currency`, new) | Create, Delete, Get, Get Many, Update | 5 |
| Exchange Rate (`exchangeRate`, new) | Create, Delete, Get, Get Many, Set Many, Update | 6 |

That is 17 operations.

## 2. Rule and Rule Group

### What the servers do

| The server | Consequence for the node |
|---|---|
| The specification lists 36 trigger keywords and 22 action keywords. The server's own configuration (`config/search.php`, `config/firefly.php`) has 234 trigger keywords on 6.4.0 and 235 on 6.7.17, 144 and 145 of them not aliases, and 22 actions on 6.4.0 and 23 on 6.7.17. Ten more actions are commented out there (`append_description`, `move_notes_to_descr`, `set_foreign_amount` and their like), although the specification lists most of them. 21 of the triggers that are not aliases take no value (`needs_context` is false), 22 on 6.7.17. | The lists come from the server's configuration, not from the specification. Both servers answer 422 to the ten actions that are commented out, and to `user_action` as an action. |
| New after 6.4.0: the trigger `has_foreign_amount` and the action `set_transaction_date`. 6.4.0 answers 422 to both. | Offered, with "newer versions only" in the option's description. |
| `notes_start` and `notes_starts` are both taken, on both versions (one is an alias). | Offer the names that are not aliases. |
| `user_action` is in the specification's action list. The server answers 422 to it. | Not offered. |
| A rule needs a title, a group, `trigger`, one trigger or more, and one action or more. | Required parameters, checked before the request. |
| The group can be given as `rule_group_title`, but only of a group that exists: on create an unknown title gives HTTP 500 "No such rule group", and on update it is ignored with a 200. | The Rule Group picker has no By Name mode. |
| `trigger` takes `store-journal`, `update-journal` and `manual-activation` on create. | Three options. The specification lists two. |
| On update, 6.4.0 answers 422 "The selected trigger is invalid" to `trigger: update-journal` and to `manual-activation`, and takes `store-journal`. 6.7.17 takes all three. `strict`, `active`, `stop_processing`, `order`, `description` and `rule_group_id` are taken alone on both. | Fires On is an Update field; on 6.4.0 the server's 422 reaches the user. |
| A trigger's `value`: left out is accepted on create; `""` and `null` give 422. A trigger that takes no value (such as `has_no_category`) is stored with `"true"`, takes `"true"` on create and on update, and answers 422 to any other value. On update, a trigger without the `value` key gives HTTP 500. | The node sends `"true"` for the triggers that take no value, whatever was entered, and the entered text (or `""`) for the others. |
| A value is checked for some triggers: text for `amount_more` gives 422, text for `date_on` is stored. | Passed on. |
| The API creates a rule with `strict: false` (one matching trigger is enough) unless told otherwise. Firefly III's own form pre-fills strict. | Create sends `strict: true` unless the user sets Strict. |
| `order` is stored on create; without it a new rule comes last. | Order is a field of Create and Update. |
| What Get returns for `triggers` and `actions` (with `id`, `created_at`, `updated_at`, `order`) is taken back as it is on create and on update. The entries get new IDs. | The JSON mode drops those four keys, and refuses any other key it does not know. |
| On update, 6.4.0 stores a new action without `active` as inactive. 6.7.17 stores it active, and both store a new trigger active. | The node sends `active` with every trigger and action. |
| When a rule is added to a group, the server numbers the triggers of every rule in the group again, and counts a hidden trigger of its own (how the rule fires). The `order` of the triggers then has a gap; their sequence stays. | Nothing: the node sends the entries in sequence and no `order`. |
| An action's `value` key must be there: without it, HTTP 500 "Undefined array key value", also for actions that take none. `null` and `""` are accepted for those. `set_category` and its like answer 422 to an empty value. | Always send `value`; `null` when the user gave none. |
| On update, `triggers` replaces every trigger and `actions` every action. An empty list gives 422. A list that is not sent is kept. | Update Fields has Triggers and Actions; each says that it replaces all of them. No read before the write is needed. |
| `title: null` gives 422. `description: null` and `""` clear it. A second rule or group of the same title gives 422. | Title is `clear: false`. |
| **Deleting a rule group deletes its rules.** | Said in the description of Rule Group → Delete. |
| `GET /rules/validate-expression` exists on both versions. | Not used in this slice. |

### Form (as built)

Create and Update take the triggers and the actions as two lists (`fixedCollection` with `multipleValues`):

- **Trigger:** Type (the 144 keywords that are not another name for one of the others, searchable), Value, and Options: Active, Negate (`prohibited`), Stop Processing.
- **Action:** Type (23 keywords), Value, and Options: Active, Stop Processing.

The order of the entries is the order sent. The Value of a trigger is hidden for the 22 types that take none.

The selector `Define Triggers and Actions` (`ruleInputMode`, `noDataExpression`) offers "Using Fields Below" and "Using JSON". The JSON mode takes `triggers` and `actions` as the API does, so the output of Rule → Get can be given to another rule, and an AI agent can write them without a nested form. Both modes go through the same checks.

Any keyword is passed on, not only the ones the lists offer: an expression can give one of the server's other names for a trigger, or a keyword of a newer version. The server answers 422 to one it does not know.

On Update the same lists replace what the rule has; a list left empty is kept.

The option lists are a data file (`actions/rule/keywords.ts`), written from the configuration of the two images. A unit test pins their sizes; the live test creates one rule per keyword on each version and pins which ones each refuses (6.4.0: `has_foreign_amount` and `set_transaction_date`).

Other fields: Title, Rule Group (picker), Fires On (`trigger`), and in Additional Fields: Active, Description, Order, Stop Processing, Strict.

Rule Group: Title; Additional Fields: Active, Description, Order.

## 3. Currency

### What the servers do

| The server | Consequence for the node |
|---|---|
| `GET /currencies` pages. `GET /currencies/{code}` is case-sensitive: `eur` gives 404. | The Currency picker (By Code) passes the code as given. |
| `GET /currencies/primary` and `GET /currencies/default` both exist on both versions. | Get has a switch between a code and the primary currency; it uses `/primary`. |
| Create needs `code`, `name` and `symbol`. A code is trimmed and otherwise stored as it is: 3 to 32 characters, case kept, so `t4c` and `T4C` can both exist. Decimal places go from 0 to 12 (the specification says 16); without them a new currency gets 0. | Three required parameters. The node does not change the code. Decimal Places is limited to 0–12. |
| Update is by code and can change the code. No field can be cleared: name, symbol and code give 422 to `null` and `""`, the decimal places to `null`. **The primary switch is `default`, on create and update; `primary` is ignored without a word.** `default: true` makes the currency primary and enables it; `default: false` changes nothing. | Every field is `clear: false`. Enabled and Primary are fields, so there are no Enable, Disable and Make Primary operations. Primary is sent as `default`; turning it off is refused, and so is Primary together with Enabled off. |
| `POST /currencies/{code}/enable`, `/disable` and `/primary` exist too. `/default` as a POST gives 404. `PUT { enabled: false }` gives 409 with the body `[]` for the primary currency, for a currency in use and for the only enabled one. | Update turns the 409 into "Firefly III refused to disable the currency (HTTP 409)" with the three reasons. |
| Delete gives 204. A currency that is in use, or is the primary one, gives 422 "200006: Currency in use." | Passed on. |
| **Deleting a currency leaves its exchange rates behind.** From then on `GET /exchange-rates` and each of those rates answer HTTP 500. | Delete lists the rates first and refuses a currency that a rate names. |
| 6.4.0 only: every create, update and `POST /currencies/{code}/primary` clears a flag of the currency, and the currency search of 6.4.0 skips currencies without it, until an account uses the currency. | Nothing in the node; a comment in `update.ts`. It touches every currency picker. |

The seven lists by currency (`/currencies/{code}/accounts`, `available-budgets`, `bills`, `budget-limits`, `recurrences`, `rules`, `transactions`) are not part of this slice. If one is wanted, it is a value more in the Filter By of that resource's Get Many.

## 4. Exchange Rate

### What the servers do

| The server | Consequence for the node |
|---|---|
| A fresh server already holds 30 rates (the first new ID is 31). On 6.4.0 they belong to no user group, so its API never shows them: not in the list, not by ID (404), not by pair. 6.7.17 shows them. | Live tests assert on their own pair and dates. Get Many says so in its description. |
| `POST /exchange-rates` needs `from`, `to`, `rate` and `date`. Codes are case-sensitive. The rate must be above 0. | Four required parameters: two Currency pickers, an amount, a date. |
| A second rate for the same pair and day is added, on both versions and through all three ways of storing one. The server means to replace it, but compares a stored date and time with a plain date, which never matches on SQLite. MySQL and PostgreSQL were not tried. | Create and Set Many say so in their descriptions. |
| Each direction is stored on its own. `GET /exchange-rates/{from}/{to}` pages and returns both directions: `USD/EUR` gives the same records as `EUR/USD`. It ignores `start`, `end` and `date`. | Get Many: all, or of one pair. No date filter. The description of the pair filter says both directions come back. |
| `PUT /exchange-rates/{id}` needs `rate`; `date` is optional and `date: null` gives 422; `from` and `to` are ignored. Dates lie between 1970-01-02 and 2038-01-17. | Update: Rate required, Date in Update Fields and not clearable. |
| `POST /exchange-rates/by-date/{date}` (`{ from, rates: { USD: "1.5" } }`) and `POST /exchange-rates/by-currencies/{from}/{to}` (`{ "2026-02-02": "1.6" }`) work on both. `by-currencies` turns a day that does not exist into one that does (2026-13-01 becomes 2027-01-01). An empty body gives HTTP 500 on 6.4.0. | Set Many, with a selector: several currencies on one day, or several days of one pair. Dates are checked to be real days; an empty list and a currency or day given twice are refused. |
| `GET` and `PUT /exchange-rates/{from}/{to}/{date}` give 404 on both, for a day that has a rate. `DELETE` on that path gives 204 on 6.4.0 and HTTP 500 on 6.7.17. | The three by-date endpoints are not used. |
| **`DELETE /exchange-rates/{from}/{to}` removes every rate from the first currency to the second, on every day, and keeps the other direction.** `?date=` is ignored. `DELETE /exchange-rates/{from}/{to}/{date}` deletes nothing on SQLite. | Delete has two modes, named for what they do: one rate by ID, or all rates from one currency to another. No mode for one day. |
| `DELETE /exchange-rates/{id}` gives 204, and 404 the second time. | Delete by ID. |

There is no autocomplete for rates, so a rate is named by its ID (a plain field), as budget limits are.

## 5. Tests

As in every slice: unit tests for the request each operation builds, an integration test for what depends on n8n (the JSON mode of rules with an expression; a picker inside the trigger list if one is added), and live test files `test/live/ruleWrite.test.ts`, `currency.test.ts` and `exchangeRate.test.ts`. A currency that the live tests create has a code of their own (`T4A`, `T4B`); no test makes another currency the primary one without putting it back, because the other files share the servers and assume EUR.

## 6. Open

- ~~The "recheck" rows.~~ Settled.
- ~~Whether the trigger Type list should be the 145 keywords or a shorter, grouped list.~~ Built with the 144 that can be offered; the list is searchable, and any keyword passes as an expression.
- How to regenerate the keyword file: `docker run --rm --entrypoint cat fireflyiii/core:<tag> /var/www/html/config/search.php` (and `config/firefly.php`, key `rule-actions`).
