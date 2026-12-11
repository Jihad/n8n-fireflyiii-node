# Firefly III server-behaviour verification (round 2, adversarial)

- Upstream source read: `firefly-iii/firefly-iii` shallow clones of **v6.7.15** (commit `18542db`, 2026-12-01) and **v6.4.0**, in `r2-opus-upstream/ff-6.7.15` and `r2-opus-upstream/ff-6.4.0`. Nothing from the clones was executed.
- Intermediate tags were read file-by-file with `gh api repos/firefly-iii/firefly-iii/contents/<path>?ref=<tag>`.
- Route tables were extracted from `routes/api.php` of both tags with a small parser (`r2-opus-scripts/routes.py`, output `r2-opus-routes-6.4.0.txt` and `r2-opus-routes-6.7.15.txt`).
- Paths below are upstream repo-relative. "6.7.15" means `@ v6.7.15`, "6.4.0" means `@ v6.4.0`.
- Laravel framework behaviour used in the reasoning (validation of `null`/arrays, `ConvertEmptyStringsToNull`, `Request::get` reading the JSON body) is standard Laravel 11/12 behaviour. It is not Firefly-specific source and was not re-read from vendor code, because `vendor/` is not in the repo. Passport was read from `laravel/passport@v13.12.0`, the version pinned in Firefly's `composer.lock`.

## Verdict table

| # | Verdict | One-line ruling |
|---|---|---|
| F1 | CONFIRMED | v6.7.15 is latest (2026-12-01); newest published spec is v6.7.8; v2 removed in v6.3.0; no route the node calls was removed (6.4.0 → 6.7.15). |
| F2 | CONFIRMED (+detail) | `start`/`end` in the body are validated but then ignored; the group runs over **all history** (capped at 31,337 hits per search), restricted only by `accounts`, which is read from the body. |
| F3 | CONFIRMED | `opening_balance` → 422 on store and on update (no normalisation). `opening_balance` **is** a valid `GET /transactions?type=` filter. `opening-balance` there silently means "all types". |
| F4 | REFUTED (both analysts) | `date[date]=…` makes `GET /accounts` fail with **HTTP 422** (`date` must be a valid date) on 6.4.0 and 6.7.15. It is neither silently ignored nor a 400. |
| F5 | CONFIRMED (+extra) | A liability without `liability_direction` → 422. Store accepts `interest_period` from config (6.7.15: daily/weekly/monthly/quarterly/half-year/yearly; 6.4.0: no daily). Update accepts only daily/monthly/yearly, so the node's "Quarterly" on update → 422. |
| F6 | Analyst B right | Budgets accept only `half_year` (store and update, 6.4.0 and 6.7.15); `half-year` → 422. Bills accept only `half-year`. Node is correct for both; BUG-09 is wrong. |
| F7 | Analyst B (Gemini) right on `account_id`; PARTIAL on currency | Server requires `accounts.*.account_id`; `id` is not read. Currency id/code is required (one of them) on **store** only. On update both are optional/nullable. Also: on 6.4.0–6.4.14 update requires `accounts`. |
| F8 | PARTIAL | Search: lowercase `loan`/`debt`/`mortgage` are valid keys (BUG-10 refuted). Unknown values silently fall back (6.4.0 → `all`, 6.7.15 → `normal`). `GET /accounts?type=` with an unknown value → 422. |
| F9 | CONFIRMED / REFUTED split | `notes:""` deletes the category note. `PUT` is partial (absent = unchanged). Server does **not** require `name` on update for accounts, bills, budgets or categories (the spec is wrong). |
| F10 | PARTIAL | Plural arrays required and singular prohibited: true since **v6.4.0** (≤6.3.x required the singular form). The signature description is true. "URL must be https" is **false**. Webhooks need the admin `allow_webhooks` setting. PAT works. |
| F11 | CONFIRMED | Only `where.account_id` → `update.account_id` (move all transactions); 204. |
| F12 | PARTIAL | Default `limit` = `listPageSize` (50) confirmed. Max: most endpoints silently clamp to 65,536; endpoints using `PaginationRequest` return 422 above 131,337. X-Trace-Id non-UUID → 400 confirmed. Bad `Accept` → **406**; bad or missing `Content-Type` on POST/PUT → 415. No rate limiting. |
| F13 | CONFIRMED (+corrections) | 12 `/exchange-rates` routes. `date` required on store, **already at 6.4.0**. `/currencies/{code}/cer` and `/currencies/default` already exist at 6.4.0 (not "new in 6.7"). |
| F14 | CONFIRMED | Bearer PAT works under `remote_user_guard` (the API uses `auth:api` explicitly). PAT creation in the UI works. OAuth `/oauth/authorize` throws the `StatefulGuard` TypeError (upstream issues #6619/#6831/#6977; docs say only PATs work in this mode). |
| F15 | CONFIRMED | `error_if_duplicate_hash` is ignored on PUT. `apply_rules` defaults to true on store and update. Splits are matched by `transaction_journal_id`; omitted splits are deleted (with one single-split exception). |
| F16 | CONFIRMED | Exactly 12 of 36 don't exist: `expense/revenue`; `income/{expense,budget,no-budget,bill,no-bill}`; `transfer/{expense,revenue,budget,no-budget,bill,no-bill}` → 404. |
| F17 | CONFIRMED (+correction) | `/subscriptions*` routes hit the same Bill controllers; `/bills*` intact and not deprecated. The alias already existed at 6.4.0 (it was only undocumented in that spec). |
| F18 | REFUTED as asked, but node still fails | `repeat_until` is `nullable`. However, store requires the **key** `repeat_until` or `nr_of_repetitions` to be present. The node omits both when unset → 422. |

---

## F1. Versions and removals: CONFIRMED

- `gh release list -R firefly-iii/firefly-iii`: `v6.7.15  Latest  2026-12-01T20:01:28Z`. A pre-release `develop-20261208` also exists. No tag newer than v6.7.15.
- `firefly-iii/api-docs` default branch is `v6.7.8`. The newest `dist/*.yaml` is `firefly-iii-v6.7.8-v1.yaml`. The last `-v2.yaml` is `firefly-iii-6.2.21-v2.yaml`.
- v6.3.0 release notes (published 2025-08-16) say: "Removed: … All v2 endpoints." and "All remaining API v2 endpoints are deprecated and removed in favour of the API v1 endpoints." Cross-check: `routes/api.php @ v6.2.21` has 15 `'prefix' => 'v2…'` groups; `@ v6.3.0` has 0; 6.4.0 and 6.7.15 have 0.
- Route diff 6.4.0 → 6.7.15:
  - **Removed:** `GET /autocomplete/{currencies-with-code,piggy-banks-with-balance,transactions-with-id}`.
  - **Renamed parameter only:** `GET|PUT /preferences/{preference}` → `{preferenceName}`; same URL shape.
  - **Moved:** the cron route moved from `routes/api-noauth.php` (6.4.0) into `routes/api.php:52` (6.7.15). The URL `/api/v1/cron/{cliToken}` is unchanged, and it is now `->withoutMiddleware(['api'])`.
  - The node calls none of the removed routes. Every endpoint in `Fireflyiii.node.ts` exists at 6.7.15.

## F2. `POST /rule-groups/{id}/trigger` with a JSON body: CONFIRMED, with precise effect

- `app/Api/V1/Requests/Models/RuleGroup/TriggerRequest.php:64-72 @ 6.7.15` (identical logic at 6.4.0):
  ```php
  $value = $this->query($field);
  ...
  return null === $this->query($field) ? null : Carbon::createFromFormat('Y-m-d', substr($value, 0, 10));
  ```
  `getAccounts()` uses `$this->get('accounts')`, lines 57-61. For a JSON request, Laravel's `get()` falls through to the JSON input bag, so the body `accounts` **is** used.
- `rules()`, lines 47-52, validates `start`/`end` from **all** input, body included. A body date is therefore validated (an invalid one → 422) and then discarded.
- `app/Api/V1/Controllers/Models/RuleGroup/TriggerController.php:147-161 @ 6.7.15`: an operator is added only `if (... null !== $parameters['start'])`. With body dates, no `date_after`/`date_before` operator is added; only `account_id:"1,2"` is added if accounts were given.
- `app/TransactionRules/Engine/SearchRuleEngine.php:270,360 @ 6.7.15`: each rule search runs with `setPage(1)` and `setLimit(31_337)`. `OperatorQuerySearch::setDate()`, line 239-242, is a no-op (`// $this->date = $date;`), so there is no implicit window.
- **Effect:** every active rule in the group runs against **all matching transactions across the user's entire history** (up to 31,337 per rule search, or per trigger for non-strict rules). The run is limited only by the account IDs, if given. Response is 204.
- Extra failure mode: if the user adds the "End Date" option but leaves it empty, the node sends `"end": ""`. `ConvertEmptyStringsToNull` (global middleware, `bootstrap/app.php:86 @ 6.7.15`) turns it into `null`. The `date` rule has no `nullable`, so the request → **422**.
- `POST /rules/{id}/trigger`: `Rule/TriggerRequest.php:62-71` reads `start`/`end` from the query and `accounts` via `get()` (rules `accounts.*` `exists:accounts,id`). The node sends query params there, so the date window works.

## F3. Transaction `type`: CONFIRMED

- Store: `app/Api/V1/Requests/Models/Transaction/StoreRequest.php:100 @ 6.7.15` (`:194 @ 6.4.0`):
  `'transactions.*.type' => ['required', 'in:withdrawal,deposit,transfer,opening-balance,reconciliation']`.
- Update: `UpdateRequest.php:153 @ 6.7.15` (`:259 @ 6.4.0`), the same `in:` list (not required).
- No normalisation: there is no `prepareForValidation` anywhere in `app/`. The global middleware are `TrimStrings` and `ConvertEmptyStringsToNull` only. `opening_balance` → 422 `transactions.0.type`.
- GET filter: `app/Support/Http/Api/TransactionFilter.php:55 @ 6.7.15` has `'opening_balance' => [OPENING_BALANCE]`, so the node's filter value is valid. Unknown values (including `opening-balance` with a hyphen) fall back to `all`, lines 80-81. With no `type`, `Transaction/ShowController.php:58` uses `'default'` (withdrawal, deposit, transfer only).

## F4. `GET /accounts?date[date]=2025-01-31`: REFUTED (it returns 422)

- 6.7.15: `Account/ShowController::index(ShowRequest $request)` (line 71) uses `ShowRequest`, an `AggregateFormRequest` that includes `DateRequest::class` (`Models/Account/ShowRequest.php:44`).
  - `app/Api/V1/Requests/DateRequest.php:33`: `return ['date' => 'date|after:1970-01-02|before:2038-01-17|'.$this->required];`
  - An array fails Laravel's `date` rule. The FormRequest is resolved before the controller body runs → `ValidationException` → 422. JSON clients are routed via `Handler.php:109`.
- 6.4.0: `app/Api/V1/Requests/Models/Account/ShowRequest.php:67`: `'date' => 'date'`, same result: 422.
- Gemini's evidence (`Controller.php:198-215`, `BadRequestException` caught → `date = NULL`) is real code. It is the legacy base-controller parser, and it does swallow the error. But the accounts index never reaches it, because FormRequest validation fails first.
- **Correction:** whenever the user fills "Account Balance Date", List Accounts fails with HTTP 422 on all versions checked. When the option is not added, `{}` serialises to nothing and the call succeeds.

## F5. Liability creation and `interest_period`: CONFIRMED, plus an extra bug

- `app/Api/V1/Requests/Models/Account/StoreRequest.php:123 @ 6.7.15` (`:119 @ 6.4.0`):
  `'liability_direction' => ['nullable', 'required_if:type,liability', 'required_if:type,liabilities', 'in:credit,debit']`.
  `required_if` is implicit, so an absent field → 422. Also required: `liability_type` (line 120, `in:loan,debt,mortgage`).
- Store `interest_period` (line 125) is `nullable|in:` + `config('firefly.interest_periods')`:
  - 6.7.15 (`config/firefly.php:346`): `daily, weekly, monthly, quarterly, half-year, yearly`
  - 6.4.0 (`config/firefly.php:309`): `weekly, monthly, quarterly, half-year, yearly`
- Update: `Account/UpdateRequest.php:117 @ 6.7.15` (`:112 @ 6.4.0`): `['required_if:type,liability', 'in:daily,monthly,yearly']`, with no `nullable`.
  - The node's **"Quarterly" → 422 on Update Account**.
  - "None" (`''` → `null`) → 422 on update too. The same applies to Liability Type "None" on update (line 114).
- Account `type` on store must be in `config('firefly.subTitlesByIdentifier')`, `config/firefly.php:358-365`: `asset, expense, revenue, cash, liabilities, liability`. The node's create options `import`, `initial-balance` and `reconciliation` → **422**.

## F6. `auto_budget_period` (disputed): analyst B (Gemini, API-12) is right; analyst A (Opus, BUG-09) is wrong

- Budget store: `app/Api/V1/Requests/Models/Budget/StoreRequest.php:92 @ 6.7.15` (`:81 @ 6.4.0`): `'in:daily,weekly,monthly,quarterly,half_year,yearly'`.
- Budget update: `UpdateRequest.php:94 @ 6.7.15` (`:93 @ 6.4.0`): the same list.
- So `half_year` is accepted on store and update, and `half-year` → **422**. The node's `half_year` (`budgets.resource.ts:249,362`) is correct. The OpenAPI `AutoBudgetPeriod` enum (`half-year`) is wrong. The web UI uses `half_year` too (`Http/Requests/BudgetFormStoreRequest.php:71`).
- Downstream with `half_year` (an upstream server quirk; the node cannot avoid it):
  - `BudgetRepository::store` (`:651-652`) calls `Navigation::startOfPeriod($today, 'half_year')`. `startOfPeriod` only knows `'half-year'`/`'6M'` (`Navigation.php:693`) and logs "Cannot do startOfPeriod" (`:723`), returning *today*. `endOfPeriod` does know `half_year`. So the **initial budget limit spans today → today+6 months**, not the calendar half.
  - The cron job `CreateAutoBudgetLimits` treats `half_year` as a magic day on 01-01/07-01 (`:364`).
  - For rollover/adjusted types it calls `Navigation::subtractPeriod($start, 'half_year')`. Its maps lack `half_year`, so it throws `FireflyException('Cannot do subtractPeriod…')` → rollover/adjusted half-year auto-budgets break in the cron. Reset type works.
  - With `half-year` the request never gets that far (422).
- Bills: `Bill/StoreRequest.php:88` `['in:weekly,monthly,quarterly,half-year,yearly', 'required']` and `Bill/UpdateRequest.php:89` (same at 6.4.0 `:86/:87`). The node's `half-year` is correct; `half_year` → 422; `daily` is not accepted for bills.

## F7. Piggy bank `accounts.*` and currency (disputed): ruling for Gemini on `account_id`; currency claim is only half right

- Store, `app/Api/V1/Requests/Models/PiggyBank/StoreRequest.php @ 6.7.15` (same at 6.4.0):
  - `:77` `'accounts.*.account_id' => ['required', 'numeric', 'belongsToUser:accounts,id']`
  - `:83-84` `transaction_currency_id`/`_code` each `required_without` the other, plus the after-validator error `require_currency_id_code` (`:143`)
- `parseAccounts()` (`Support/Request/ConvertsDataTypes.php:479-506`) reads only `account_id` and `current_amount`. An `id` key is ignored, and `account_id` is required → sending `accounts[].id` per the spec → 422. The node's `account_id` is correct; its extra `name` key is ignored.
- `transaction_currency_code`/`_id` are accepted on store (required one of them) **and** on update. On update they are only `['exists:…', 'nullable']` (`UpdateRequest.php:92-93`), not `required_without` as API-12 says.
- Opus's appendix ("the real server may well expect `accounts.*.account_id`") is right in direction but was left unresolved.
- Extra fact (affects the node): `PiggyBank/UpdateRequest.php @ 6.4.0:82` has `'accounts' => 'required'`.
  - This is true through **v6.4.14**; v6.4.15+ has `'accounts' => 'array'` (verified per tag).
  - On 6.4.0–6.4.14, Update Piggy Bank without account rows → 422.
  - On all versions, when accounts are sent, `PiggyBankFactory::linkToAccountIds` → `accounts()->sync()` **detaches accounts not listed**.

## F8. Account `type` mapping: PARTIAL (BUG-10 refuted)

- `app/Support/Http/Api/AccountFilter.php @ 6.7.15` (also 6.4.0) contains lowercase keys `'loan'`, `'mortgage'` and `'debt'`, plus the enum values `Loan`/`Debt`/`Mortgage`. The node's lowercase values are valid.
- Search (`Search/AccountController.php:65`): `$type = $request->input('type') ?? 'all'`, then `mapAccountTypes()`.
  - 6.7.15 (`AccountFilter.php:119-131`): comma-separated, unknown parts ignored; if nothing matched → `return $this->types['normal'];` = Asset, Expense, Revenue, Loan, Debt, Mortgage, silently.
  - 6.4.0 (`:92`): `return $this->types[$type] ?? $this->types['all'];`, silently.
  - Missing or invalid `field` → `response(null, 422)` with an empty body (`:67`).
- `GET /accounts?type=`: 6.7.15 `Account/AccountTypeApiRequest.php:37` (`'type' => sprintf('in:%s', implode(',', array_keys($this->types)))`) and 6.4.0 `Account/ShowRequest.php:71`. An unknown value → **422**. All of the node's List Accounts options are valid keys.

## F9. Category update and PUT semantics: notes wipe CONFIRMED; "name required on update" REFUTED

- The node sends `{"name":"X","notes":""}`. Global `ConvertEmptyStringsToNull` → `notes: null`.
- `getAllData()` includes a field when `$this->has()` is true (`ConvertsDataTypes.php:416`), and `has` is true for a present-but-null key.
- `stringWithNewlines()` returns `''` for non-scalar or null (`:261-262`). At 6.4.0 it is `(string)($this->get($field) ?? '')`.
- `Services/Internal/Update/CategoryUpdateService.php:134-136 @ 6.7.15` (also 6.4.0): `if ('' === $note) { $dbNote = …; $dbNote?->delete(); return; }` → **the existing note is deleted**.
- PUT is partial for categories, accounts, bills, budgets and piggy banks: every one uses `getAllData()` keyed on `has()`, so absent fields are left unchanged.
- `name` on update is **not** required. Account `UpdateRequest.php:98` is `min:1|max:1024|uniqueAccountForUser:%d`; Bill `:81` is `min:1|max:255|…`; Budget `:86` is `min:1|max:100|…`; Category is `min:1|max:100|…`. The OpenAPI `required: [name]` on `AccountUpdate`/`BillUpdate`/`BudgetUpdate`/`CategoryUpdate` is stricter than the server.
- Caveat: an empty string becomes null and then fails `min:1` → 422.

## F10. Webhooks: PARTIAL

- **Plural/singular:** `app/Api/V1/Requests/Models/Webhook/CreateRequest.php:80-88 @ 6.7.15` (same at 6.4.0 `:81-…`; `UpdateRequest` identical):
  - `'trigger' => 'prohibited'` and `'triggers' => ['required','array','min:1','max:10']`
  - `'response' => 'prohibited'` and `'responses' => [... 'max:1']`
  - `'delivery' => 'prohibited'` and `'deliveries' => [... 'max:1']`
  - The 6.7.8 spec `WebhookStore` still lists `required: [title, trigger, response, delivery, url]` while its properties are plural. The contradiction is confirmed.
- **Version boundary:** at v6.3.0 and v6.3.2 `'trigger' => required|in:…`, `'response' => required|…` and `'delivery' => required|…`; no plural rules exist, and name or numeric value is accepted. v6.4.0-alpha.1/beta.1 are still singular; **v6.4.0** (release note "New webhook triggers", discussion 10725) is the first plural version.
  - On 6.4.0 the singular form is **rejected (422, prohibited)**.
  - Supporting both ranges requires version detection (`GET /about`): singular for <6.4.0, plural for ≥6.4.0. Sending both fails on ≥6.4.0.
- **Signature:** `app/Helpers/Webhook/Sha3SignatureGenerator.php:72-80 @ 6.7.15`:
  ```php
  $payload = sprintf('%s.%s', $timestamp, $json);
  $signature = hash_hmac('sha3-256', $payload, (string) $message->webhook->secret);
  return sprintf('t=%s,v%d=%s', $timestamp, $this->getVersion(), $signature);
  ```
  - Sent as header `Signature` (`StandardWebhookSender.php:124`), POST, `Content-Type: application/json`, `allow_redirects => false` (`:120`).
  - `$json` is PHP `json_encode` with default flags (escaped `\/` and `\uXXXX`), so verification must use the raw body bytes.
  - The secret is `Str::random(24)` (`WebhookRepository.php:108`).
  - Quirk: `connect_timeout`/`timeout` are placed inside `headers` (`:125-127`), so no Guzzle timeout actually applies.
- **"URL must be https": REFUTED.**
  - The rule is `'url' => ['required', sprintf('url:%s', $validProtocols), new IsValidWebhookUrl()]` (`:89`), with `valid_url_protocols` from admin configuration. The default is `http,https,ftp,ftps,mailto,abacusfiiiapp` (`config/firefly.php:258`); at 6.4.0 it is `http,https,ftp,ftps,mailto`.
  - `IsValidWebhookUrl` (present at v6.6.0, absent at v6.5.0 and 6.4.0) resolves the host. It rejects unresolvable hosts and PHP "reserved" ranges, but explicitly allows `127.0.0.0/8`.
  - The "Has to start with `https`" text is only in the spec description.
- **Enums @ 6.7.15** (validated by enum *name*):
  - triggers `ANY, STORE_TRANSACTION, UPDATE_TRANSACTION, DESTROY_TRANSACTION, STORE_BUDGET, UPDATE_BUDGET, DESTROY_BUDGET, STORE_UPDATE_BUDGET_LIMIT`
  - responses `TRANSACTIONS, ACCOUNTS, BUDGET, RELEVANT, NONE`
  - deliveries `JSON`
  - `ANY` cannot be combined with other triggers.
  - Forbidden trigger/response pairs are in `config/webhooks.php` `forbidden_responses`. For example, transaction triggers cannot use `BUDGET`, and budget triggers cannot use `TRANSACTIONS`/`ACCOUNTS`.
- **Instance setting:** yes. `Webhook/StoreController.php:66-69`: `if (false === AppConfiguration::get('allow_webhooks', config('firefly.allow_webhooks'))->data) { throw new NotFoundHttpException('Webhooks are not enabled.'); }` → 404. The default comes from env `ALLOW_WEBHOOKS` (default `false`) and is admin-configurable. Sending is gated the same way (`Listeners/Model/Webhook/SendsWebhookMessages.php:39`).
- **PAT:** yes. The store uses `auth()->user()` (API guard = Passport, so PATs work) and sets `user_id`/`user_group_id` from that user (`WebhookRepository.php:110-111`). No role restriction exists in the webhook controllers.

## F11. Bulk transactions: CONFIRMED

- `config/bulk.php:28-35`: the only clauses are `where.account_id` and `update.account_id` (both `required|numeric|belongsToUser:accounts,id`).
- `Data/Bulk/TransactionController.php:73-79`: if the clause matches, `AccountDestroyService::moveTransactions($original, $destination)`; then `response()->json([], 204)`.
- Input is the `query` parameter, a JSON string with `max:255`. The route is exempt from the Content-Type check.

## F12. Pagination and headers: PARTIAL

- **Default limit:** `Controller.php:245` and `PaginationRequest.php:72` use `Preferences::getForUser($user, 'listPageSize', 50)`. Confirmed.
- **Maximum limit:**
  - Legacy `Controller::getParameters()` uses `clamp($value, 1, 2 ** 16)` (`:236`), a silent clamp to 65,536. Page is clamped the same way.
  - Endpoints using `PaginationRequest` validate `'limit' => ['numeric','min:1','max:131337']` (`:55`) → 422 outside 1..131,337. Those endpoints include accounts index, categories index, transaction search, autocomplete and `PaginationDateRangeRequest` users. The 6.4.0 accounts index has the same 131,337 limit.
- **X-Trace-Id:** `Http/Middleware/AcceptHeaders.php:80`. A non-empty, trimmed value must match `/^[a-f\d]{8}(-[a-f\d]{4}){4}[a-f\d]{8}$/i`, which is exactly the canonical 8-4-4-4-12 hex UUID of any version. Otherwise `BadRequestHttpException('Bad X-Trace-Id header.')` → **400** (`Handler.php:142-145`). Confirmed.
  - Exception at 6.7.15: the cron route skips this middleware.
- **Headers:**
  - A bad `Accept` → `BadHttpHeaderException`, whose default `statusCode = 406` (`BadHttpHeaderException.php:31`). That is **406, not 415**. Controllers also require `Accept` compatible with `application/json`/`application/vnd.api+json`; `*/*` is fine.
  - POST/PUT with a missing `Content-Type` → 415 (`:61-65`). A disallowed `Content-Type` → 415 (`:67-75`).
  - Exempt from the Content-Type check: `api.v1.data.bulk.transactions` and (6.7.15) `api.v1.attachments.upload`.
- **Rate limiting:** none. The API middleware group is `AcceptHeaders, 'auth:api', Binder, CatchBlockedUsers` (`bootstrap/app.php:108-116 @ 6.7.15`); at 6.4.0 it is `AcceptHeaders, EnsureFrontendRequestsAreStateful, 'auth:api,sanctum', 'bindings'` (`Kernel.php:178-183`). There is no `throttle` or `RateLimiter` on API routes.

## F13. Exchange rates and currencies: CONFIRMED, with corrections

- `routes/api.php:84-112 @ 6.7.15`; the same 12 routes exist at 6.4.0:
  - `GET /exchange-rates`
  - `GET|PUT|DELETE /exchange-rates/{id}`
  - `GET|DELETE /exchange-rates/{from}/{to}`
  - `GET|PUT|DELETE /exchange-rates/{from}/{to}/{date}`
  - `POST /exchange-rates`
  - `POST /exchange-rates/by-date/{date}` (body `from`, `rates{}`)
  - `POST /exchange-rates/by-currencies/{from}/{to}` (body: map `date → rate`)
- `CurrencyExchangeRate/StoreRequest.php:67 @ 6.7.15`: `'date' => ['required', 'date', …]`; also `rate` (`gt:0`), `from` and `to` are required. **Already required at 6.4.0** (`:65`). The 6.4.0 *spec* was wrong (it listed `from, to, rates`); this was a spec fix, not a server change.
- Currencies (`routes/api.php:645-687 @ 6.7.15`):
  - `GET /currencies`, `PUT /currencies/{code?}`, `GET /currencies/primary`, `GET /currencies/default`, `GET /currencies/{code}`
  - `POST /currencies/{code}/{enable,disable,primary}`
  - `GET /currencies/{code}/{accounts,available-budgets,bills,budget-limits,cer,recurrences,rules,transactions}`
  - Admin only (`api-admin`): `POST /currencies` and `DELETE /currencies/{code}`
  - `/cer` and `/default` already exist at 6.4.0 (`r2-opus-routes-6.4.0.txt`, lines 624/637). They are not "new in 6.7".

## F14. Authentication under `remote_user_guard`: CONFIRMED

- The API middleware uses the explicit guard `'auth:api'` (`bootstrap/app.php:113 @ 6.7.15`; `'auth:api,sanctum'` at 6.4.0). `config/auth.php` defines `api => driver passport, provider users`. The default guard is therefore irrelevant to `/api/v1/*`, and `Authorization: Bearer <PAT>` authenticates in remote-user mode.
- Proxy caveat: the auth proxy must pass `/api/*` and the `Authorization` header through.
- PAT creation in the UI:
  - `routes/web.php:47-60` registers `POST /oauth/personal-access-tokens` under `user-full-auth`, which is `Authenticate` with the default guard. Under remote-user mode the proxy header logs the user in.
  - `Profile/OAuthController::storePersonalAccessToken` → `$request->user()->createToken(...)`.
  - No branch disables the OAuth page for non-`web` guards; `$internalAuth` is computed but unused there.
- OAuth authorization-code failure:
  - `config/passport.php:39`: `'guard' => env_default_when_empty(env('AUTHENTICATION_GUARD'), 'web')`.
  - Passport v13.12.0 `PassportServiceProvider.php:109`: `->needs(StatefulGuard::class)->give(fn () => Auth::guard(config('passport.guard', null)))`, and `AuthorizationController::__construct(..., protected StatefulGuard $guard, ...)`.
  - `Support/Authentication/RemoteUserGuard.php:40`: `final class RemoteUserGuard implements Guard`, which is not `StatefulGuard` → TypeError on `GET /oauth/authorize`.
  - Upstream issues: #6619 "TypeError on OAuth-Login when using a remote_user_guard"; #6831; #6977 (quotes `AuthorizationController::__construct(): Argument #3 ($guard) must be of type Illuminate\Contracts\Auth\StatefulGuard, FireflyIII\Support\Authentication\RemoteUserGuard given`; the maintainer says it is documented).
  - Docs: `firefly-iii/docs docs/docs/explanation/data-importer/introduction.md:37`: "If you use Firefly III with 'remote user authentication' (for example Authelia) the data importer can only use personal access tokens."

## F15. Transaction update semantics: CONFIRMED

- `error_if_duplicate_hash` is not in `Transaction/UpdateRequest` `getAll()` (`:119-136` reads only `transactions`, `apply_rules`, `fire_webhooks`, `batch_submission`, `group_title`) and has no rule → **silently ignored** on PUT.
- `apply_rules` defaults to **true** on store (`StoreRequest.php:70` `$this->boolean('apply_rules', true)`) and on update (`UpdateController.php:90` `$data['apply_rules'] ?? true`), same at 6.4.0. `fire_webhooks` also defaults to true.
- `error_if_duplicate_hash` defaults to **false** on store (`StoreRequest.php:68`). The node's collection default sends `true`.
- Splits (`Services/Internal/Update/GroupUpdateService.php`):
  - `:69-77`: if exactly 1 split is submitted and the group has exactly 1 journal, that journal is updated regardless of id.
  - Otherwise `:185` matches `transaction_journal_id`. Unknown, missing or 0 → a **new** split is created (type copied from a random sibling). `:97-110` `array_diff($existing, $updated)` → **every existing split not referenced is destroyed**.
  - The validator (`Validation/GroupValidation.php validateJournalId`) rejects only a non-zero id that is not in the group. With ≥2 splits, `group_title` is mandatory (`validateGroupDescription`).

## F16. Insight routes: CONFIRMED

`routes/api.php:236-305 @ 6.7.15` registers:

- **expense:** `expense, asset, total, bill, no-bill, subscription, no-subscription, budget, no-budget, category, no-category, tag, no-tag`
- **income:** `revenue, asset, total, category, no-category, tag, no-tag`
- **transfer:** `asset, category, no-category, tag, no-tag, total`

Of the node's 36 combinations, these 12 do not exist (→ 404 JSON `Resource not found`):

- `/insight/expense/revenue`
- `/insight/income/expense`, `/insight/income/budget`, `/insight/income/no-budget`, `/insight/income/bill`, `/insight/income/no-bill`
- `/insight/transfer/expense`, `/insight/transfer/revenue`, `/insight/transfer/budget`, `/insight/transfer/no-budget`, `/insight/transfer/bill`, `/insight/transfer/no-bill`

The same 24 valid combinations exist at 6.4.0.

## F17. `/subscriptions` alias: CONFIRMED (+correction)

- `routes/api.php:379-415 @ 6.7.15`: the `v1/bills` and `v1/subscriptions` groups both use namespace `Models\Bill` with identical `ShowController/StoreController/UpdateController/DestroyController/ListController` methods.
- No deprecation in routes or the 6.7.8 spec (no `deprecated:` anywhere in it). The spec text says "this endpoint is an alias of `/bills`".
- The `/subscriptions` routes (and `/autocomplete/subscriptions`, `/data/export/subscriptions`) **already exist at 6.4.0**. Only `insight/expense/{subscription,no-subscription}` were added after 6.4.0.

## F18. Recurrence `repeat_until`: REFUTED as asked; the node still breaks

- `Recurrence/StoreRequest.php:87 @ 6.7.15`: `'repeat_until' => ['nullable', 'date']`. It is not required by the rule list.
- But `withValidator` → `validateRecurringConfig` (`Validation/RecurrenceValidation.php:86-101`, identical at 6.4.0):
  ```php
  $reps = array_key_exists('nr_of_repetitions', $data) ? (int) $data['nr_of_repetitions'] : null;
  $repeatUntil = array_key_exists('repeat_until', $data) ? new Carbon($data['repeat_until']) : null;
  if (null === $reps && !$repeatUntil instanceof Carbon) { … errors 'require_repeat_until' … }
  ```
  The message is "Require either a number of repetitions, or an end date (repeat_until). Not both."
- The node sets `repeat_until: formattedRepeatUntil || undefined` (dropped by JSON) and adds `nr_of_repetitions` only if the user added it. So **an open-ended recurrence → 422**.
- Workaround: send `"repeat_until": null`. A present key with a null value passes: `new Carbon(null)` is "now", and the rule is nullable.
- Sending both values → 422 (`:79-83`, `:98-100`).

---

## Additional server-side facts that break or skew existing node operations

1. **Create Account** type options `import`, `initial-balance` and `reconciliation` → 422. The server accepts only `asset, expense, revenue, cash, liabilities, liability` (F5).
2. **Update Account**: Interest Period "Quarterly" or "None", and Liability Type "None" → 422. The update rules are `in:daily,monthly,yearly` / `in:loan,debt,mortgage` without `nullable` (F5).
3. **Create Account (liability)**: no `liability_direction` field → always 422 for `liability`/`liabilities` (F5).
4. **List Accounts** with "Account Balance Date" set → always 422 (F4).
5. **Trigger Rule Group**: date range silently ignored, so rules run on the whole history. An added-but-empty End Date → 422 (F2).
6. **Update Category**: always wipes notes unless notes are re-entered (F9).
7. **Create/Update Transaction** with type "Opening Balance" → 422 (F3).
8. **Create Transaction**: the node defaults `error_if_duplicate_hash: true` (server default `false`), so re-running a workflow with identical splits returns 422 "duplicate". On update the flag is ignored.
9. **Update Transaction**: any split not echoed back with its `transaction_journal_id` is deleted. A split sent without an id is created as new (F15). With more than one split, `group_title` must be sent.
10. **Create Recurrence** with neither Number of Repetitions nor Repeat Until → 422 (F18).
11. **Update Piggy Bank** without account rows → 422 on Firefly 6.4.0–6.4.14. With account rows on any version, unlisted accounts are detached (F7).
12. **Create Budget** with Auto Budget Period "Half Year" works, but upstream creates the first limit from today for 6 months. Rollover/adjusted half-year budgets later crash the auto-budget cron (`subtractPeriod` lacks `half_year`). This is an upstream bug, worth a UI notice (F6).
13. **Search → Accounts**: an unrecognised `type` silently widens the result set. A missing or invalid `field` → 422 with an **empty body**. Pagination options are ignored (all hits returned in one page).
14. **Insights**: the 12 combinations listed in F16 → 404.
15. **Webhooks**, when implemented: 404 unless the admin enabled webhooks; payload shape must switch at 6.4.0; Firefly does not follow redirects; the target host must resolve from the Firefly container.
