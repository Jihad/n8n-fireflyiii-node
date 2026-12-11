# Version 2, slice 2 (classification and budgets): implementation summary

Date: 2026-12-11. Branch: `v2`. Local only (not pushed). Design: `DESIGN_V2.md`, sections 3, 3.2 and 14.

**Done. Both reviews are in and their findings are fixed.**

## Outcome

Six resources and 27 operations are added: Bill, Category, Tag, Budget and Budget Limit with Create, Delete, Get, Get Many and Update each, and Available Budget with Get and Get Many. The node now has eleven resources. Every operation has unit tests for the request it builds and live tests for what Firefly III 6.4.0 and 6.7.17 do with it. All checks pass. The first review found one bug that could change data (a rule trigger that ran on every account) and three smaller points; all four are fixed.

Bill was written in the main checkout. Category and Tag, and the three budget resources, were written by two delegated agents in worktrees of their own and merged commit by commit.

## What exists

| Area | Files | Lines |
|---|---|---|
| Bill | `actions/bill/`: Create, Update, Get, Get Many, Delete; `range.ts` for the payment-date range | 621 |
| Bill tests | `test/unit/bill.test.ts` (49), `test/integration/bill.test.ts` (3), `test/live/bill.test.ts` (18 per version) | 925 |
| Category | `actions/category/`: Create, Update, Get, Get Many, Delete; `range.ts` for the sums | 428 |
| Tag | `actions/tag/`: Create, Update, Get, Get Many, Delete; `segment.ts` puts a tag into a path | 515 |
| Shared | `helpers/location.ts`: the check that latitude, longitude and zoom level come together, for accounts and tags | 27 |
| Category and Tag tests | unit 945 lines, integration 169, live 528 (22 and 38 tests per version) | 1,642 |

| Budget | `actions/budget/`: Create, Update, Get, Get Many, Delete | 692 |
| Budget Limit | `actions/budgetLimit/`: Create, Update, Get, Get Many, Delete | 556 |
| Available Budget | `actions/availableBudget/`: Get, Get Many | 161 |
| Shared | `helpers/ranges.ts`: reads Start Date and End Date, refuses a start after the end, fills a missing end | 65 |
| Budget tests | unit, integration and live for the three resources and the range helper | 3,394 |

## Checks

Run on `v2` at `007c37b`, after the fixes of the first review. The fixes of the second review were checked with the run recorded in the slice 3 summary.

| Check | Result |
|---|---|
| `pnpm format:check` | pass |
| `pnpm lint` (strict, default configuration) | pass |
| `pnpm typecheck` (sources and tests) | pass |
| `pnpm test` (build, unit and integration) | 33 files, 1,058 tests, all pass |
| `pnpm test:live` (Firefly III 6.4.0 and 6.7.17) | 9 files, 444 tests, all pass |

Not run again in this slice: `pnpm dlx @n8n/scan-community-package@1 .` and `npm pack --dry-run`. Both are run before the next beta.

## What the real servers taught

Firefly III 6.4.0 and 6.7.17, the same on both unless a version is named.

### Bill

| The server | The node |
|---|---|
| `repeat_freq` takes `weekly`, `monthly`, `quarterly`, `half-year`, `yearly`. The specification leaves `half-year` out; `daily` and `half_year` give 422. | Repeats offers those five. |
| A create without `name` gives HTTP 500. Without `amount_min`, `amount_max`, `date` or `repeat_freq` it gives 422. | All five are required parameters, checked before the request. |
| A bill created without `active` is inactive. | Create sends `active: true` unless the user sets Active. |
| `order` is ignored on create and stored on update. | Order is an Update field only. |
| `object_group_title` creates the group when it does not exist. | The Object Group picker has a By Name mode. |
| On update, `null` for the name, the date, the end date, the extension date or the currency gives 422. An empty text and `0000-00-00` do too, so an end date or extension date cannot be removed. | Those fields are `clear: false`: added and left empty, the node says the field cannot be empty. |
| On update, `null` for an amount is ignored. | `clear: false` as well. |
| On update, `null` for the notes gives 422 on 6.4.0 (so do `''` and `' '`) and clears them on 6.7.17. | Sends `null`; on 6.4.0 the server's 422 reaches the user. |
| `object_group_id: null` or `object_group_title: null` takes the bill out of its group. | The Object Group field left empty sends `object_group_id: null`. |
| An update with only a minimum amount above the stored maximum is accepted. | Nothing; the server's rule. |
| `GET /bills/{id}` and `GET /bills` compute `pay_dates` and `paid_dates` for `start` and `end`. With one end, 6.4.0 ignores the range and 6.7.17 answers 422. 6.7.17 also answers 422 when both ends are the same day. | Start Date and End Date must be set together; for one day the node sends `end` as `<date> 23:59:59`, which both versions accept. |
| `/object-groups/{id}/bills` pages and takes the same range. An unknown group gives 404. | Get Many → Filter By → Object Group. |
| After a payment is linked, `pay_dates` start after the last paid date. | Nothing; pinned in the live test. |
| Deleting a bill keeps its transactions, and they still show the old `bill_id`. | The description of Delete says the transactions are kept, and the live test checks that. The stale `bill_id` is not asserted. |
| An object group left without bills is still listed right afterwards. | Rechecked in slice 3 (Object Group). The audit said such a group is deleted. |

### Category

| The server | The node |
|---|---|
| `null` and `""` clear the notes. For the name they give 422. | Notes clear with `null`; Name is `clear: false`. |
| An update does not need `name`, although the specification requires it. | Only the fields the user added are sent. |
| `GET /categories/{id}` reports `spent`, `earned` and `transferred` only when both `start` and `end` are given. With one end, or a date it cannot read, the sums are `null` and there is no error. A reversed range works; the same day at both ends counts that day. | Start Date and End Date are in Options. A missing end is filled in with `1970-01-03` or `2038-01-16`. A value that is not a plain date is refused. |
| `GET /categories` takes the same range and adds the sums to every category. The specification does not say so. | Get Many has the same two options. They are not filters: every category is returned. |
| Create answers 200. A second category of the same name gives 422; the check is case-sensitive. | The server's message is passed on. |
| Deleting a category keeps its transactions, without a category. | Said in the description of Delete; pinned in the live test. |

### Tag

| The server | The node |
|---|---|
| `/tags/{x}` looks for a tag **named** x before it tries the ID x. `/tags/1` returned the tag named "1", which had ID 4. | The tag picker stores the name, not the ID (`searchTags`), also for Transaction → Get Many → Filter By → Tag. |
| A tag name with `/` gives 404, encoded or not. `#`, space, non-ASCII letters, `?`, `&`, `%`, `+`, `.` and `\` work. | A name with a slash is looked up and addressed by its ID. If another tag is named like that ID, the node refuses before any request. |
| **Every update that does not send a location removes the stored one**, even a rename. Accounts keep theirs. | Update reads the tag first and sends its location back, unless the user sets a new one. |
| A location needs all three parts: a latitude alone gives 422, a zoom level alone is ignored. | `checkLocation` refuses a partial location on Create and Update. |
| `null` and `""` clear the date and the description. For the tag name they give 422. | Default clearing; the name is `clear: false`. |
| The list ignores every parameter but paging. | Get Many has no filters. |
| A renamed tag keeps its transactions. Deleting a tag keeps the transactions, without the tag. | Said in the description of Delete; pinned in the live tests. |

### Budget

| The server | The node |
|---|---|
| Auto-budget types `reset`, `rollover`, `adjusted` and `none` are taken on create and update. `adjusted` is not in the specification. | Offers all four. |
| Auto-budget periods are `daily`, `weekly`, `monthly`, `quarterly`, `half_year`, `yearly`. The specification's `half-year` gives 422. | Offers `half_year`. |
| Create: an amount, a period or a currency without a type is dropped, with a 200. | Refuses: "Auto-Budget Type is required with …". |
| Create: the type `none` alone gives 422 "amount is required". | Sends no auto-budget fields for None. |
| Create: an unknown or lower-case currency code becomes the primary currency, without a word. | Looks the code up in `/currencies` first and refuses an unknown one. |
| `order` is ignored on create and on update, with a 200. | No Order field. |
| Update: an amount, a period or a currency without a type is ignored, with a 200. | Reads the budget and sends the stored type and amount along. |
| Update: a type and an amount for a budget that has no auto-budget, without a period, gives HTTP 500. | Refuses: the three must be set together. |
| Update: `none` removes the auto-budget only with an amount above zero. | Sends `auto_budget_amount: "1"` with None. |
| Update: an empty name gives 422; `null` clears the notes. | Name is `clear: false`; empty notes send `null`. |
| `spent` is filled only with both `start` and `end`. One date gives 200 with `spent: null`. | Refuses one date without the other. |
| A start after the end is swapped without a word. | Refuses it. |

### Budget Limit

| The server | The node |
|---|---|
| Create: a start on or after the end gives 422, so a limit of one day cannot be created. Update allows one day. | Passes the 422 on; allows one day on update. |
| A second limit for the same budget, period and currency: HTTP 500 on 6.4.0, 422 on 6.7.17. | Passes the server's message on. |
| A date-time with an offset: 6.4.0 keeps the date as written, 6.7.17 converts it to UTC. | Sends plain dates only. |
| Update: one date that crosses the other is **stored** and answered with HTTP 500. | Reads the limit first and refuses; nothing is sent. |
| Update: `amount: null` or `""` is stored as 0, while `"0"` gives 422. | Amount is `clear: false`. |
| Update: an empty start, end or currency gives 422; `null` clears the notes. | `clear: false`; empty notes send `null`. |
| `budget_id` in the body is ignored. | No budget among the update fields. |
| A limit under the wrong budget in the path gives HTTP 500 "does not belong to the budget". | Passes the message on. |
| `/budget-limits` without dates: 422 on 6.4.0, everything on 6.7.17. With one date: 422. | Sends `1970-01-03` to `2038-01-16`, or fills the end that is missing. |
| `/budget-limits` with the same day at both ends: 422 on 6.7.17, fine on 6.4.0. | Sends the end as `YYYY-MM-DD 23:59:59`. |
| `/budgets/{id}/limits` with a start alone returns the limits that start after it; with an end alone, those that end before it. | Sends both ends, so both lists return the limits that overlap the range. |

### Available Budget

| The server | The node |
|---|---|
| An available budget appears when a budget limit is created, per period and currency; its amount is the sum of the limits. | Nothing to do; pinned in the live test. |
| POST, PUT and DELETE give 405. | Get and Get Many only. |
| With both dates, the list returns the available budgets whose whole period lies inside the range. | The filter descriptions say "starts on or after" and "ends on or before". |
| One date, a start after the end, or one day at both ends: 422 on 6.7.17; 200 with other results on 6.4.0. | Sends both ends, or none when no date is given. |
| 6.4.0 keeps an available budget after its limits are deleted; 6.7.17 recalculates. | Nothing; the live test does not depend on it. |

## Independent review

Two reviewers read the slice without the author's notes: Claude Opus 5.5 and Gemini 4 Neon. Each finding was checked against the code, and against a server where it said something about one.

**Opus** found Budget, Budget Limit, Available Budget, the tag path lookup, the rule query and the parameter names sound, and reported four points. All four are fixed.

| Finding | Checked | Fix |
|---|---|---|
| Rule and Rule Group → Trigger ran on every account when Account IDs was added and came out empty: `,`, an empty list, or an expression without a result. | Confirmed: the node sent no `accounts[]`, and the server then covers every account. | `asIdList` refuses a value that holds no ID. Test and Trigger refuse an Account IDs filter that was added and is empty. |
| Bill and Category took a range that starts after it ends. Budget and Rule refused it. | Confirmed. Firefly III swaps the ends for categories without a word. | Both read the range with the shared helper now: "Start Date must not be after End Date". |
| A tag's place could not be removed. | Confirmed: a number field is never sent empty, and Update sends the stored place back. | Update Fields has a Remove Location switch. It sends the update without a place, which is how the server removes one. |
| Nothing pinned what a bill does with a currency code the server does not know. | A lower-case and an unknown code both give 422. | A live test pins it. |

**Gemini** found the registration, the forms, Rule and Rule Group, the budget resources and the CRUD of Bill, Category and Tag sound, and reported these points. All are fixed.

| Finding | Checked | Fix |
|---|---|---|
| A tag with a slash in its name could reach another tag. The node asked the tag search whether another tag is named like the ID, and the search returns at most 50 of the tags that have the text in their name. | Confirmed on both servers: with 51 tags before it in the list, the tag named like the ID is not found, and Delete would have removed it. | The node asks `/tags/{ID}` which tag the ID reaches, and refuses when it is another one. Unit tests, and a live test with the 51 tags. |
| A date filter took text that is no date, such as `last month`. Several lists then answer empty or unfiltered, without an error. | Confirmed for the budget sums, the limits of a budget, the bill on 6.4.0 and the available budgets on 6.4.0. | `asQueryDate` in `helpers/ranges.ts` refuses it. Used by every date that goes into a query: the ranges, the transaction list, the balance date of an account, the cron date, and later the report and recurrence operations. |
| Bill and Category took a range that starts after it ends. | The first review had found it too. | Fixed there. |
| An integration test of Budget Limit gave its mock `statusCode`, which the mock server does not read. | Confirmed: the test passed for another reason. | `status`. |
| The description of a bill's Currency did not say what a new bill gets without one. | The primary currency. | Said. |
| No test for the output modes of Bill or for the trace ID of Bill and Rule. | | Added. |

## Differences from the design

- The selector of Bill → Get Many is named `billFilterBy`, not `filterBy`. n8n keeps the value of a same-named parameter when the user switches resource, and Transaction → Get Many has a `filterBy` with other values. The design, section 3.2, now names every selector after its resource.
- The tag picker stores the tag's name, not its ID, because of the lookup order above. A value picked from the list stops working when the tag is renamed: a 404, not a hit on another tag.
- The name field of Tag → Create and Update is `tagName`, because `tag` is the picker.
- Tag → Update makes one more request (it reads the tag to keep its location), and two lookups more for a name with a slash.
- Tag → Update has a Remove Location switch, which is not a field of the API. A number field is never sent empty, so leaving Latitude empty could not mean "remove".
- Category → Get and Get Many have Start Date and End Date in Options, not in Filters: they change what a record reports, not which records come back.
- Budget has no Order field: both servers ignore `order` on create and on update.
- Budget → Get and Get Many have Start Date and End Date in Options too: they only fill `spent`.
- The selector of Budget Limit → Get Many is `budgetLimitFilterBy`.
- Some writes read first: Budget → Create lists `/currencies` when a currency is given; Budget → Update reads the budget when only part of an auto-budget changes; Budget Limit → Update reads the limit when only one date changes. The read and the write are two requests, so a change made in between by someone else can get through.
- Budget Limit → Get Many with one date returns the limits that overlap the range from or up to that date on both of its lists, not what `/budgets/{id}/limits` does by itself with one date.

## Still open

- One live test creates tags with all-digit names, which cannot carry the `tagx-` prefix. It deletes them in a `finally` block.

- Seen in probes of budget limits and not pinned by a test: after a crossed-date update, new limits of that currency that overlap the broken one also answer 500 and are stored, until the broken limit is deleted; a range that starts on a limit's last day returns it on `/budget-limits` but not on `/budgets/{id}/limits`; 6.4.0 takes limit dates after 2038-01-17 on create and 6.7.17 answers 422; an update can move a limit onto another limit's period; the amount of an available budget is prorated when a limit does not cover the whole period.
- A budget limit under the wrong budget surfaces as the server's HTTP 500 message. A check before the request would cost one more request on every call.
