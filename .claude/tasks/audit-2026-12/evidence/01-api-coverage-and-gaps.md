# Firefly III API Coverage, Mapping Correctness & Opportunities Audit

- **Target Repository**: `<repo>` (`n8n-nodes-fireflyiii` v1.1.0, released 2026-02-10)
- **Bundled Baseline Spec**: `.claude/docs/firefly-iii-6.4.0-v1.yaml` (Firefly III API v1 `v6.4.0` — 163 paths, 229 operations, 28 tags)
- **Latest Upstream Spec Compared**: `firefly-iii/api-docs` `dist/firefly-iii-v6.7.8-v1.yaml` (`v6.7.8` — 175 paths, 244 operations, 28 tags)
- **Latest Upstream Firefly III Release Checked**: `v6.7.15` (released 2026-12-01; `routes/api.php` and PHP `FormRequest`/Controller validation verified directly against `firefly-iii/firefly-iii@v6.7.15`)
- **Audit Date**: 2026-12-10
- **Methodology**: All operation counts, path joins, parameter diffs, and 6.4.0→6.7.8 spec diffs were generated programmatically via Python/Ruby scripts in this scratchpad (`gemini-audit.py`, `gemini-param-and-drift.py`, `gemini-generate-matrix.py`). Suspicious spec-vs-node mismatches were cross-checked directly against Firefly III's upstream PHP validation source code to prevent false positives caused by inaccuracies in Firefly III's own OpenAPI YAML. Inferences are explicitly labeled **[Inference]**.

---

## Executive Summary & Headline Totals

| Metric | Value | How Verified |
|---|---:|---|
| Bundled OpenAPI v6.4.0 paths / operations / tags | **163 / 229 / 28** | Script-parsed `.claude/docs/firefly-iii-6.4.0-v1.yaml` |
| Node logical API call sites in `Fireflyiii.node.ts` | **89** (86 `fireflyApiRequest` + 2 via `handleTransaction` + 1 `fireflyApiRequestV2`) | Script-parsed `nodes/FireFlyIII/Fireflyiii.node.ts` |
| Bundled v6.4.0 operations implemented (after expanding dynamic `general` dropdowns) | **121 / 229 (52.8%)** | Machine join of expanded node endpoints vs v6.4.0 spec |
| Bundled v6.4.0 operations missing | **108 / 229 (47.2%)** | Machine set difference (12 tags at 0%, 6 partial, 10 at 100%) |
| Implemented static calls NOT in v6.4.0 spec | **0** | Machine join (`invalid_static == 0`) |
| Invalid dynamic endpoint combinations exposed in UI | **12** (all in `general.getInsights`) | Cross-product of `insightScope` (3) × `groupBy` (12) = 36 vs 24 spec ops |
| Upstream v6.7.8 spec paths / operations | **175 / 244** (+18 added, −3 removed vs v6.4.0) | Machine diff of `v6.4.0` vs `v6.7.8` YAML |
| Upstream v6.7.15 routes added after v6.7.8 spec | **+1** (`GET /v1/notifications/test/{channel}`) | Unified diff of `routes/api.php` `v6.7.8` vs `v6.7.15` |
| Breaking endpoint removals affecting implemented node ops (6.4.0 → 6.7.15) | **0** | Verified via spec diff & `routes/api.php@v6.7.15` |

---

## 1. Machine-Derived Coverage Matrix (v6.4.0) & `CLAUDE.md` Verification

### Methodology & Expansion Rules
`Fireflyiii.node.ts` contains **89** logical operation branches invoking the API (`86` direct `fireflyApiRequest.call`, `2` via `handleTransaction.call` → `fireflyApiRequest`, and `1` via `fireflyApiRequestV2.call`). Three operations in `resource: 'general'` interpolate UI dropdown options into the endpoint path:
- `general.searchAll` (`GET /search/${searchFor}`, `Fireflyiii.node.ts:294`) expands via `general.resource.ts:56-67` to **2** valid spec operations (`/search/transactions`, `/search/accounts`).
- `general.getInsights` (`GET /insight/${insightScope}/${groupBy}`, `Fireflyiii.node.ts:325`) expands via `general.resource.ts:206-252` to 3 × 12 = 36 combinations: **24** match all 24 `insight` spec operations, while **12** do not exist in the API (Finding `API-05`).
- `general.exportData` (`GET /data/export/${exportType}`, `Fireflyiii.node.ts:344`) expands via `general.resource.ts:378-388` to **9** valid spec operations under tag `data`.

Accounting for expansion: `89 - 3 + 2 + 24 + 9 = 121` matched v6.4.0 operations.

### Per-Tag Coverage Summary (Firefly III OpenAPI v6.4.0)

| Spec Tag | Total Ops | Implemented | Missing | Coverage | Missing Operations |
|---|---:|---:|---:|---:|---|
| `about` | 3 | 3 | 0 | 100.0% | — |
| `accounts` | 8 | 8 | 0 | 100.0% | — |
| `attachments` | 7 | 0 | 7 | 0.0% | All 7 ops (see full matrix below) |
| `autocomplete` | 17 | 0 | 17 | 0.0% | All 17 ops (see full matrix below) |
| `available_budgets` | 2 | 2 | 0 | 100.0% | — |
| `bills` | 8 | 8 | 0 | 100.0% | — |
| `budgets` | 15 | 15 | 0 | 100.0% | — |
| `categories` | 7 | 6 | 1 | 85.7% | `GET /categories/{id}/attachments` |
| `charts` | 4 | 0 | 4 | 0.0% | `GET /chart/account/overview`, `GET /chart/balance/balance`, `GET /chart/budget/overview`, `GET /chart/category/overview` |
| `configuration` | 3 | 0 | 3 | 0.0% | `GET /configuration`, `GET /configuration/{name}`, `PUT /configuration/{name}` |
| `currencies` | 16 | 0 | 16 | 0.0% | All 16 ops (see full matrix below) |
| `currency_exchange_rates` | 12 | 0 | 12 | 0.0% | All 12 ops (see full matrix below) |
| `data` | 12 | 9 | 3 | 75.0% | `POST /data/bulk/transactions`, `DELETE /data/destroy`, `DELETE /data/purge` |
| `insight` | 24 | 24 | 0 | 100.0% | — |
| `links` | 11 | 0 | 11 | 0.0% | All 11 ops (see full matrix below) |
| `object_groups` | 6 | 6 | 0 | 100.0% | — |
| `piggy_banks` | 7 | 7 | 0 | 100.0% | — |
| `preferences` | 4 | 0 | 4 | 0.0% | `GET /preferences`, `POST /preferences`, `GET /preferences/{name}`, `PUT /preferences/{name}` |
| `recurrences` | 7 | 6 | 1 | 85.7% | `GET /recurrences/{id}/transactions` |
| `rule_groups` | 8 | 5 | 3 | 62.5% | `POST /rule-groups`, `DELETE /rule-groups/{id}`, `PUT /rule-groups/{id}` |
| `rules` | 7 | 4 | 3 | 57.1% | `POST /rules`, `DELETE /rules/{id}`, `PUT /rules/{id}` |
| `search` | 2 | 2 | 0 | 100.0% | — |
| `summary` | 1 | 0 | 1 | 0.0% | `GET /summary/basic` |
| `tags` | 7 | 6 | 1 | 85.7% | `GET /tags/{tag}/attachments` |
| `transactions` | 10 | 10 | 0 | 100.0% | — |
| `user_groups` | 3 | 0 | 3 | 0.0% | `GET /user-groups`, `GET /user-groups/{id}`, `PUT /user-groups/{id}` |
| `users` | 5 | 0 | 5 | 0.0% | All 5 ops (see full matrix below) |
| `webhooks` | 13 | 0 | 13 | 0.0% | All 13 ops (see full matrix below) |
| **TOTAL (28 tags, 163 paths)** | **229** | **121** | **108** | **52.8%** | **108 missing ops across 18 tags** |

### Complete Operation-Level Coverage Matrix (All 229 Operations in v6.4.0)

| Tag | Method | Path | Operation ID | Status | Node Resource.Operation (Line) |
|---|---|---|---|---|---|
| `about` | `GET` | `/about` | `getAbout` | Implemented | `about.getSystemInfo` (`Fireflyiii.node.ts:384`) |
| `about` | `GET` | `/about/user` | `getCurrentUser` | Implemented | `about.getUserInfo` (`Fireflyiii.node.ts:390`) |
| `about` | `GET` | `/cron/{cliToken}` | `getCron` | Implemented | `about.runCronJobs` (`Fireflyiii.node.ts:413`) |
| `accounts` | `GET` | `/accounts` | `listAccount` | Implemented | `accounts.listAccounts` (`Fireflyiii.node.ts:471`) |
| `accounts` | `POST` | `/accounts` | `storeAccount` | Implemented | `accounts.createAccount` (`Fireflyiii.node.ts:486`) |
| `accounts` | `DELETE` | `/accounts/{id}` | `deleteAccount` | Implemented | `accounts.deleteAccount` (`Fireflyiii.node.ts:517`) |
| `accounts` | `GET` | `/accounts/{id}` | `getAccount` | Implemented | `accounts.getAccount` (`Fireflyiii.node.ts:499`) |
| `accounts` | `PUT` | `/accounts/{id}` | `updateAccount` | Implemented | `accounts.updateAccount` (`Fireflyiii.node.ts:508`) |
| `accounts` | `GET` | `/accounts/{id}/attachments` | `listAttachmentByAccount` | Implemented | `accounts.getAttachments` (`Fireflyiii.node.ts:449`) |
| `accounts` | `GET` | `/accounts/{id}/piggy-banks` | `listPiggyBankByAccount` | Implemented | `accounts.getPiggyBanks` (`Fireflyiii.node.ts:457`) |
| `accounts` | `GET` | `/accounts/{id}/transactions` | `listTransactionByAccount` | Implemented | `accounts.getTransactions` (`Fireflyiii.node.ts:436`) |
| `attachments` | `GET` | `/attachments` | `listAttachment` | Missing | — |
| `attachments` | `POST` | `/attachments` | `storeAttachment` | Missing | — |
| `attachments` | `DELETE` | `/attachments/{id}` | `deleteAttachment` | Missing | — |
| `attachments` | `GET` | `/attachments/{id}` | `getAttachment` | Missing | — |
| `attachments` | `PUT` | `/attachments/{id}` | `updateAttachment` | Missing | — |
| `attachments` | `GET` | `/attachments/{id}/download` | `downloadAttachment` | Missing | — |
| `attachments` | `POST` | `/attachments/{id}/upload` | `uploadAttachment` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/accounts` | `getAccountsAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/bills` | `getBillsAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/budgets` | `getBudgetsAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/categories` | `getCategoriesAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/currencies` | `getCurrenciesAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/currencies-with-code` | `getCurrenciesCodeAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/object-groups` | `getObjectGroupsAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/piggy-banks` | `getPiggiesAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/piggy-banks-with-balance` | `getPiggiesBalanceAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/recurring` | `getRecurringAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/rule-groups` | `getRuleGroupsAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/rules` | `getRulesAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/subscriptions` | `getSubscriptionsAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/tags` | `getTagAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/transaction-types` | `getTransactionTypesAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/transactions` | `getTransactionsAC` | Missing | — |
| `autocomplete` | `GET` | `/autocomplete/transactions-with-id` | `getTransactionsIDAC` | Missing | — |
| `available_budgets` | `GET` | `/available-budgets` | `listAvailableBudgets` | Implemented | `availableBudgets.listAvailableBudgets` (`Fireflyiii.node.ts:1658`) |
| `available_budgets` | `GET` | `/available-budgets/{id}` | `getAvailableBudget` | Implemented | `availableBudgets.getAvailableBudget` (`Fireflyiii.node.ts:1671`) |
| `bills` | `GET` | `/bills` | `listBill` | Implemented | `bills.listBills` (`Fireflyiii.node.ts:536`) |
| `bills` | `POST` | `/bills` | `storeBill` | Implemented | `bills.createBill` (`Fireflyiii.node.ts:561`) |
| `bills` | `DELETE` | `/bills/{id}` | `deleteBill` | Implemented | `bills.deleteBill` (`Fireflyiii.node.ts:595`) |
| `bills` | `GET` | `/bills/{id}` | `getBill` | Implemented | `bills.getBill` (`Fireflyiii.node.ts:548`) |
| `bills` | `PUT` | `/bills/{id}` | `updateBill` | Implemented | `bills.updateBill` (`Fireflyiii.node.ts:586`) |
| `bills` | `GET` | `/bills/{id}/attachments` | `listAttachmentByBill` | Implemented | `bills.getAttachments` (`Fireflyiii.node.ts:608`) |
| `bills` | `GET` | `/bills/{id}/rules` | `listRuleByBill` | Implemented | `bills.getRules` (`Fireflyiii.node.ts:624`) |
| `bills` | `GET` | `/bills/{id}/transactions` | `listTransactionByBill` | Implemented | `bills.getTransactions` (`Fireflyiii.node.ts:641`) |
| `budgets` | `GET` | `/budget-limits` | `listBudgetLimit` | Implemented | `budgets.listAllBudgetLimits` (`Fireflyiii.node.ts:857`) |
| `budgets` | `GET` | `/budgets` | `listBudget` | Implemented | `budgets.listBudgets` (`Fireflyiii.node.ts:665`) |
| `budgets` | `POST` | `/budgets` | `storeBudget` | Implemented | `budgets.createBudget` (`Fireflyiii.node.ts:690`) |
| `budgets` | `GET` | `/budgets/transactions-without-budget` | `listTransactionWithoutBudget` | Implemented | `budgets.getTransactionsWithoutBudget` (`Fireflyiii.node.ts:874`) |
| `budgets` | `DELETE` | `/budgets/{id}` | `deleteBudget` | Implemented | `budgets.deleteBudget` (`Fireflyiii.node.ts:712`) |
| `budgets` | `GET` | `/budgets/{id}` | `getBudget` | Implemented | `budgets.getBudget` (`Fireflyiii.node.ts:678`) |
| `budgets` | `PUT` | `/budgets/{id}` | `updateBudget` | Implemented | `budgets.updateBudget` (`Fireflyiii.node.ts:703`) |
| `budgets` | `GET` | `/budgets/{id}/attachments` | `listAttachmentByBudget` | Implemented | `budgets.getAttachments` (`Fireflyiii.node.ts:817`) |
| `budgets` | `GET` | `/budgets/{id}/limits` | `listBudgetLimitByBudget` | Implemented | `budgets.listBudgetLimits` (`Fireflyiii.node.ts:723`) |
| `budgets` | `POST` | `/budgets/{id}/limits` | `storeBudgetLimit` | Implemented | `budgets.createBudgetLimit` (`Fireflyiii.node.ts:742`) |
| `budgets` | `DELETE` | `/budgets/{id}/limits/{limitId}` | `deleteBudgetLimit` | Implemented | `budgets.deleteBudgetLimit` (`Fireflyiii.node.ts:782`) |
| `budgets` | `GET` | `/budgets/{id}/limits/{limitId}` | `getBudgetLimit` | Implemented | `budgets.getBudgetLimit` (`Fireflyiii.node.ts:758`) |
| `budgets` | `PUT` | `/budgets/{id}/limits/{limitId}` | `updateBudgetLimit` | Implemented | `budgets.updateBudgetLimit` (`Fireflyiii.node.ts:772`) |
| `budgets` | `GET` | `/budgets/{id}/limits/{limitId}/transactions` | `listTransactionByBudgetLimit` | Implemented | `budgets.getLimitTransactions` (`Fireflyiii.node.ts:836`) |
| `budgets` | `GET` | `/budgets/{id}/transactions` | `listTransactionByBudget` | Implemented | `budgets.getTransactions` (`Fireflyiii.node.ts:799`) |
| `categories` | `GET` | `/categories` | `listCategory` | Implemented | `categories.listCategories` (`Fireflyiii.node.ts:897`) |
| `categories` | `POST` | `/categories` | `storeCategory` | Implemented | `categories.createCategory` (`Fireflyiii.node.ts:909`) |
| `categories` | `DELETE` | `/categories/{id}` | `deleteCategory` | Implemented | `categories.deleteCategory` (`Fireflyiii.node.ts:943`) |
| `categories` | `GET` | `/categories/{id}` | `getCategory` | Implemented | `categories.getCategory` (`Fireflyiii.node.ts:921`) |
| `categories` | `PUT` | `/categories/{id}` | `updateCategory` | Implemented | `categories.updateCategory` (`Fireflyiii.node.ts:931`) |
| `categories` | `GET` | `/categories/{id}/attachments` | `listAttachmentByCategory` | Missing | — |
| `categories` | `GET` | `/categories/{id}/transactions` | `listTransactionByCategory` | Implemented | `categories.getTransactionsByCategory` (`Fireflyiii.node.ts:957`) |
| `charts` | `GET` | `/chart/account/overview` | `getChartAccountOverview` | Missing | — |
| `charts` | `GET` | `/chart/balance/balance` | `getChartBalance` | Missing | — |
| `charts` | `GET` | `/chart/budget/overview` | `getChartBudgetOverview` | Missing | — |
| `charts` | `GET` | `/chart/category/overview` | `getChartCategoryOverview` | Missing | — |
| `configuration` | `GET` | `/configuration` | `getConfiguration` | Missing | — |
| `configuration` | `GET` | `/configuration/{name}` | `getSingleConfiguration` | Missing | — |
| `configuration` | `PUT` | `/configuration/{name}` | `setConfiguration` | Missing | — |
| `currencies` | `GET` | `/currencies` | `listCurrency` | Missing | — |
| `currencies` | `POST` | `/currencies` | `storeCurrency` | Missing | — |
| `currencies` | `GET` | `/currencies/primary` | `getPrimaryCurrency` | Missing | — |
| `currencies` | `DELETE` | `/currencies/{code}` | `deleteCurrency` | Missing | — |
| `currencies` | `GET` | `/currencies/{code}` | `getCurrency` | Missing | — |
| `currencies` | `PUT` | `/currencies/{code}` | `updateCurrency` | Missing | — |
| `currencies` | `GET` | `/currencies/{code}/accounts` | `listAccountByCurrency` | Missing | — |
| `currencies` | `GET` | `/currencies/{code}/available-budgets` | `listAvailableBudgetByCurrency` | Missing | — |
| `currencies` | `GET` | `/currencies/{code}/bills` | `listBillByCurrency` | Missing | — |
| `currencies` | `GET` | `/currencies/{code}/budget-limits` | `listBudgetLimitByCurrency` | Missing | — |
| `currencies` | `POST` | `/currencies/{code}/disable` | `disableCurrency` | Missing | — |
| `currencies` | `POST` | `/currencies/{code}/enable` | `enableCurrency` | Missing | — |
| `currencies` | `POST` | `/currencies/{code}/primary` | `primaryCurrency` | Missing | — |
| `currencies` | `GET` | `/currencies/{code}/recurrences` | `listRecurrenceByCurrency` | Missing | — |
| `currencies` | `GET` | `/currencies/{code}/rules` | `listRuleByCurrency` | Missing | — |
| `currencies` | `GET` | `/currencies/{code}/transactions` | `listTransactionByCurrency` | Missing | — |
| `currency_exchange_rates` | `GET` | `/exchange-rates` | `listCurrencyExchangeRates` | Missing | — |
| `currency_exchange_rates` | `POST` | `/exchange-rates` | `storeCurrencyExchangeRate` | Missing | — |
| `currency_exchange_rates` | `POST` | `/exchange-rates/by-currencies/{from}/{to}` | `storeCurrencyExchangeRatesByPair` | Missing | — |
| `currency_exchange_rates` | `POST` | `/exchange-rates/by-date/{date}` | `storeCurrencyExchangeRatesByDate` | Missing | — |
| `currency_exchange_rates` | `DELETE` | `/exchange-rates/{from}/{to}` | `deleteSpecificCurrencyExchangeRates` | Missing | — |
| `currency_exchange_rates` | `GET` | `/exchange-rates/{from}/{to}` | `listSpecificCurrencyExchangeRates` | Missing | — |
| `currency_exchange_rates` | `DELETE` | `/exchange-rates/{from}/{to}/{date}` | `deleteSpecificCurrencyExchangeRateOnDate` | Missing | — |
| `currency_exchange_rates` | `GET` | `/exchange-rates/{from}/{to}/{date}` | `listSpecificCurrencyExchangeRateOnDate` | Missing | — |
| `currency_exchange_rates` | `PUT` | `/exchange-rates/{from}/{to}/{date}` | `updateCurrencyExchangeRateByDate` | Missing | — |
| `currency_exchange_rates` | `DELETE` | `/exchange-rates/{id}` | `deleteSpecificCurrencyExchangeRate` | Missing | — |
| `currency_exchange_rates` | `GET` | `/exchange-rates/{id}` | `listSpecificCurrencyExchangeRate` | Missing | — |
| `currency_exchange_rates` | `PUT` | `/exchange-rates/{id}` | `updateCurrencyExchangeRate` | Missing | — |
| `data` | `POST` | `/data/bulk/transactions` | `bulkUpdateTransactions` | Missing | — |
| `data` | `DELETE` | `/data/destroy` | `destroyData` | Missing | — |
| `data` | `GET` | `/data/export/accounts` | `exportAccounts` | Implemented | `general.exportData` (`Fireflyiii.node.ts:341`) |
| `data` | `GET` | `/data/export/bills` | `exportBills` | Implemented | `general.exportData` (`Fireflyiii.node.ts:341`) |
| `data` | `GET` | `/data/export/budgets` | `exportBudgets` | Implemented | `general.exportData` (`Fireflyiii.node.ts:341`) |
| `data` | `GET` | `/data/export/categories` | `exportCategories` | Implemented | `general.exportData` (`Fireflyiii.node.ts:341`) |
| `data` | `GET` | `/data/export/piggy-banks` | `exportPiggies` | Implemented | `general.exportData` (`Fireflyiii.node.ts:341`) |
| `data` | `GET` | `/data/export/recurring` | `exportRecurring` | Implemented | `general.exportData` (`Fireflyiii.node.ts:341`) |
| `data` | `GET` | `/data/export/rules` | `exportRules` | Implemented | `general.exportData` (`Fireflyiii.node.ts:341`) |
| `data` | `GET` | `/data/export/tags` | `exportTags` | Implemented | `general.exportData` (`Fireflyiii.node.ts:341`) |
| `data` | `GET` | `/data/export/transactions` | `exportTransactions` | Implemented | `general.exportData` (`Fireflyiii.node.ts:341`) |
| `data` | `DELETE` | `/data/purge` | `purgeData` | Missing | — |
| `insight` | `GET` | `/insight/expense/asset` | `insightExpenseAsset` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/expense/bill` | `insightExpenseBill` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/expense/budget` | `insightExpenseBudget` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/expense/category` | `insightExpenseCategory` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/expense/expense` | `insightExpenseExpense` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/expense/no-bill` | `insightExpenseNoBill` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/expense/no-budget` | `insightExpenseNoBudget` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/expense/no-category` | `insightExpenseNoCategory` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/expense/no-tag` | `insightExpenseNoTag` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/expense/tag` | `insightExpenseTag` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/expense/total` | `insightExpenseTotal` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/income/asset` | `insightIncomeAsset` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/income/category` | `insightIncomeCategory` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/income/no-category` | `insightIncomeNoCategory` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/income/no-tag` | `insightIncomeNoTag` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/income/revenue` | `insightIncomeRevenue` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/income/tag` | `insightIncomeTag` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/income/total` | `insightIncomeTotal` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/transfer/asset` | `insightTransfers` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/transfer/category` | `insightTransferCategory` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/transfer/no-category` | `insightTransferNoCategory` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/transfer/no-tag` | `insightTransferNoTag` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/transfer/tag` | `insightTransferTag` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `insight` | `GET` | `/insight/transfer/total` | `insightTransferTotal` | Implemented | `general.getInsights` (`Fireflyiii.node.ts:323`) |
| `links` | `GET` | `/link-types` | `listLinkType` | Missing | — |
| `links` | `POST` | `/link-types` | `storeLinkType` | Missing | — |
| `links` | `DELETE` | `/link-types/{id}` | `deleteLinkType` | Missing | — |
| `links` | `GET` | `/link-types/{id}` | `getLinkType` | Missing | — |
| `links` | `PUT` | `/link-types/{id}` | `updateLinkType` | Missing | — |
| `links` | `GET` | `/link-types/{id}/transactions` | `listTransactionByLinkType` | Missing | — |
| `links` | `GET` | `/transaction-links` | `listTransactionLink` | Missing | — |
| `links` | `POST` | `/transaction-links` | `storeTransactionLink` | Missing | — |
| `links` | `DELETE` | `/transaction-links/{id}` | `deleteTransactionLink` | Missing | — |
| `links` | `GET` | `/transaction-links/{id}` | `getTransactionLink` | Missing | — |
| `links` | `PUT` | `/transaction-links/{id}` | `updateTransactionLink` | Missing | — |
| `object_groups` | `GET` | `/object-groups` | `listObjectGroups` | Implemented | `objectGroups.listObjectGroups` (`Fireflyiii.node.ts:1568`) |
| `object_groups` | `DELETE` | `/object-groups/{id}` | `deleteObjectGroup` | Implemented | `objectGroups.deleteObjectGroup` (`Fireflyiii.node.ts:1604`) |
| `object_groups` | `GET` | `/object-groups/{id}` | `getObjectGroup` | Implemented | `objectGroups.getObjectGroup` (`Fireflyiii.node.ts:1580`) |
| `object_groups` | `PUT` | `/object-groups/{id}` | `updateObjectGroup` | Implemented | `objectGroups.updateObjectGroup` (`Fireflyiii.node.ts:1591`) |
| `object_groups` | `GET` | `/object-groups/{id}/bills` | `listBillByObjectGroup` | Implemented | `objectGroups.getBills` (`Fireflyiii.node.ts:1618`) |
| `object_groups` | `GET` | `/object-groups/{id}/piggy-banks` | `listPiggyBankByObjectGroup` | Implemented | `objectGroups.getPiggyBanks` (`Fireflyiii.node.ts:1635`) |
| `piggy_banks` | `GET` | `/piggy-banks` | `listPiggyBank` | Implemented | `piggyBanks.listPiggyBanks` (`Fireflyiii.node.ts:1343`) |
| `piggy_banks` | `POST` | `/piggy-banks` | `storePiggyBank` | Implemented | `piggyBanks.createPiggyBank` (`Fireflyiii.node.ts:1420`) |
| `piggy_banks` | `DELETE` | `/piggy-banks/{id}` | `deletePiggyBank` | Implemented | `piggyBanks.deletePiggyBank` (`Fireflyiii.node.ts:1515`) |
| `piggy_banks` | `GET` | `/piggy-banks/{id}` | `getPiggyBank` | Implemented | `piggyBanks.getPiggyBank` (`Fireflyiii.node.ts:1355`) |
| `piggy_banks` | `PUT` | `/piggy-banks/{id}` | `updatePiggyBank` | Implemented | `piggyBanks.updatePiggyBank` (`Fireflyiii.node.ts:1505`) |
| `piggy_banks` | `GET` | `/piggy-banks/{id}/attachments` | `listAttachmentByPiggyBank` | Implemented | `piggyBanks.getAttachments` (`Fireflyiii.node.ts:1546`) |
| `piggy_banks` | `GET` | `/piggy-banks/{id}/events` | `listEventByPiggyBank` | Implemented | `piggyBanks.getEvents` (`Fireflyiii.node.ts:1529`) |
| `preferences` | `GET` | `/preferences` | `listPreference` | Missing | — |
| `preferences` | `POST` | `/preferences` | `storePreference` | Missing | — |
| `preferences` | `GET` | `/preferences/{name}` | `getPreference` | Missing | — |
| `preferences` | `PUT` | `/preferences/{name}` | `updatePreference` | Missing | — |
| `recurrences` | `GET` | `/recurrences` | `listRecurrence` | Implemented | `recurrences.listRecurrences` (`Fireflyiii.node.ts:1690`) |
| `recurrences` | `POST` | `/recurrences` | `storeRecurrence` | Implemented | `recurrences.createRecurrence` (`Fireflyiii.node.ts:1790`) |
| `recurrences` | `DELETE` | `/recurrences/{id}` | `deleteRecurrence` | Implemented | `recurrences.deleteRecurrence` (`Fireflyiii.node.ts:1930`) |
| `recurrences` | `GET` | `/recurrences/{id}` | `getRecurrence` | Implemented | `recurrences.getRecurrence` (`Fireflyiii.node.ts:1700`) |
| `recurrences` | `PUT` | `/recurrences/{id}` | `updateRecurrence` | Implemented | `recurrences.updateRecurrence` (`Fireflyiii.node.ts:1920`) |
| `recurrences` | `GET` | `/recurrences/{id}/transactions` | `listTransactionByRecurrence` | Missing | — |
| `recurrences` | `POST` | `/recurrences/{id}/trigger` | `triggerRecurrenceRecurrence` | Implemented | `recurrences.triggerRecurrence` (`Fireflyiii.node.ts:1943`) |
| `rule_groups` | `GET` | `/rule-groups` | `listRuleGroup` | Implemented | `rulesAndGroups.listGroups` (`Fireflyiii.node.ts:1188`) |
| `rule_groups` | `POST` | `/rule-groups` | `storeRuleGroup` | Missing | — |
| `rule_groups` | `DELETE` | `/rule-groups/{id}` | `deleteRuleGroup` | Missing | — |
| `rule_groups` | `GET` | `/rule-groups/{id}` | `getRuleGroup` | Implemented | `rulesAndGroups.getGroup` (`Fireflyiii.node.ts:1200`) |
| `rule_groups` | `PUT` | `/rule-groups/{id}` | `updateRuleGroup` | Missing | — |
| `rule_groups` | `GET` | `/rule-groups/{id}/rules` | `listRuleByGroup` | Implemented | `rulesAndGroups.listGroupRules` (`Fireflyiii.node.ts:1214`) |
| `rule_groups` | `GET` | `/rule-groups/{id}/test` | `testRuleGroup` | Implemented | `rulesAndGroups.testGroup` (`Fireflyiii.node.ts:1237`) |
| `rule_groups` | `POST` | `/rule-groups/{id}/trigger` | `fireRuleGroup` | Implemented | `rulesAndGroups.triggerGroup` (`Fireflyiii.node.ts:1257`) |
| `rules` | `GET` | `/rules` | `listRule` | Implemented | `rulesAndGroups.listRules` (`Fireflyiii.node.ts:1276`) |
| `rules` | `POST` | `/rules` | `storeRule` | Missing | — |
| `rules` | `DELETE` | `/rules/{id}` | `deleteRule` | Missing | — |
| `rules` | `GET` | `/rules/{id}` | `getRule` | Implemented | `rulesAndGroups.getRule` (`Fireflyiii.node.ts:1288`) |
| `rules` | `PUT` | `/rules/{id}` | `updateRule` | Missing | — |
| `rules` | `GET` | `/rules/{id}/test` | `testRule` | Implemented | `rulesAndGroups.testRule` (`Fireflyiii.node.ts:1302`) |
| `rules` | `POST` | `/rules/{id}/trigger` | `fireRule` | Implemented | `rulesAndGroups.triggerRule` (`Fireflyiii.node.ts:1320`) |
| `search` | `GET` | `/search/accounts` | `searchAccounts` | Implemented | `general.searchAll` (`Fireflyiii.node.ts:292`) |
| `search` | `GET` | `/search/transactions` | `searchTransactions` | Implemented | `general.searchAll` (`Fireflyiii.node.ts:292`) |
| `summary` | `GET` | `/summary/basic` | `getBasicSummary` | Missing | — |
| `tags` | `GET` | `/tags` | `listTag` | Implemented | `tags.listTags` (`Fireflyiii.node.ts:979`) |
| `tags` | `POST` | `/tags` | `storeTag` | Implemented | `tags.createTag` (`Fireflyiii.node.ts:989`) |
| `tags` | `DELETE` | `/tags/{tag}` | `deleteTag` | Implemented | `tags.deleteTag` (`Fireflyiii.node.ts:1023`) |
| `tags` | `GET` | `/tags/{tag}` | `getTag` | Implemented | `tags.getTag` (`Fireflyiii.node.ts:1001`) |
| `tags` | `PUT` | `/tags/{tag}` | `updateTag` | Implemented | `tags.updateTag` (`Fireflyiii.node.ts:1011`) |
| `tags` | `GET` | `/tags/{tag}/attachments` | `listAttachmentByTag` | Missing | — |
| `tags` | `GET` | `/tags/{tag}/transactions` | `listTransactionByTag` | Implemented | `tags.getTransactionsByTag` (`Fireflyiii.node.ts:1037`) |
| `transactions` | `DELETE` | `/transaction-journals/{id}` | `deleteTransactionJournal` | Implemented | `transactions.deleteTransactionSplit` (`Fireflyiii.node.ts:1168`) |
| `transactions` | `GET` | `/transaction-journals/{id}` | `getTransactionByJournal` | Implemented | `transactions.getTransactionJournal` (`Fireflyiii.node.ts:1159`) |
| `transactions` | `GET` | `/transaction-journals/{id}/links` | `listLinksByJournal` | Implemented | `transactions.listTransactionLinks` (`Fireflyiii.node.ts:1147`) |
| `transactions` | `GET` | `/transactions` | `listTransaction` | Implemented | `transactions.listTransactions` (`Fireflyiii.node.ts:1069`) |
| `transactions` | `POST` | `/transactions` | `storeTransaction` | Implemented | `transactions.createTransaction` (`Fireflyiii.node.ts:1085`) |
| `transactions` | `DELETE` | `/transactions/{id}` | `deleteTransaction` | Implemented | `transactions.deleteTransaction` (`Fireflyiii.node.ts:1099`) |
| `transactions` | `GET` | `/transactions/{id}` | `getTransaction` | Implemented | `transactions.getTransaction` (`Fireflyiii.node.ts:1079`) |
| `transactions` | `PUT` | `/transactions/{id}` | `updateTransaction` | Implemented | `transactions.updateTransaction` (`Fireflyiii.node.ts:1089`) |
| `transactions` | `GET` | `/transactions/{id}/attachments` | `listAttachmentByTransaction` | Implemented | `transactions.getAttachments` (`Fireflyiii.node.ts:1113`) |
| `transactions` | `GET` | `/transactions/{id}/piggy-bank-events` | `listEventByTransaction` | Implemented | `transactions.getPiggyBankEvents` (`Fireflyiii.node.ts:1130`) |
| `user_groups` | `GET` | `/user-groups` | `listUserGroups` | Missing | — |
| `user_groups` | `GET` | `/user-groups/{id}` | `getUserGroup` | Missing | — |
| `user_groups` | `PUT` | `/user-groups/{id}` | `updateUserGroup` | Missing | — |
| `users` | `GET` | `/users` | `listUser` | Missing | — |
| `users` | `POST` | `/users` | `storeUser` | Missing | — |
| `users` | `DELETE` | `/users/{id}` | `deleteUser` | Missing | — |
| `users` | `GET` | `/users/{id}` | `getUser` | Missing | — |
| `users` | `PUT` | `/users/{id}` | `updateUser` | Missing | — |
| `webhooks` | `GET` | `/webhooks` | `listWebhook` | Missing | — |
| `webhooks` | `POST` | `/webhooks` | `storeWebhook` | Missing | — |
| `webhooks` | `DELETE` | `/webhooks/{id}` | `deleteWebhook` | Missing | — |
| `webhooks` | `GET` | `/webhooks/{id}` | `getWebhook` | Missing | — |
| `webhooks` | `PUT` | `/webhooks/{id}` | `updateWebhook` | Missing | — |
| `webhooks` | `GET` | `/webhooks/{id}/messages` | `getWebhookMessages` | Missing | — |
| `webhooks` | `DELETE` | `/webhooks/{id}/messages/{messageId}` | `deleteWebhookMessage` | Missing | — |
| `webhooks` | `GET` | `/webhooks/{id}/messages/{messageId}` | `getSingleWebhookMessage` | Missing | — |
| `webhooks` | `GET` | `/webhooks/{id}/messages/{messageId}/attempts` | `getWebhookMessageAttempts` | Missing | — |
| `webhooks` | `DELETE` | `/webhooks/{id}/messages/{messageId}/attempts/{attemptId}` | `deleteWebhookMessageAttempt` | Missing | — |
| `webhooks` | `GET` | `/webhooks/{id}/messages/{messageId}/attempts/{attemptId}` | `getSingleWebhookMessageAttempt` | Missing | — |
| `webhooks` | `POST` | `/webhooks/{id}/submit` | `submitWebhook` | Missing | — |
| `webhooks` | `POST` | `/webhooks/{id}/trigger-transaction/{transactionId}` | `triggerTransactionWebhook` | Missing | — |


### Discrepancies Found in `CLAUDE.md`

- **Finding `API-01`**: `CLAUDE.md` misstates operation counts and capabilities for 6 resources and mischaracterizes `ApiRequestV2.ts`.
  - **Evidence**: `CLAUDE.md:58, 78-92` vs `Fireflyiii.node.ts:276-1951` and `nodes/FireFlyIII/utils/ApiRequestV2.ts:48`.
  - **Impact**: Maintainers, contributors, and automated agents relying on `CLAUDE.md` assume rules/rule-groups already have CRUD (directly contradicting Issue #14), that tags include attachments, and that `ApiRequestV2.ts` targets Firefly III API v2.
  - **Effort**: S
  - **Confidence**: High — verified line-by-line by script extraction of `Fireflyiii.node.ts` and direct read of `CLAUDE.md` and `ApiRequestV2.ts`.

| `CLAUDE.md` Claim (Line) | Actual Code Reality | Discrepancy |
|---|---|---|
| `ApiRequestV2.ts` — "API v2 request handler (partial implementation)" (`CLAUDE.md:58`) | Calls `${baseUrl}/api/v1${resource}` (`ApiRequestV2.ts:48`); `.claude/docs/API_REQUEST_COMPARISON.md:11` explicitly states it is NOT API v2. | Misleading — targets v1, not v2. |
| **Accounts**: "6 operations" (`CLAUDE.md:80`) | **8** operations (`Fireflyiii.node.ts:426-522`). | Undercounted by 2. |
| **Transactions**: "6 operations" (`CLAUDE.md:84`) | **10** operations (`Fireflyiii.node.ts:1052-1174`, includes `getTransactionJournal`, `listTransactionLinks`, `deleteTransactionSplit`). | Undercounted by 4. |
| **Tags**: "Full CRUD + transactions, attachments (7 operations)" (`CLAUDE.md:86`) | **6** operations (`Fireflyiii.node.ts:972-1046`); `GET /tags/{tag}/attachments` is **NOT** implemented. | Overcounted by 1; missing attachments op. |
| **Rules & Rule Groups**: "Full CRUD + testing, triggering (14 operations)" (`CLAUDE.md:87`) | **9** operations (`Fireflyiii.node.ts:1181-1330`); **NO create, update, or delete** for either rules or rule groups. | Overcounted by 5; CRUD completely absent. |
| **Not Yet Implemented** omits `users`, `user_groups`, `data/bulk`, `data/destroy`, `data/purge`, `categories/{id}/attachments`, `recurrences/{id}/transactions` (`CLAUDE.md:94-105`) | 108 total missing ops across 18 tags, including `users` (5) and `user_groups` (3). | Incomplete list. |
| **Currency Exchange Rates** path listed as `/api/v1/cer/*` (`CLAUDE.md:100`) | Actual spec paths are `/api/v1/exchange-rates/*` (12 ops); only the new 6.7.x currency sub-route uses `/currencies/{code}/cer`. | Wrong path prefix. |
| **Git Workflow** says "currently v0.1.2" (`CLAUDE.md:296`) | `package.json:3` is `"version": "1.1.0"`. | Stale metadata. |

---

## 2. Parameter-Level Gaps & Mapping Bugs on Implemented Operations

Findings below are ordered from **runtime-breaking API mapping bugs** to **missing high-value fields/parameters** to **spec-vs-server quirks verified not to be node bugs**.

### 2.1 Runtime-Breaking API Mapping Bugs

- **Finding `API-02`**: `rulesAndGroups.triggerGroup` (`POST /rule-groups/{id}/trigger`) sends `start`, `end`, and `accounts` in the JSON request `body` instead of URL `query` parameters, causing Firefly III to silently ignore date filters.
  - **Evidence**: `nodes/FireFlyIII/Fireflyiii.node.ts:1257-1264` passes `body: { ...dateRangeFilters, ...parsedAcconuts }`. OpenAPI `v6.4.0` `fireRuleGroup` defines `start`, `end`, and `accounts[]` exclusively as `in: query` with no `requestBody`. Upstream `app/Api/V1/Requests/Models/RuleGroup/TriggerRequest.php:66` reads dates via `$this->query($field)` (query string ONLY), whereas `triggerRule` (`Fireflyiii.node.ts:1320-1327`) correctly uses `query`.
  - **Impact**: High — triggering a rule group for a specific date range silently ignores `start` and `end`, firing rules across unintended dates (while `accounts` works only because `TriggerRequest.php:57` uses `$this->get('accounts')`).
  - **Effort**: S
  - **Confidence**: High — verified against OpenAPI `v6.4.0`, `Fireflyiii.node.ts:1257-1264`, and upstream `RuleGroup/TriggerRequest.php:64-73`.

- **Finding `API-03`**: `transactions.createTransaction` and `transactions.updateTransaction` send `'opening_balance'` (underscore) for the Opening Balance transaction type, which Firefly III rejects with HTTP 422 because the server expects `'opening-balance'` (hyphen).
  - **Evidence**: `nodes/FireFlyIII/actions/transactions/createTransaction.fields.ts:14` sets `{ name: 'Opening Balance', value: 'opening_balance' }`. OpenAPI `v6.4.0` `TransactionTypeProperty` (used by `TransactionSplitStore` / `TransactionSplitUpdate`) specifies `'opening balance'` (space), while `TransactionTypeFilter` (for `GET` queries) uses `'opening_balance'` (underscore). Upstream `app/Api/V1/Requests/Models/Transaction/StoreRequest.php:100` and `UpdateRequest.php:153` both validate `'in:withdrawal,deposit,transfer,opening-balance,reconciliation'` (hyphen).
  - **Impact**: High — creating or updating an opening-balance transaction via the dropdown always fails validation (HTTP 422). (Note: this is a three-way mismatch between OpenAPI spec `'opening balance'`, node `'opening_balance'`, and Firefly III runtime `'opening-balance'`.)
  - **Effort**: S
  - **Confidence**: High — verified in `createTransaction.fields.ts:14`, OpenAPI `v6.4.0` `TransactionTypeProperty`, and upstream `Transaction/StoreRequest.php:100` & `UpdateRequest.php:153`.

- **Finding `API-04`**: `accounts.listAccounts` (`GET /accounts`) passes the `accountBalanceDate` collection object (`{ date: "YYYY-MM-DD" }`) directly as the `date` query parameter instead of extracting `.date`, causing Firefly III to reject/ignore the date filter.
  - **Evidence**: `nodes/FireFlyIII/actions/accounts/accounts.resource.ts:290-310` defines `accountBalanceDate` as `type: 'collection'` containing `{ name: 'date' }`. `nodes/FireFlyIII/Fireflyiii.node.ts:469,476` reads `const accountBalanceDate = this.getNodeParameter('accountBalanceDate', i) as string` and passes `query: { date: accountBalanceDate }`. Upstream `app/Api/V1/Controllers/Controller.php:203-208` throws `BadRequestException` on non-scalar `query.date`, logs an error, and silently sets `date = NULL`.
  - **Impact**: High — users attempting to query historical account balances on a specific date silently receive current balances instead.
  - **Effort**: S
  - **Confidence**: High — verified in `accounts.resource.ts:290-310`, `Fireflyiii.node.ts:469-476`, and upstream `Controller.php:198-215`.

- **Finding `API-05`**: `general.getInsights` allows selecting 12 `(insightScope, groupBy)` combinations that do not exist in the Firefly III API, producing HTTP 404 errors.
  - **Evidence**: `nodes/FireFlyIII/actions/general/general.resource.ts:196-255` exposes all 3 scopes (`expense`, `income`, `transfer`) × 12 `groupBy` values = 36 paths. Machine join against OpenAPI `v6.4.0` confirms only 24 paths exist; the 12 invalid paths are: `/insight/expense/revenue`, `/insight/income/{expense,budget,no-budget,bill,no-bill}`, and `/insight/transfer/{expense,revenue,budget,no-budget,bill,no-bill}`.
  - **Impact**: Medium — users must guess which combinations work (acknowledged by a UI notice at `general.resource.ts:218`) and hit 404s on invalid pairs. Also `dateRangeFilters` (`general.resource.ts:260-290`) is a `collection`, so `start`/`end` are not enforced as required despite being mandatory on all 24 `insight` endpoints.
  - **Effort**: S
  - **Confidence**: High — verified by machine join of `general.resource.ts` options against OpenAPI `v6.4.0` (and confirmed in `routes/api.php@v6.7.15`).

- **Finding `API-06`**: `accounts.createAccount` (`POST /accounts`) omits `liability_direction` (mandatory when creating liability accounts), `liability_amount`, `liability_start_date`, and half of the `interest_period` enum values, making liability account creation fail validation.
  - **Evidence**: `nodes/FireFlyIII/actions/accounts/updateAccount.fields.ts:139-170` defines `liability_type`, `interest`, and `interest_period` (only `monthly`, `quarterly`, `yearly`), omitting `liability_direction` (`enum: ['credit', 'debit']` in `AccountStore`). Upstream `app/Api/V1/Requests/Models/Account/StoreRequest.php:120-125` requires `liability_direction` via `'required_if:type,liability|required_if:type,liabilities|in:credit,debit'`, also supports `liability_amount` and `liability_start_date`, and validates `interest_period` against `config('firefly.interest_periods')` (`['daily', 'weekly', 'monthly', 'quarterly', 'half-year', 'yearly']` in `config/firefly.php:346`).
  - **Impact**: High — users cannot create any liability account (`loan`, `debt`, `mortgage`) via the node without hitting HTTP 422 on missing `liability_direction`.
  - **Effort**: S
  - **Confidence**: High — verified against `updateAccount.fields.ts:139-170`, OpenAPI `v6.4.0` `AccountStore` / `InterestPeriodProperty`, and upstream `Account/StoreRequest.php:120-125` & `config/firefly.php:346`.

- **Finding `API-07`**: `recurrences.updateRecurrence` (`PUT /recurrences/{id}`) omits `source_id` from its UI fields even though `execute()` reads `transactionDetails.source_id`, because `source_id` was mistakenly duplicated into `createRecurrence`'s optional collection instead.
  - **Evidence**: `nodes/FireFlyIII/actions/recurrences/recurrences.resource.ts:538-543` places a duplicate optional `source_id` inside `createRecurrence`'s `transactionDetails` (while `source_id` is already a top-level required field at line 456), whereas `updateRecurrence`'s `transactionDetails` (`recurrences.resource.ts:598-688`) has `destination_id` (line 649) but **no `source_id`**, despite `Fireflyiii.node.ts:1852-1854` checking `if (transactionDetails.source_id)`.
  - **Impact**: Medium — users cannot update the source account of a recurring transaction.
  - **Effort**: S
  - **Confidence**: High — verified by reading `recurrences.resource.ts:455-688` and `Fireflyiii.node.ts:1852-1854`.

- **Finding `API-08`**: `accounts.getAttachments` and `accounts.getPiggyBanks` expose `paginationOptions` in the UI, but `execute()` ignores them and sends no query parameters.
  - **Evidence**: `nodes/FireFlyIII/actions/accounts/accounts.resource.ts:229-230` shows `paginationOptions` for `getAttachments` and `getPiggyBanks`, and OpenAPI `v6.4.0` (`listAttachmentByAccount`, `listPiggyBankByAccount`) accepts `limit` and `page`. However, `Fireflyiii.node.ts:446-461` neither reads `paginationOptions` nor passes `query`.
  - **Impact**: Medium — users configuring `page` or `limit` on account attachments or piggy banks get page 1 silently every time.
  - **Effort**: S
  - **Confidence**: High — verified in `accounts.resource.ts:229-230`, `Fireflyiii.node.ts:446-461`, and OpenAPI `v6.4.0`.

- **Finding `API-09`**: `ApiRequest.ts` and `ApiRequestV2.ts` always read `xTraceId` from input item index `0` instead of the current loop item `i`, and do not validate UUID format required by Firefly III's `AcceptHeaders` middleware.
  - **Evidence**: `nodes/FireFlyIII/utils/ApiRequest.ts:34` and `nodes/FireFlyIII/utils/ApiRequestV2.ts:29` hardcode `this.getNodeParameter('xTraceId', 0, '')`. Upstream `app/Http/Middleware/AcceptHeaders.php:79-82` throws HTTP 400 (`Bad X-Trace-Id header.`) if a non-empty `X-Trace-Id` fails `/^[a-f\d]{8}(-[a-f\d]{4}){4}[a-f\d]{8}$/i`.
  - **Impact**: Low–Medium — per-item expression trace IDs in multi-item workflows reuse item 0's value, and non-UUID trace IDs fail the entire request with HTTP 400.
  - **Effort**: S
  - **Confidence**: High — verified in `ApiRequest.ts:34`, `ApiRequestV2.ts:29`, and upstream `AcceptHeaders.php:79-82`.

---

### 2.2 Parameter & Request-Body Field Gaps Across Implemented Resources

- **Finding `API-10`**: `transactions.createTransaction` (`POST /transactions`) and `transactions.updateTransaction` (`PUT /transactions/{id}`) omit 15–17 spec-supported split fields and send 3 unaccepted fields on update.
  - **Evidence**: `nodes/FireFlyIII/actions/transactions/createTransaction.fields.ts:4-211` and `transactions.resource.ts:130-260` vs OpenAPI `v6.4.0` `TransactionStore`, `TransactionUpdate`, `TransactionSplitStore`, `TransactionSplitUpdate`, and `Fireflyiii.node.ts:48-86`:
    - **Missing on create (`TransactionSplitStore`)**: `budget_name` (convenience lookup by name, unlike `category_name` which IS present), 6 accounting/bank dates (`book_date`, `interest_date`, `process_date`, `due_date`, `payment_date`, `invoice_date`), and 8 SEPA fields (`sepa_cc`, `sepa_ct_op`, `sepa_ct_id`, `sepa_db`, `sepa_country`, `sepa_ep`, `sepa_ci`, `sepa_batch_id`).
    - **Missing on update (`TransactionSplitUpdate`)**: the same 6 dates + 8 SEPA fields, plus `source_iban` and `destination_iban`.
    - **Extra/misplaced on update**: `handleTransaction()` (`Fireflyiii.node.ts:73-76`) sends `error_if_duplicate_hash` (default `true` in `transactions.resource.ts:135`) on `PUT /transactions/{id}` even though `TransactionUpdate` does not define it, and `createTransactionFields` exposes `piggy_bank_id` (default `0`) and `piggy_bank_name` on update even though `TransactionSplitUpdate` does not define them.
    - **Truncated filter enum on `listTransactions`**: `transactions.resource.ts:281-287` exposes only 4 of 14 `TransactionTypeFilter` values (`withdrawal`, `deposit`, `transfer`, `opening_balance`; missing `withdrawals`, `expense`, `deposits`, `income`, `transfers`, `reconciliation`, `special`, `specials`, `default`), though `customType` acts as a manual escape hatch.
  - **Impact**: High — European bank imports (SEPA fields), accrual/invoice workflows (`book_date`, `due_date`, `payment_date`, `invoice_date`), and name-based budget assignment (`budget_name`) cannot be populated via the node.
  - **Effort**: M
  - **Confidence**: High — verified by script diff of `TransactionSplitStore`/`TransactionSplitUpdate` against `createTransaction.fields.ts` and `Fireflyiii.node.ts:48-86`.

- **Finding `API-11`**: `bills`, `budgets`, `accounts`, `categories`, `tags`, and `recurrences` have systematic missing query/body parameters and several undocumented parameters sent to the API.
  - **Evidence**: Machine comparison of OpenAPI `v6.4.0` against each `actions/*/*.ts` and `Fireflyiii.node.ts` (full breakdown table below).
  - **Impact**: Medium — users cannot filter single-resource date totals (`getAccount`, `getBill`, `getCategory`), filter related transactions by `type` (`bills`, `categories`, `tags`), set bill end/extension dates, update budget order or budget-limit notes, or set tag geolocation.
  - **Effort**: M
  - **Confidence**: High — verified programmatically against `gemini-spec-6.4.0.json` and by reading every `actions/*/*.ts` file.

| Resource / Operation (`Fireflyiii.node.ts`) | Spec Schema / Op (`v6.4.0`) | Missing Spec Fields / Query Params | Undocumented / Mismatched Fields Sent by Node |
|---|---|---|---|
| `accounts.listAccounts` (`L463-480`) | `GET /accounts` (`listAccount`) | Query: `start`, `end` (plus `active` added in `v6.7.x`); `accountType` dropdown (`accounts.resource.ts:137-155`) omits `liabilities`, `Cash account`, `Asset account`, `Expense account`, `Revenue account` | Sends `date: { date: "..." }` object instead of string (`API-04`) |
| `accounts.getAccount` (`L496-503`) | `GET /accounts/{id}` (`getAccount`) | Query: `date`, `start`, `end` | None |
| `accounts.updateAccount` (`L504-513`) | `PUT /accounts/{id}` (`AccountUpdate`) | `name` is marked required in `AccountUpdate` (optional in `updateAccount.fields.ts:22`); `interest_period` missing `weekly`, `half-year`, `daily` (`UpdateRequest.php:117` allows `daily,monthly,yearly`); `liability_direction` & `type` accepted by `UpdateRequest.php:58,75` | `accountFields` has `default: null` on `latitude`/`longitude`/`zoom_level` |
| `bills.getBill` (`L545-552`) | `GET /bills/{id}` (`getBill`) | Query: `start`, `end` (required to compute `paid_dates` / `pay_dates` in window) | None |
| `bills.createBill` & `updateBill` (`L553-591`) | `BillStore` / `BillUpdate` | Body: `end_date`, `extension_date`; `BillUpdate` requires `name` (optional in `bills.resource.ts:301`) | `updateBill` (`L579-584`) uses truthy `if (updateFields.amount_min)` so `0` is not stringified |
| `bills.getRules` (`L616-631`) | `GET /bills/{id}/rules` (`listRuleByBill`) | None | Sends `limit`/`page` (`bills.resource.ts:400`) not defined in spec |
| `bills.getTransactions` (`L632-650`) | `GET /bills/{id}/transactions` | Query: `type` (`TransactionTypeFilter`) | None |
| `budgets.updateBudget` (`L699-708`) | `PUT /budgets/{id}` (`BudgetUpdate`) | Body: `order` (plus `fire_webhooks` in `v6.7.x`); `name` is required in `BudgetUpdate` | None |
| `budgets.listBudgetLimits` (`L719-730`) | `GET /budgets/{id}/limits` | None | UI shows `paginationOptions` (`budgets.resource.ts:607`) which `execute()` ignores (spec has no `limit`/`page`) |
| `budgets.createBudgetLimit` & `updateBudgetLimit` (`L731-777`) | `BudgetLimitStore` / `BudgetLimitUpdate` | Body: `notes` (both), `currency_name` (update), `fire_webhooks` (both in `v6.7.x`) | `createBudgetLimit` sends `budget_id` in body (`L749`), which spec marks `readOnly` (harmless; path param governs) |
| `budgets.getLimitTransactions` (`L825-845`) | `GET /budgets/{id}/limits/{limitId}/transactions` | `transactionType` dropdown has only 4/14 `TransactionTypeFilter` values (`budgets.resource.ts:646-663`) | UI exposes and `execute()` sends `start`/`end` (`L841`), not defined in spec (date window is the limit itself) |
| `budgets.getTransactionsWithoutBudget` (`L865-884`) | `GET /budgets/transactions-without-budget` | None | UI exposes and `execute()` sends `type` (`L880`), not defined in spec |
| `categories.getCategory` (`L918-925`) | `GET /categories/{id}` | Query: `start`, `end` (for period `spent`/`earned`) | None |
| `categories.createCategory` & `updateCategory` (`L905-939`) | `CategoryStore` / `CategoryUpdate` | Body: `color` added in `v6.7.x` | None |
| `categories.getTransactionsByCategory` (`L948-966`) | `GET /categories/{id}/transactions` | Query: `type` (`TransactionTypeFilter`) | None |
| `tags.createTag` & `updateTag` (`L985-1019`) | `TagModelStore` / `TagModelUpdate` | Body: `latitude`, `longitude`, `zoom_level` | `updateTag` forces `name` required (`tags.resource.ts:72`) though `TagModelUpdate` makes `tag` optional |
| `tags.getTransactionsByTag` (`L1028-1046`) | `GET /tags/{tag}/transactions` | Query: `type` (`TransactionTypeFilter`) | None |
| `recurrences.createRecurrence` & `updateRecurrence` (`L1706-1926`) | `RecurrenceStore` / `RecurrenceUpdate` | `updateRecurrence` missing `source_id` in UI (`API-07`) | `updateRecurrence` sends `foreign_currency_code` (`L1870`), omitted from `RecurrenceTransactionUpdate` spec schema (present on store) |
| `general.searchAll` (`L277-302`) | `GET /search/accounts` | `type` dropdown (`general.resource.ts:111-125`) omits `Default/Cash/Asset/Expense/Revenue/Initial balance/Beneficiary/Import/Reconciliation account` | Passes `type` and `field` as empty strings when searching transactions (stripped by `filteredQuery`) |

---

### 2.3 Verified Spec-vs-Server Quirks (Node Matches Runtime — NOT Bugs)

To prevent false positives during adversarial review, the following apparent mismatches against `firefly-iii-6.4.0-v1.yaml` were checked directly against Firefly III's upstream PHP validation (`firefly-iii/firefly-iii@v6.7.15`) and confirmed to be **errors in Firefly III's OpenAPI spec, where the node's code matches actual server requirements**:

- **Finding `API-12`**: `piggyBanks` (`accounts[].account_id`, `transaction_currency_code`/`id`) and `budgets` (`auto_budget_period: 'half_year'`) diverge from OpenAPI `v6.4.0` schemas, but **correctly match Firefly III's actual PHP server validation**.
  - **Evidence**:
    1. OpenAPI `PiggyBankStore` / `PiggyBankAccountStore` defines `accounts[].id` and omits `transaction_currency_id` / `transaction_currency_code`. However, upstream `app/Api/V1/Requests/Models/PiggyBank/StoreRequest.php:77,83-84` and `UpdateRequest.php:88,92-93` strictly require `accounts.*.account_id` and `transaction_currency_id` / `transaction_currency_code` (`required_without`). The node (`Fireflyiii.node.ts:1375,1396,1400`) matches the real server.
    2. OpenAPI `AutoBudgetPeriod` defines `'half-year'` (hyphen). However, upstream `app/Api/V1/Requests/Models/Budget/StoreRequest.php:92` validates `'in:daily,weekly,monthly,quarterly,half_year,yearly'` (underscore). The node (`budgets.resource.ts:249,362`) sends `'half_year'`, matching the real server. (Minor gap: `StoreRequest.php:84` also accepts `auto_budget_type: 'adjusted'`, omitted from both spec and node.)
  - **Impact**: Informational — do **NOT** "fix" these to match the OpenAPI YAML or live Firefly III calls will break with HTTP 422.
  - **Effort**: S (document as comments in code)
  - **Confidence**: High — verified directly in `firefly-iii/firefly-iii@v6.7.15` PHP `FormRequest` files.

---

## 3. Upstream API Drift Since v6.4.0 (to v6.7.8 Spec & v6.7.15 Release)

### Versions Compared & Primary Sources
- **Node baseline**: Firefly III `v6.4.0` (`.claude/docs/firefly-iii-6.4.0-v1.yaml`, released 2025-09-13).
- **Latest published OpenAPI spec**: **`v6.7.8`** (`https://github.com/firefly-iii/api-docs/blob/v6.7.8/dist/firefly-iii-v6.7.8-v1.yaml`, default branch `v6.7.8`, 175 paths / 244 operations; live portal `https://api-docs.firefly-iii.org/`). Note: `dist/firefly-iii-develop-v1.yaml` in the `v6.7.8` branch lags `v6.7.8` (missing 3 ops added in 6.7.x).
- **Latest stable Firefly III release**: **`v6.7.15`** (released 2026-12-01, `https://github.com/firefly-iii/firefly-iii/releases/tag/v6.7.15`; prerelease `develop-20261208` on 2026-12-08).
- **Route diff `v6.7.8` → `v6.7.15`**: Unified diff of `routes/api.php` between tags `v6.7.8` and `v6.7.15` shows only **1** new route added after the `v6.7.8` OpenAPI spec: `GET /api/v1/notifications/test/{channel}` (`NotificationsController@testNotification`). No existing routes were removed or renamed between `v6.7.8` and `v6.7.15`.

### 3.1 Breaking Changes & Removals (6.4.0 → 6.7.15)

- **Finding `API-13`**: Zero endpoints implemented by this node were removed or broken between `v6.4.0` and `v6.7.15`, though Firefly III renamed "Bills" to "Subscriptions" in the UI (keeping `/bills` intact and adding `/subscriptions` aliases) and removed 3 already-deprecated autocomplete endpoints.
  - **Evidence**: Machine diff of `gemini-spec-6.4.0.json` vs `gemini-spec-6.7.8.json` plus `routes/api.php@v6.7.15`:
    - **Removed endpoints (3 — none implemented in node)**:
      1. `GET /autocomplete/currencies-with-code` (`getCurrenciesCodeAC`)
      2. `GET /autocomplete/piggy-banks-with-balance` (`getPiggiesBalanceAC`)
      3. `GET /autocomplete/transactions-with-id` (`getTransactionsIDAC`)
    - **Removed/renamed fields in schemas (not yet implemented in node)**:
      - `RuleTriggerKeyword` enum: `'notes_start'` → `'notes_starts'` (important when implementing Rule CRUD for Issue #14!).
      - `BasicSummaryEntry` response: removed `local_icon`.
      - `CronResult` response (`GET /cron/{cliToken}` — implemented in `about.runCronJobs`): removed `telemetry`, added `bill_notifications`, `exchange_rates`, `webhooks` (and `CronResultRow` added `user`).
      - `CurrencyExchangeRateStore`: `date` added and made **required** (important for Issue #16!).
    - **Bills → Subscriptions**: `v6.7.8` adds 8 `/subscriptions*` endpoints + `GET /data/export/subscriptions` (and `routes/api.php@v6.7.15` also aliases `GET /insight/expense/subscription` and `no-subscription`). The `v6.7.8` spec explicitly describes `/subscriptions` as *"an alias of `/bills`"*; `/bills` is NOT marked `deprecated: true` and remains fully functional.
    - **Notable upstream bug fixes affecting node callers (v6.5.0–v6.7.15 release notes)**:
      - `v6.5.0`: Fixed rule update trigger accepting only `store-journal` (#11778).
      - `v6.7.0`: Fixed `/accounts` not returning `credit_card_type`/`monthly_payment_date` (#12577), `monthly_payment_date` format on `POST/PUT /accounts` (#12578), removing `foreign_amount` on transaction update (#12607), `testRule` returning empty results when optional `accounts` omitted (#12639), and deposit recurrence account updates (#12692).
      - `v6.7.8`: Fixed `testRuleGroup` returning empty results when `accounts` omitted (#13016).
      - `v6.7.15`: Fixed webhooks not firing after an import batch (`POST /batch/finish`).
  - **Impact**: Low immediate breakage risk for existing workflows; Medium impact on new feature work (Rules CRUD must use `notes_starts`, CER must send `date`, and UI labels should mention "Bills / Subscriptions").
  - **Effort**: S (to update bundled OpenAPI spec to `v6.7.8` and sync new optional fields)
  - **Confidence**: High — verified by machine diff of `v6.4.0` vs `v6.7.8` specs, `routes/api.php` diff to `v6.7.15`, and GitHub release notes.

### 3.2 New Endpoints & Fields Added Since v6.4.0 Worth Supporting

| Change (`v6.4.0` → `v6.7.8`/`v6.7.15`) | Endpoint / Schema | Relevance to Node |
|---|---|---|
| **New endpoints (18 in 6.7.8 + 1 in 6.7.15)** | `GET /search/transactions/count` (`countTransactions`) | **High** — cheap count before paginating/looping in workflows. |
| | `GET /currencies/default` & `GET /currencies/{code}/cer` | **High** — directly supports Issue #16 (Currency & Exchange Rates). |
| | `GET /piggy-banks/{id}/accounts` (`listAccountByPiggyBank`) | **Medium** — completes piggy-banks multi-account support. |
| | `POST /batch/finish` (`finishBatch`) | **Medium** — fires deferred webhooks/rules after batch transaction imports. |
| | `GET /rules/validate-expression` (`validateActionExpression`) | **Medium** — useful when adding Rule CRUD (Issue #14). |
| | `GET /subscriptions*` (8 ops) + `GET /data/export/subscriptions` | **Low–Medium** — aliases for `/bills*`; useful for naming parity with Firefly III 6.7+ UI. |
| | `GET /autocomplete/transactions-with-meta` | **Low–Medium** — replaces removed `transactions-with-id`. |
| | `GET /chart/budget/overview-with-limits` | **Low–Medium** — richer budget chart endpoint. |
| | `GET /release-notes/{version}`, `GET /notifications/test/{channel}` (`v6.7.15`) | **Low** — admin/diagnostic utilities. |
| **New params/fields on implemented ops** | `GET /accounts?active=true/false` | **High** — filter active vs archived accounts cleanly. |
| | `BudgetStore`/`Update` & `BudgetLimitStore`/`Update`: `fire_webhooks` | **Medium** — prevents webhook storms during bulk budget automation. |
| | `CategoryStore`/`Update`: `color` | **Low–Medium** — set category color on create/update. |
| | `InterestPeriodProperty`: `+'daily'` | **Low–Medium** — needed for daily-interest liabilities. |
| | `RuleTriggerType`: `+'manual-activation'` | **Medium** — needed when implementing Rule CRUD (Issue #14). |
| | `DELETE /data/destroy?unused=` | **Low** — destructive admin endpoint. |

---

## 4. API v2 Status & `ApiRequestV2.ts` Risk Assessment

- **Finding `API-14`**: `nodes/FireFlyIII/utils/ApiRequestV2.ts` does **NOT** call Firefly III API v2 — it calls `/api/v1` — while upstream Firefly III completely **deprecated and removed all API v2 endpoints in v6.3.0 (2025-08-16)**.
  - **Evidence**:
    1. `nodes/FireFlyIII/utils/ApiRequestV2.ts:48` constructs `uri: uri || \`${baseUrl}/api/v1${resource}\``. Its only caller is `general.exportData` (`Fireflyiii.node.ts:341-354`), which calls `GET /api/v1/data/export/${exportType}` with custom option `{ encoding: null, resolveWithFullResponse: true }` to receive a raw binary Buffer for CSV download. `.claude/docs/API_REQUEST_COMPARISON.md:11-13` confirms "V2" meant "iteration 2 of the helper", not Firefly III API v2.
    2. Upstream `firefly-iii/firefly-iii` `v6.3.0` release notes (`https://github.com/firefly-iii/firefly-iii/releases/tag/v6.3.0`) explicitly state: *"Removed: All v2 endpoints"* and *"All remaining API v2 endpoints are deprecated and removed in favour of the API v1 endpoints."* In `firefly-iii/api-docs/dist/`, the last `*-v2.yaml` file is `firefly-iii-6.2.21-v2.yaml`; `6.3.0` through `6.7.8` ship only `*-v1.yaml`. In `firefly-iii/firefly-iii@v6.7.15`, `routes/api.php` has **0** `v2` routes.
  - **Impact**: **Zero risk** of upstream API v2 deprecation breaking `exportData` (because it calls `/api/v1/data/export/*`, which exists in `v6.7.15`). However, there is **Low–Medium technical-debt risk**: `ApiRequestV2.ts` uses n8n's legacy `IRequestOptions` (`uri`, `encoding: null`, `resolveWithFullResponse: true`) and omits the `Accept` header (relying on n8n's HTTP client default `*/*` to pass Firefly III's `AcceptHeaders` middleware at `AcceptHeaders.php:53`), and `CLAUDE.md:58` mislabels it as "API v2 request handler". Consolidating binary download support into `ApiRequest.ts` (`encoding: 'arraybuffer'` / `returnFullResponse: true`) removes `ApiRequestV2.ts` cleanly.
  - **Effort**: S
  - **Confidence**: High — verified in `ApiRequestV2.ts:48`, `Fireflyiii.node.ts:341-354`, `v6.3.0` release notes, `api-docs/dist/`, and `routes/api.php@v6.7.15`.

---

## 5. Ranked Opportunities & Open GitHub Issue Feasibility

### 5.1 Explicit Assessment of Open GitHub Issues

- **Finding `API-15` (Issue #11 — Personal Access Token auth & `remote_user_guard` + Issue #5 — Cloudflare Access service-token headers)**: Both requests are **100% API-feasible and high-priority blockers** because Firefly III natively supports Bearer Personal Access Tokens alongside OAuth2, and reverse-proxy headers are orthogonal HTTP headers.
  - **Evidence**:
    - **Issue #11**: OpenAPI `v6.4.0` & `v6.7.8` `components.securitySchemes` defines **two** first-class schemes: `firefly_iii_auth` (`oauth2` authorizationCode) and `local_bearer_auth` (`http`, `scheme: bearer`). Official docs (`https://docs.firefly-iii.org/how-to/firefly-iii/features/api/`) confirm Personal Access Tokens (generated under *Profile → OAuth → Personal Access Tokens*) authenticate every `/api/v1/*` endpoint via `Authorization: Bearer <PAT>`. When Firefly III runs behind Authentik/Authelia with `AUTHENTICATION_GUARD=remote_user_guard`, Laravel Passport's interactive OAuth2 authorize flow fails (expects `StatefulGuard`), leaving PATs as the **only** working API auth path. Adding a second credential type (`fireflyiiiApi` with `baseUrl` + `accessToken`) alongside `fireflyiiiOAuth2Api` (and an `authentication` selector on the node) immediately unblocks all `remote_user_guard` and non-OAuth self-hosters.
    - **Issue #5**: Cloudflare Access service tokens require sending `CF-Access-Client-Id` and `CF-Access-Client-Secret` HTTP headers on every request (before Firefly III's auth layer is even reached). Adding optional Cloudflare Access header fields (or generic custom headers) on both credential types—and injecting them in `ApiRequest.ts` (note: OAuth2 token exchange requests would also need them if `/oauth/token` sits behind Cloudflare Access, whereas PAT + custom headers works seamlessly with zero OAuth callback friction)—fully resolves #5. **[Inference]** For OAuth2 behind Cloudflare Access, browser redirects to `/oauth/authorize` cannot carry `CF-Access-Client-*` headers, so combining PAT (#11) + Cloudflare Access headers (#5) is the cleanest end-to-end solution.
  - **Impact**: Critical — currently prevents entire classes of self-hosted deployments (Authelia/Authentik `remote_user_guard`, Cloudflare Zero Trust Tunnels) from using the node at all.
  - **Effort**: S (PAT credential + optional CF-Access headers in credential/request helper)
  - **Confidence**: High — verified in OpenAPI `securitySchemes`, `docs.firefly-iii.org`, and GitHub Issues #5 & #11.

- **Finding `API-16` (Issue #14 — "POST rule")**: `CLAUDE.md:87` falsely claims Rules & Rule Groups have "Full CRUD (14 operations)"; in code, **all 6 write operations (create/update/delete for both rules and rule groups) are completely missing**, and all 6 are well-defined in the API.
  - **Evidence**: `Fireflyiii.node.ts:1179-1331` and `rulesAndGroups.resource.ts:16-73` implement only 9 read/test/trigger operations (`listGroups`, `getGroup`, `listGroupRules`, `testGroup`, `triggerGroup`, `listRules`, `getRule`, `testRule`, `triggerRule`). Missing endpoints in `v6.4.0` (and `v6.7.8`):
    - Rules: `POST /rules` (`RuleStore`: required `title`, `rule_group_id`, `trigger` [`store-journal`/`update-journal`/`manual-activation` in 6.7+], `triggers[]`, `actions[]`), `PUT /rules/{id}` (`RuleUpdate`), `DELETE /rules/{id}`, plus optional `GET /rules/validate-expression` (added in 6.7.x).
    - Rule Groups: `POST /rule-groups` (`RuleGroupStore`: required `title`), `PUT /rule-groups/{id}` (`RuleGroupUpdate`), `DELETE /rule-groups/{id}`.
    - **Gotcha**: `RuleTriggerKeyword` renamed `'notes_start'` → `'notes_starts'` between `6.4.0` and `6.7.8`; `triggers` and `actions` are nested arrays of `{ type, value, active, stop_processing, prohibited (triggers only) }` best modeled as `fixedCollection` (plus optional JSON mode for dynamic AI/automation workflows like Issue #14's use case).
  - **Impact**: High — directly blocks automated rule creation workflows (e.g., AI subscription detection → create subscription + rule + trigger).
  - **Effort**: M (nested `triggers`/`actions` enums are large — ~40+ trigger keywords and ~30+ action keywords)
  - **Confidence**: High — verified in `Fireflyiii.node.ts:1179-1331`, `RuleStore`/`RuleUpdate`/`RuleGroupStore`/`RuleGroupUpdate` schemas, and GitHub Issue #14.

- **Finding `API-17` (Issue #15 — "Dynamic transaction split logic")**: The Firefly III API (`POST /transactions`, `PUT /transactions/{id}`) already accepts an arbitrary-length `transactions: TransactionSplitStore[]` array, but the node forces users to define each split statically in an n8n `fixedCollection` UI, making variable-length receipt line items impossible.
  - **Evidence**: `Fireflyiii.node.ts:56-76` reads `transactionsData` (`fixedCollection` defined in `transactions.resource.ts:178-260`) and maps `transactionsData.transaction` into `body.transactions`. Because `fixedCollection` entries are fixed at workflow design time, an expression cannot dynamically yield N split objects from an upstream array (e.g., OCR receipt line items).
  - **API Requirements**: `POST /transactions` accepts `{ group_title, apply_rules, error_if_duplicate_hash, fire_webhooks, transactions: [ ...N splits... ] }` where every split has required `type`, `date`, `amount` (string), `description`, and all splits in one transaction must share the same `type` (`Transaction/StoreRequest.php:191-192`) and consistent source (for withdrawals) or destination (for deposits) (`StoreRequest.php:200`). For `PUT /transactions/{id}`, every kept split MUST include `transaction_journal_id` or Firefly III deletes omitted splits (`docs.firefly-iii.org/references/firefly-iii/api/specials/`).
  - **Recommended Design**: Add a `specifySplits: 'fields' | 'json'` (or "Define Splits Using: Form Fields / JSON Array") mode to `createTransaction` and `updateTransaction`, allowing an n8n expression like `={{ $json.lineItems }}` to supply `body.transactions` directly (with optional tag string→array normalization).
  - **Impact**: High — unlocks receipt OCR, e-commerce order splitting, and paycheck split automation.
  - **Effort**: S
  - **Confidence**: High — verified in `Fireflyiii.node.ts:48-86`, `transactions.resource.ts:178-260`, OpenAPI `TransactionStore`, and upstream `Transaction/StoreRequest.php:191-200`.

- **Finding `API-18` (Issue #16 — "Support for Currency exchange rates")**: Zero of 16 `currencies` endpoints and zero of 12 `currency_exchange_rates` endpoints (plus 2 new in `v6.7.8`) are implemented; all 30 endpoints are clean REST JSON endpoints suitable for two resources (or one combined `Currencies & Exchange Rates` resource).
  - **Evidence**: Exact paths from the newest spec (`firefly-iii-v6.7.8-v1.yaml`):
    - **`currency_exchange_rates` (12 ops — identical in `v6.4.0` and `v6.7.8`, EXCEPT `CurrencyExchangeRateStore` added required `date` in `v6.7.8`!)**:
      - `GET /exchange-rates` (`listCurrencyExchangeRates`)
      - `POST /exchange-rates` (`storeCurrencyExchangeRate` — body: `from`, `to`, `rate`, `date` [required in 6.7+])
      - `POST /exchange-rates/by-currencies/{from}/{to}` (`storeCurrencyExchangeRatesByPair`)
      - `POST /exchange-rates/by-date/{date}` (`storeCurrencyExchangeRatesByDate`)
      - `GET /exchange-rates/{id}` (`listSpecificCurrencyExchangeRate`)
      - `PUT /exchange-rates/{id}` (`updateCurrencyExchangeRate`)
      - `DELETE /exchange-rates/{id}` (`deleteSpecificCurrencyExchangeRate`)
      - `GET /exchange-rates/{from}/{to}` (`listSpecificCurrencyExchangeRates`)
      - `DELETE /exchange-rates/{from}/{to}` (`deleteSpecificCurrencyExchangeRates`)
      - `GET /exchange-rates/{from}/{to}/{date}` (`listSpecificCurrencyExchangeRateOnDate`)
      - `PUT /exchange-rates/{from}/{to}/{date}` (`updateCurrencyExchangeRateByDate`)
      - `DELETE /exchange-rates/{from}/{to}/{date}` (`deleteSpecificCurrencyExchangeRateOnDate`)
    - **`currencies` (16 ops in `v6.4.0` + 2 new in `v6.7.8` = 18 ops)**:
      - Core CRUD & state: `GET /currencies`, `POST /currencies`, `GET /currencies/primary`, `GET /currencies/default` (*new 6.7*), `GET /currencies/{code}`, `PUT /currencies/{code}`, `DELETE /currencies/{code}`, `POST /currencies/{code}/enable`, `POST /currencies/{code}/disable`, `POST /currencies/{code}/primary`
      - Related resources: `GET /currencies/{code}/cer` (*new 6.7* — exchange rates for currency), `GET /currencies/{code}/accounts`, `GET /currencies/{code}/available-budgets`, `GET /currencies/{code}/bills`, `GET /currencies/{code}/budget-limits`, `GET /currencies/{code}/recurrences`, `GET /currencies/{code}/rules`, `GET /currencies/{code}/transactions`.
  - **Impact**: High — enables automated daily FX sync from ECB/OpenExchangeRates/Wise/crypto feeds into self-hosted Firefly III (especially valuable when external rate APIs fail or lack specific currencies).
  - **Effort**: M (12 CER ops + core Currencies CRUD/enable/disable/primary)
  - **Confidence**: High — verified directly in `gemini-spec-6.7.8.json` and `routes/api.php@v6.7.15`.

---

### 5.2 Ranked Roadmap of All Opportunities (by User Value)

| Rank | ID | Opportunity | Endpoints Involved | Effort | Confidence | Rationale & Key API Notes |
|---:|---|---|---|---|---|---|
| 1 | `API-15` | **PAT Auth (#11) + Cloudflare Access Headers (#5)** | All `/api/v1/*` (`local_bearer_auth` + `CF-Access-Client-Id`/`Secret`) | **S** | High | Unblocks `remote_user_guard` (Authelia/Authentik) and Cloudflare Tunnel users immediately. |
| 2 | `API-19` | **Firefly III Trigger Node (Webhooks)** + Webhook Management | `GET/POST /webhooks`, `GET/PUT/DELETE /webhooks/{id}`, `POST /webhooks/{id}/submit`, `POST /webhooks/{id}/trigger-transaction/{transactionId}`, `GET/DELETE /webhooks/{id}/messages*` (13 ops) | **L** | High | **Highest transformative value for n8n.** Firefly III natively supports programmatic webhook lifecycle (`checkExists`/`create`/`delete` in an `INodeType` trigger node!). Triggers (`WebhookTrigger`): `ANY`, `STORE_TRANSACTION`, `UPDATE_TRANSACTION`, `DESTROY_TRANSACTION`, `STORE_BUDGET`, `UPDATE_BUDGET`, `DESTROY_BUDGET`, `STORE_UPDATE_BUDGET_LIMIT`. Responses (`WebhookResponse`): `TRANSACTIONS`, `ACCOUNTS`, `BUDGET`, `RELEVANT`, `NONE`. Deliveries: `JSON`. **Critical implementation facts verified from PHP source**: (a) `POST /webhooks` MUST send plural arrays `triggers`, `responses` (max 1), `deliveries` (max 1) — singular `trigger`/`response`/`delivery` are **`prohibited`** despite OpenAPI `WebhookStore.required` listing them singular (`Webhook/CreateRequest.php:80-88`); (b) Firefly III generates a 24-char `secret` returned on `POST /webhooks` and signs deliveries in the `Signature` header as `t=<unix_ts>,v1=<hex>` using **HMAC-SHA3-256** (`hash_hmac('sha3-256', "$timestamp.$rawJsonBody", $secret)` — `Sha3SignatureGenerator.php:73-80`), **NOT SHA-256**! Node.js 18+ supports `crypto.createHmac('sha3-256', secret)` natively. |
| 3 | `API-17` | **Dynamic Transaction Split Input (#15)** + Missing Split Fields (`API-10`) | `POST /transactions`, `PUT /transactions/{id}` | **S–M** | High | Solves Issue #15 (JSON array mode for variable splits) and adds `budget_name`, SEPA fields, and 6 secondary date fields. |
| 4 | `API-16` | **Rule & Rule Group CRUD (#14)** | `POST/PUT/DELETE /rules`, `POST/PUT/DELETE /rule-groups`, `GET /rules/validate-expression` (7 ops) | **M** | High | Solves Issue #14 and fulfills `CLAUDE.md`'s existing claim of full Rules CRUD; also fix `triggerGroup` query bug (`API-02`). |
| 5 | `API-20` | **Autocomplete-Powered Resource Locators / Dynamic Dropdowns** | `GET /autocomplete/{accounts,bills,subscriptions,budgets,categories,currencies,object-groups,piggy-banks,recurring,rule-groups,rules,tags,transaction-types,transactions,transactions-with-meta}` (15 active ops in `v6.7.8`) | **M** | High | Huge UX upgrade across *every* existing resource: instead of users manually hunting numeric IDs for `accountId`, `budgetId`, `categoryId`, `billId`, `ruleGroupId`, `piggyBankId`, n8n `resourceLocator` (`searchListMethod`) can query `/autocomplete/*?query=...&limit=...` live! Avoid the 3 removed ops (`currencies-with-code`, `piggy-banks-with-balance`, `transactions-with-id`). |
| 6 | `API-18` | **Currency Exchange Rates & Currencies (#16)** | `/exchange-rates/*` (12 ops), `/currencies/*` (18 ops in `v6.7.8`) | **M** | High | Solves Issue #16; remember `date` is required on `POST /exchange-rates` in `v6.7.8`. |
| 7 | `API-21` | **Attachments Binary Upload / Download & CRUD** | `GET/POST /attachments`, `GET/PUT/DELETE /attachments/{id}`, `POST /attachments/{id}/upload` (`application/octet-stream`), `GET /attachments/{id}/download` (binary) + `GET /categories/{id}/attachments`, `GET /tags/{tag}/attachments` (9 ops) | **M** | High | Essential for receipt OCR/archiving workflows (attaching PDFs/images to transactions/bills). Note Firefly III's 2-step upload flow: `POST /attachments` (metadata: `filename`, `attachable_type`, `attachable_id`) → `POST /attachments/{id}/upload` (raw binary body, `Content-Type: application/octet-stream`; route is exempt from strict JSON `Content-Type` in `AcceptHeaders.php:59`). |
| 8 | `API-22` | **Summary & Dashboard Charts** | `GET /summary/basic` (1 op), `GET /chart/{account/overview,balance/balance,budget/overview,budget/overview-with-limits,category/overview}` (5 ops in `v6.7.8`) | **S** | High | Enables monthly financial digests, Telegram/Slack/email net-worth reports, and budget health alerts without manually summing paginated transactions. Note `GET /summary/basic` requires `start` & `end` (optional `currency_code`). |
| 9 | `API-23` | **Transaction Links & Link Types** | `GET/POST /transaction-links`, `GET/PUT/DELETE /transaction-links/{id}`, `GET/POST /link-types`, `GET/PUT/DELETE /link-types/{id}`, `GET /link-types/{id}/transactions` (11 ops) | **M** | High | Useful for linking refunds/reimbursements to original expenses (note: `transactions.listTransactionLinks` already reads `/transaction-journals/{id}/links`, but users currently have no way to create or delete links!). |
| 10 | `API-24` | **Missing Single Ops on Existing Resources + Pagination `returnAll`** | `GET /recurrences/{id}/transactions`, `GET /piggy-banks/{id}/accounts`, `GET /search/transactions/count`, `POST /batch/finish`, `GET /categories/{id}/attachments`, `GET /tags/{tag}/attachments` + auto-pagination loop | **S–M** | High | Closes the 1-op gaps in already-implemented resources and adds `returnAll` using `meta.pagination.total_pages`. |
| 11 | `API-25` | **Bulk Transaction Update** (`POST /data/bulk/transactions`) | `POST /data/bulk/transactions?query=<json>` (1 op) | **S** | High | **Lower value than its name implies**: verified in upstream `app/Api/V1/Controllers/Data/Bulk/TransactionController.php:88-90` (`v6.7.15`) that `where` and `update` **ONLY support `account_id`** (reassigning transactions from account A to account B) and return HTTP 204 empty body. Useful only for account migrations, not general bulk tagging/categorization. |
| 12 | `API-26` | **Preferences, Configuration, User Groups & Users** | `/preferences/*` (4 ops), `/configuration/*` (3 ops), `/user-groups/*` (3 ops), `/users/*` (5 ops) | **M** | Medium | Primarily admin/instance-management endpoints (`users` & `configuration` require admin role; `preferences` exposes `listPageSize`, `currencyPreference`, etc.). **[Inference]** Low day-to-day workflow demand compared to transactions, rules, webhooks, and FX rates. |

---

## 6. API Behaviours the Node Should Respect

- **Finding `API-27` (Pagination)**: Firefly III returns `{ data: [...], meta: { pagination: { total, count, per_page, current_page, total_pages } }, links: { self, first, next, last } }`; default `limit` is the user's `listPageSize` preference (default **50**), and server hard cap is **65,536** (`2^16`), yet the node offers no `returnAll` auto-pagination.
  - **Evidence**: OpenAPI `v6.4.0` `Meta` schema (`total`, `count`, `per_page`, `current_page`, `total_pages`) and upstream `app/Api/V1/Controllers/Controller.php:194,236,245` (`page = clamp($page, 1, 2 ** 16)`, `limit = clamp($value, 1, 2 ** 16)`, fallback `Preferences::getForUser($user, 'listPageSize', 50)`). Currently every list operation in `Fireflyiii.node.ts` makes a single HTTP call and returns the raw full response envelope `{ statusCode, headers, body }` (`ApiRequest.ts:58`), forcing users to hand-build pagination loops in n8n.
  - **Impact**: High — standard n8n nodes offer `Return All` + `Limit` and iterate `page = 1..meta.pagination.total_pages` (and unwrap `body.data` into individual n8n items).
  - **Effort**: M
  - **Confidence**: High — verified in OpenAPI `Meta` schema, `ApiRequest.ts:58`, and upstream `Controller.php:190-248`.

- **Finding `API-28` (Error Body Shape & Status Codes)**: Firefly III returns structured Laravel JSON error envelopes (especially HTTP `422` field-level validation arrays and HTTP `415` header errors), plus `204 No Content` on deletes/triggers.
  - **Evidence**: OpenAPI `v6.4.0` response status distribution across 229 ops: `200` (195), `204` (35), `400` (229), `401` (227), `404` (229), `409` (1), `422` (92), `500` (227), plus `415` in `AcceptHeaders.php:63,73`.
    - **422 `ValidationErrorResponse`**: `{ "message": "The given data was invalid.", "errors": { "<field>": ["<reason>", ...] } }` — n8n error surfacing should extract and join `errors` values so users see *which* field failed (e.g., `transactions.0.type`) instead of generic `"The given data was invalid."`.
    - **400 / 401 / 404 / 500**: `{ "message": "...", "exception": "BadRequestHttpException | AuthenticationException | NotFoundHttpException | InternalException" }`.
    - **204 No Content**: Returned by `DELETE` endpoints, `POST /rules/{id}/trigger`, `POST /rule-groups/{id}/trigger`, `POST /data/bulk/transactions`, `POST /attachments/{id}/upload`, etc. (Note inconsistency in `Fireflyiii.node.ts`: `deletePiggyBank`/`deleteObjectGroup`/`deleteRecurrence` return `{ success: true }`, whereas `deleteAccount`/`deleteBill`/`deleteBudget`/`deleteCategory`/`deleteTag`/`deleteTransaction` return the raw empty-body HTTP response object.)
  - **Impact**: Medium — dramatically improves workflow debuggability when 422 validation errors occur.
  - **Effort**: S
  - **Confidence**: High — verified in OpenAPI `v6.4.0` schemas and upstream `AcceptHeaders.php`.

- **Finding `API-29` (Date, Amount & Boolean Formats)**: Firefly III requires decimal amounts as **strings**, `YYYY-MM-DD` for date query params/recurrences (and ISO-8601 or `YYYY-MM-DD` for transaction dates), and `Accept`/`Content-Type` headers enforced by middleware.
  - **Evidence**:
    - **Amounts as strings**: Every monetary field in `v6.4.0`/`v6.7.8` (`amount`, `foreign_amount`, `amount_min`, `amount_max`, `target_amount`, `opening_balance`, `virtual_balance`, `auto_budget_amount`) has `type: string, format: amount` (to preserve arbitrary precision without IEEE-754 rounding). Note `bills.resource.ts:115,129,289,296` uses `type: 'number'` and stringifies in `Fireflyiii.node.ts:566-567,580,583` (risking precision loss and skipping `0` on update).
    - **Dates**: Query params (`start`, `end`, `date`) and `RecurrenceStore` (`first_date`, `repeat_until`) expect `YYYY-MM-DD`; `TransactionSplitStore.date` uses `IsDateOrTime()` accepting both `YYYY-MM-DD` and full ISO-8601 (`2025-01-15T12:00:00+00:00`). `createTransaction.fields.ts:22` uses n8n's `dateTime` picker (emits ISO-8601) without timezone normalization; `recurrences` (`Fireflyiii.node.ts:1771,1776,1941`) strips `.split('T')[0]`.
    - **Booleans in query params**: `about.runCronJobs` (`Fireflyiii.node.ts:409-411`) passes JS boolean `force: true` in `query` (serialized by `qs` as `force=true`), while `CLAUDE.md:181` notes Firefly III expects `'true'`/`'false'` strings.
    - **Headers**: `AcceptHeaders.php:48-76` enforces `Accept` in `['application/x-www-form-urlencoded', 'application/json', 'application/vnd.api+json', 'application/octet-stream', '*/*']` and rejects `POST`/`PUT` without an allowed `Content-Type` with HTTP `415` (except `api.v1.data.bulk.transactions` and `api.v1.attachments.upload`).
  - **Impact**: Medium — prevents subtle precision, date-parse, and HTTP 415 failures.
  - **Effort**: S
  - **Confidence**: High — verified in OpenAPI schemas, `Fireflyiii.node.ts`, and upstream `AcceptHeaders.php` & `Transaction/StoreRequest.php:101`.

- **Finding `API-30` (Rate Limits & `X-Trace-Id`)**: Firefly III enforces **no built-in API rate limits**, while strictly enforcing UUID syntax on `X-Trace-Id`.
  - **Evidence**:
    - **Rate Limits**: OpenAPI `v6.4.0` and `v6.7.8` contain zero references to `429`, `X-RateLimit`, or rate limiting; `routes/api.php@v6.7.15` and `bootstrap/app.php@v6.7.15` have zero `throttle` middleware declarations. **[Inference]** Because Firefly III is self-hosted, rate limits only arise from external reverse proxies (Cloudflare, Nginx, Traefik), so standard n8n retry-on-429/5xx handling is sufficient without artificial client-side throttling.
    - **`X-Trace-Id`**: Optional header accepted on every endpoint for log correlation; validated strictly by `AcceptHeaders.php:79-82` against `/^[a-f\d]{8}(-[a-f\d]{4}){4}[a-f\d]{8}$/i` (HTTP 400 if invalid). Node should read `xTraceId` at item index `i` (not `0`), trim whitespace, and validate or auto-generate a UUIDv4 if requested.
  - **Impact**: Low–Medium — prevents spurious 400 errors on `X-Trace-Id` and clarifies that batching/pagination will not trip Firefly III built-in rate limits.
  - **Effort**: S
  - **Confidence**: High — verified in OpenAPI specs, `routes/api.php@v6.7.15`, `bootstrap/app.php@v6.7.15`, and `AcceptHeaders.php:79-82`.

---

## 7. Unverified / Out-of-Scope Items

1. **Unpublished OpenAPI YAML for `v6.7.9`–`v6.7.15`**: The official `firefly-iii/api-docs` repository's newest published YAML and default branch is `v6.7.8` (no `v6.7.15` YAML exists online as of 2026-12-10). To compensate, `routes/api.php` was diffed directly between `v6.7.8` and `v6.7.15` (confirming only `+GET /v1/notifications/test/{channel}`), and release notes for `v6.7.9`–`v6.7.15` were inspected, but minor field-level PHP Request rule tweaks introduced strictly between `v6.7.9` and `v6.7.15` outside `routes/api.php` and release notes were not exhaustively diffed across all ~60 `FormRequest` classes.
2. **`credentials/` directory**: Not read per hard constraint; authentication facts rely on `CLAUDE.md:110-122`, `Fireflyiii.node.ts:114-119`, `ApiRequest.ts:27,37,67`, and `package.json:40`.
3. **Live runtime testing**: No calls were executed against a live Firefly III server; runtime behavior claims were verified directly from upstream Firefly III PHP source code (`firefly-iii/firefly-iii@v6.7.15`).
