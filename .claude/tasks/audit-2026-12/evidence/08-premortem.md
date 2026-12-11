# Round 3 pre-mortem: proposals (section 7) and target architecture (section 3.5)

Reviewer: Opus. Scope: the proposals and the target architecture only. The draft's facts are being audited separately.
Premise: the roadmap is executed as written, and something goes wrong for a user with saved workflows.

## How this was checked

- **Harness.** The real `WorkflowExecute` from n8n-core 1.114.1 (installed in the repo) ran transpiled copies of the node against mock HTTP and HTTPS servers. The harness is `r3-opus-work/r3-opus-engine.js`.
- **Variants.** I built three prototype variants on scratch copies, using `r3-opus-work/r3-opus-make-variants.js`:
  - `a2`: per-item `try/catch`.
  - `c1`: `httpRequestWithAuthentication`, with `returnFullResponse` removed.
  - `b1`: an `authentication` selector plus a token credential, switched in `ApiRequest.ts` only.
- **Outputs.** All are in `r3-opus-work/`: `r3-opus-scenarios*.out`, `r3-opus-nodeapierror.out` and `r3-opus-versioning.out`.
- **Upstream sources.** Firefly server source is in `r2-opus-upstream/ff-6.4.0` and `ff-6.7.15`. n8n editor source was fetched from upstream master.
- **Paths.** Paths below are relative to the repo, to `reports/`, or to the installed `n8n-core/dist`, as marked.
- **Repo state.** The repo was not modified, and `credentials/` was not read.

---

## Confirmed problems, most severe first

### 1. C1: writes behind a redirect turn into silent false successes (High)

**Scenario.** A user's Firefly sits behind Authelia, Cloudflare Access or oauth2-proxy (issue #5, the closed proxy issues). Alternatively, their base URL is `http://` and the proxy redirects to https.
- **Today:** a Create Transaction that hits the redirect fails loudly.
- **After C1:** the new helper follows the redirect. The POST becomes a `GET /login`, the 200 HTML page is returned as `json`, the node goes green, and no transaction exists.

With a 301 from http to https, the POST becomes `GET /api/v1/transactions`, which returns a list that looks like data. This follows from the same mechanism but was not run separately.

**Evidence.** `r3-opus-scenarios.out:215-242`:
- orig gives `FF_status: error`, `"302 - \"\""`, after one request.
- c1 gives `FF_status: success`, with `json: "<html><body>Sign in</body></html>"`. It sent `POST /guarded/api/v1/transactions` and then `GET /login`.

The cause is in the installed helpers:
- legacy `parseRequestObject` sets `maxRedirects = 0` for non-GET/HEAD (`request-helper-functions.js:466-473`);
- `convertN8nRequestToAxios` follows unless `disableFollowRedirect` is set (`:589-664`).

**Change.** In the C1 transport:
- set `disableFollowRedirect: true` for every method except GET and HEAD;
- reject any 2xx whose body is not JSON (content-type or string body), with an error that names the proxy.

The second rule also fixes S7: today both helpers return a proxy's HTML page on a GET as a successful item (`r3-opus-scenarios.out:307-333`). That part is a behaviour change, so it goes in the changelog.

### 2. C1 silently drops the OAuth2 credential's "Ignore SSL Issues" (High)

**Scenario.** A homelab user has a self-signed certificate and "Ignore SSL Issues" on in the existing OAuth2 credential. Every operation works on 1.1.0. After C1, every operation fails with "self-signed certificate".

**Evidence.** `r3-opus-scenarios2.out:1-31` (S4b, `https://localhost`):

| Variant | `ignoreSSLIssues` | Result |
|---|---|---|
| orig | true | success |
| orig | false | "SSL Issue: consider using the 'Ignore SSL issues' option" |
| c1 | true | "self-signed certificate" |
| c1 | false | "self-signed certificate" |

The cause:
- `requestOAuth2` sets `requestOptions.rejectUnauthorized = !credentials.ignoreSSLIssues` (`request-helper-functions.js:763`);
- `convertN8nRequestToAxios` ignores `rejectUnauthorized` and reads only `skipSslCertificateValidation` (`:589-664`).

**Change.** The transport already reads the credential (`utils/ApiRequest.ts:27`). Set `skipSslCertificateValidation: credentials.ignoreSSLIssues === true` explicitly.

The B1 token credential needs its own "Ignore SSL Issues" field, wired the same way. Without it, token users with self-signed certificates have no working path, even on the legacy helper, because only `requestOAuth2` maps the flag.

### 3. C1 changes response and error shapes; C3 as specified cannot catch it, and section 3.5's "one trap" is four traps (High)

**Scenario.** C1 ships "guarded by C3", but C3 is request snapshots and description snapshots only. The response-side differences below pass those tests and reach users.

| Case | orig (legacy helper) | c1 (new helper) | Evidence |
|---|---|---|---|
| Successful 204 delete | `json: undefined`; sends body `"null"` | `json: ""` (a string); sends body `""` | `scenarios.out:182-213` |
| 422 error, Firefly `errors` map | only as a string inside `messages[0]`; `context` empty | `context.data.errors` | `scenarios.out:282-305`, `scenarios2.out:33-44`, `scenarios3.out` |
| Body-less POST/PUT (Trigger Rule, Trigger Recurrence, empty update) | `{}`, content-length 2 | empty body, content-length 0 (Content-Type kept, so Firefly's 415 check is not hit) | `scenarios4.out` |
| User-Agent | `axios/1.12.0` | `n8n` | `scenarios.out:260-280` |
| TLS, redirects | see findings 1 and 2 | | |

**Consequences:**
- An A5 implemented as `if (response === undefined) return { deleted: true }` stops working after C1: items become `json: ''`.
- An A2 that digs the `errors` map out of the legacy error has nothing to dig. On the legacy helper it is reachable only by parsing `messages[0]`.

**Change:**
- **Section 3.5.** Replace "with one trap" with the list above.
- **C1 transport.** Keep `returnFullResponse: true` and unwrap in the transport rather than deleting the line. That gives the transport the status code and content type it needs for findings 1 and 3:
  - return `body` for JSON;
  - map 204 to the per-operation output (A5);
  - throw on anything else.
- **A5.** Implement it per operation, unconditionally: a delete always returns its object. Do not test the body for emptiness.
- **C3.** Add an integration tier that uses the real n8n-core helpers against a local mock HTTP(S) server. It must cover 204, 422 with `errors`, 302 on a write, self-signed TLS with the flag on and off, and an HTML 200. `r3-opus-work/r3-opus-engine.js` is a working starting point.

### 4. A2 as written: the error wrap is a no-op, the `errors` map is not there, and an extra key misroutes failures (High)

**Scenario.** A2 is implemented literally: "throw `NodeApiError` with `itemIndex` and Firefly's `errors` map".

- **The re-wrap does nothing.** `new NodeApiError(node, existingNodeApiError, { itemIndex, description })` returns the same object. `itemIndex` stays `undefined` and the description is unchanged. `r3-opus-nodeapierror.out` shows this for n8n-workflow 1.114.0 and 1.112.0 (`node-api.error.js:89-92`: `if (errorResponse instanceof NodeApiError) return errorResponse;`). The S1 Stop-mode run also shows no `itemIndex`.
- **The map is missing on the legacy helper.** It is not on the thrown error anywhere (`r3-opus-scenarios2.out:33-38`, `pathsToErrorsKey: []`); it survives only as a JSON string in `messages[0]` (`r3-opus-scenarios3.out`). Until C1 ships, A2 must parse that string defensively, or defer the `errors` detail to C1.
- **The continue-mode item shape decides the branch.** n8n routes an item to the error output only in these cases (`workflow-execute.js:1415-1423`):
  - `item.error` is set; or
  - `json` is exactly `{error}`; or
  - `json` is exactly `{error, message}`.

  A continue item of `{ error, errors }` lands on the **success** branch, even when `errors` is undefined (`r3-opus-scenarios.out:130-163`).
- **It is a visible behaviour change for every On Error = Continue user** (`r3-opus-scenarios.out:1-180`):

  | | Today (orig) | After A2 |
  |---|---|---|
  | Node status | error | green |
  | Success branch | the three *input* items | `[response1, {error}, response3]` |
  | Item 3 | never sent | sent |
  | Error output | never runs | receives the failed item, merged with its input |

  Workflows with an error output wired to an alert will start alerting.

**Change:**
- Mutate the caught error rather than re-wrapping it. If it is a `NodeApiError`, set `error.context.itemIndex = i` and add the description, then rethrow. Only wrap errors that are not already `NodeApiError`s.
- Continue-mode item: `{ json: { error: error.message }, error, pairedItem: { item: i } }`. Setting `item.error` makes routing independent of extra `json` keys.
- Ship A2 in a **minor** release with a "Behaviour changes" changelog entry, not as a 1.1.x patch.

### 5. A6: a literal "send `repeat_until: null`" breaks working creates and wipes end dates on update (High)

**Scenario 1: creates.** The fix is applied as `repeat_until: formattedRepeatUntil || null` (`Fireflyiii.node.ts:1785`). Any saved Create Recurrence that uses "Number of Repetitions" then starts getting a 422:
- `nr_of_repetitions` is spread in from `recurrenceSettings` (`:1783`).
- The server turns any present `repeat_until`, including null, into `new Carbon(null)`, which is now.
- `reps > 0` together with a Carbon then fails validation (`r2-opus-upstream/ff-6.4.0/app/Validation/RecurrenceValidation.php:163-178`; 6.7.15 has the same at `:86-102`).

**Scenario 2: updates.** The same line is copied into Update Recurrence (`:1909`). Every update that leaves the end date blank now sends `repeat_until: null`, and the server clears the stored end date (`ff-6.4.0/app/Services/Internal/Update/RecurrenceUpdateService.php:71-73`). That is silent data loss.

**DateTime handling.** Accepting DateTime values by going through `new Date(v).toISOString().slice(0, 10)` shifts the date by one day for users far from UTC.

**Change:**
- Send `repeat_until: null` on **create only**, and only when both `repeat_until` and `nr_of_repetitions` are absent or empty. Never on update.
- Format dates with Luxon in the workflow timezone: `DateTime` → `toISODate()`; strings → `DateTime.fromISO(s, { zone: this.getTimezone() }).toISODate()`.
- Add C3 snapshot cases for all three create shapes (count, until, open-ended) and for an update with neither set.

### 6. A7: the account collection is shared by create and update, so "drop rejected values" and "stop sending ''" remove valid behaviour (Medium-High)

**Scenario.** `accountFields` serves both Create and Update (`actions/accounts/updateAccount.fields.ts:16`).

- **`quarterly` is valid on create** and rejected only on update:
  - create rule `nullable|in:` + `config('firefly.interest_periods')`, which includes `quarterly` in both 6.4.0 and 6.7.15 (`ff-6.4.0/app/Api/V1/Requests/Models/Account/StoreRequest.php:121`, `config/firefly.php:309`);
  - update rule `in:daily,monthly,yearly` (`UpdateRequest.php:112`).

  Dropping it removes a working create option. Saved create nodes keep the value and still send it (`r3-opus-versioning.out`: `interest_period: 'quarterly'` kept, `getNodeParametersIssues` = null), but the editor flags the value as not supported and nobody can pick it again.
- **'' (None) is a working "clear" for two of the four fields:**
  - `account_role` and `credit_card_type` are `nullable` on update (`UpdateRequest.php:106-107`). '' becomes null, then '' again via `convertString`, and `AccountMetaFactory::crud` deletes the stored value. Saved Update Account nodes that use None to clear a role or card type would silently stop clearing.
  - Only `liability_type` and `interest_period` reject null on update (`:109`, `:112`).

**Change:**
- Do not remove option values from the shared collection. Validate per operation in `execute()` and throw a clear `NodeOperationError` naming the field. An alternative is to split create and update definitions, keeping parameter names, with update gated by `operation`.
- Scope "stop sending ''" to `liability_type` and `interest_period` on update. Even there, prefer a clear error over silent omission: a user who picks None expects a clear, and the server cannot do one.

### 7. Changing a parameter default is a breaking change; the draft's invariant omits it (Medium-High)

**Scenario.** Parameters at their default value are not stored in workflow JSON. They are re-hydrated from the *current* description on load and on execution. So changing a default silently changes every saved node that relied on it. Cases that could happen during this roadmap:
- B1's `authentication` default is later switched to the token for new nodes. Every saved OAuth2 node then fails with `Node does not have any credentials set for "fireflyiiiApi"`.
- D-1's input-mode default changes.
- A sort pass "tidies" a default.

**Evidence.**
- A saved node with no `authentication` key normalises to the default `oAuth2` (`r3-opus-scenarios.out:335-344`, S8a).
- A token selection with only the OAuth2 credential attached fails (`:354-358`, S8c).
- Defaults are hydrated on a fresh v2 node (`r3-opus-versioning.out` line 3).

**Change.**
- Section 3.5's rule "Renaming any of them is breaking" becomes "Renaming a parameter or option value, **or changing a default**, is breaking."
- C3's description snapshot freezes `default` along with names and values.
- Never change `authentication`'s default on version 1. Any new default goes through an `@version`-gated duplicate.

### 8. B1: switching only `ApiRequest.ts` leaves Export broken in token mode; the token credential needs TLS and custom-header parity (Medium)

**Scenario.** A user selects the token credential.
- Every operation works except **General → Export Data**. That operation goes through `utils/ApiRequestV2.ts`, which hard-codes `getCredentials('fireflyiiiOAuth2Api')` (`:23`). It fails with "Credentials not found" before any request.
- B ships before C, and C1 is the step that deletes `ApiRequestV2`, so this bug lives through all of 1.2.x.

**Evidence.** `r3-opus-scenarios5.out` (S11): `"Credentials not found", requests: 0`.

**Change.**
- B1 must switch both helpers. The cheapest route is a shared `getAuthCredentialType()` that both call.
- Add "Ignore SSL Issues" to the token credential and wire it as in finding 2.
- Do not reorder C1 before B1. B1 works on the legacy helper (S8a and S8b pass), and pulling C1 forward would put findings 1 to 3 in front of the most-requested feature.

### 9. C2: `NodeConnectionTypes.Main` stops the node loading on n8n older than 1.85 (Medium)

**Scenario.** A self-hoster pinned to an older n8n 1.x updates the package. The module throws at load: `NodeConnectionTypes` is undefined, because the package uses the host's `n8n-workflow` through `peerDependencies: "*"` (`package.json:56-58`). Every saved workflow that uses the node then shows an unrecognised node type.

**Evidence.** The npm registry shows `NodeConnectionTypes` is absent in n8n-workflow 1.82.0 and present from 1.83.0. n8n 1.84.0 bundles workflow 1.82.0; 1.85.0 bundles 1.83.0.

**Change.** Either keep the `'main'` literal until a declared minimum is reached, or declare "Requires n8n ≥ 1.85" in the README and changelog of the release that introduces it, and set `peerDependencies` to `n8n-workflow: ">=1.83.0"`.

### 10. A5: "return `{ deleted: true }` where the reply is empty" also hits Trigger Rule and Trigger Rule Group (Low-Medium)

**Scenario.** D8 lists Trigger Rule and Trigger Rule Group among the empty replies. Taken literally, A5 makes a successful rule run output `{ deleted: true }`.

The three synthetic deletes already return `{ success: true }` (`Fireflyiii.node.ts:1520`, `:1609`, `:1935`). A5 would therefore leave v1 with two delete shapes.

**Change.** Apply A5 per operation:
- deletes return `{ deleted: true }`;
- triggers (`:1249-1266`, `:1312-1329`) return `{ success: true }`.
- Leave the three existing `{ success: true }` deletes alone on v1, and unify them in E1.

Two changelog entries:
- an output that was `undefined` becomes an object, which flips "is empty" checks downstream;
- category notes can no longer be cleared by leaving the field blank. This trade-off follows from D7's fix and needs a stated workaround, or an explicit "Clear notes" option.

### 11. A3: `encodeURIComponent` double-encodes users' existing workarounds (Low-Medium)

**Scenario.** A user worked around D5 by passing a pre-encoded tag such as `%23vacation`.
- **Today:** this sends `/api/v1/tags/%23vacation`, which works.
- **After A3:** it sends `/api/v1/tags/%2523vacation`, and Get Tag returns 404.

**Evidence.** `r3-opus-scenarios.out:359-366` (S9).

**Change:** encode each segment but keep valid `%XX` escapes. Percent-encode everything outside RFC 3986 `pchar`, plus any `%` not followed by two hex digits. Also reject an **empty** segment: today an empty ID turns Get into a list call, and Delete into a 405.

### 12. A2 cannot claim the 89 `missing-paired-item` errors unless each literal is edited (Low; affects planning)

**Scenario.** A2 assigns `pairedItem` centrally, for example in a loop wrapper. The scanner still reports 89 errors. The rule flags every `{ json }` object literal without `pairedItem` inside `execute()` of a `.node.ts` file. It skips only variables and `constructExecutionMetaData` arguments (`fable-lint/.../eslint-plugin-community-nodes/dist/rules/missing-paired-item.js:1-35`).

**Change.** Either add `pairedItem: { item: i }` to all 89 literals in A2 (mechanical, and it fits the same sweep as A3 and the per-item trace ID), or move the claim to C6, where the literals leave `execute()`.

### 13. Ordering (Medium)

- **Move `preinstall` removal (C2) and the n8n 3.x install note (B2) into Release A.**
  - On default n8n 3.x the UI cannot install or update the node (draft 3.2).
  - The manual `npm i` route is what remains, and `preinstall: "npx only-allow pnpm"` (`package.json:25`) breaks it.
  - Without both changes, Release A reaches almost no n8n 3.x user.
- **Put a thin C3 before the broad part of A.** A2, A3, `pairedItem` and the per-item trace ID together touch all 89 call sites. A1, A4, A5, A6 and A7 are targeted.
  - Split A into A-targeted (ship first, with per-operation snapshot cases) and A-wide (one sweep, after thin C3: request snapshots for every operation plus the description snapshot with defaults).
- **Keep B before C (see finding 8). C1 goes only with the integration tier from finding 3.**

### 14. Section 3.5: "`helpers/output.ts` is the only place that reads `typeVersion`" will not hold for E2 to E4 (Medium)

**Scenario.**
- **E2:** on a v1 node, `returnAll` is not hydrated, because it is hidden by `@version`. `getNodeParameter('returnAll', i)` with no fallback therefore throws "Could not get parameter" on every saved v1 list node. `r3-opus-versioning.out` line 1 shows a v1 node normalised without `returnAll`; line 3 shows a v2 node with it.
- **E4:** renames ID parameters and splits Rules from Rule Groups, so handlers read different names per version.
- **E3:** a v2 node can still hold a plain string where a resource locator is expected. Examples are pasted JSON and the n8n 3.x version picker (`carryOverNodeParameters`, PR #45007), which carries parameters over by name. `r3-opus-versioning.out` line 5 shows `accountId: "5"` kept on v2.
- **Transport fixes:** every transport fix from A to D applies to v1 forever, so the v1 snapshots are permanent, not a migration aid.

**Change:**
- Restate the rule as "behaviour gating goes through one version-aware parameter adapter plus `output.ts`".
- Read every v2-only parameter with a fallback.
- Make RL readers accept raw strings.
- For any v2 parameter whose meaning changes, use a new name, so the version picker cannot carry a v1 value into it.

### 15. A8: three of the "small fixes" change saved-workflow results (Low-Medium)

- **Account name override (D17).** A user who set both Name and "Update Account Name" gets a different account name after the fix.
- **Unsent pagination (D14).** Saved nodes with a limit that was ignored now return fewer records: Get Attachments, Get Piggy Banks, List Budget Limits.
- **Per-item trace ID with UUID check.**
  - Today the ID is read once from item 0 (`utils/ApiRequest.ts:34`). Making it per-item means passing `i` through all 89 call sites; it is not an S change.
  - A check that **throws** on a non-UUID could break users on Firefly versions that did not validate the header (unverified; see suspicion S-3).

**Change.**
- Changelog entries for the first two.
- For the trace ID, drop an invalid value with a logged warning instead of throwing.
- Do the per-item plumbing in the A-wide sweep, or defer it to the C6 router.

### 16. Effort sizes off by a class

| ID | Draft | Realistic | Why |
|---|---|---|---|
| A2, A3, A8 | S | M each, with verification | each touches all 89 call sites; A2 needs the error-shape work in finding 4 |
| Release A as a whole | "a few days" | about 1.5 to 2 weeks with thin C3 | |
| D-2 rule CRUD | M | L | Form and JSON input; triggers and actions are long, version-dependent keyword lists (for example `notes_start` vs `notes_starts`) |
| D-3 exchange rates "then core currencies" | M | L | if currencies are included |
| E1 one item per record everywhere | M | L | every list operation, both versions, snapshot doubling |
| E4 | S–M | M | split resource plus renames plus adapter (finding 14) |

### 17. Missing from the plan

- **CHANGELOG.** None exists in the repo. Every release from A onward needs a "Behaviour changes" section; findings 4, 5, 6, 10 and 15 each produce entries.
- **Minimum versions.** State a minimum n8n version (≥ 1.85 once C2 lands) and a minimum Firefly version (the proposals are verified against 6.4.0 and 6.7.15 only) in the README and `peerDependencies`.
- **Staging and rollback.**
  - Publish each release to an npm `next` dist-tag first and test it on a real Firefly behind a proxy and with a self-signed certificate.
  - On a bad release, run `npm deprecate n8n-nodes-fireflyiii@<bad> "<reason>"` and publish a fix rather than unpublishing.
  - Document the user rollback: install `n8n-nodes-fireflyiii@1.1.0`. On n8n 3.x this needs `N8N_UNVERIFIED_PACKAGES_ENABLED=true` or a manual npm install, which in turn needs the `preinstall` removal (finding 13).
- **v1 policy for after E ships.** v1 is never removed. State which fixes are backported to v1: transport and security fixes yes, features no.
- **Version picker.** n8n 3.x's node version picker (PR #45007) carries parameters by name. Plan names for v2 with that in mind (finding 14).
- **Parameter paths are stored too.** Do not move `xTraceId` (`Fireflyiii.node.ts:236-243`) or any top-level parameter into a collection during C6 or E4 cleanup: it changes the stored path.
- **New credential file.** B1 adds one, and the credential-file scanner rules were never run (draft 3.3, last line). Run the scanner with `credentials/` included before B ships, not at E5.
- **E3 `listSearch`.** `fireflyApiRequest` calls `getNodeParameter('xTraceId', 0, '')` (`utils/ApiRequest.ts:34`). In a load-options context that signature is `(name, fallback, options)`, so the transport needs a context-aware path before pickers reuse it.

---

## Suspicions (not confirmed)

- **S-1, C1 User-Agent.** The header changes from `axios/x` to `n8n` (`r3-opus-scenarios.out:260-280`). A WAF or proxy allowlist keyed on User-Agent would start blocking. No such user was found.
- **S-2, C1 body-less POST/PUT.** These now send an empty body instead of `{}` (`r3-opus-scenarios4.out`). Content-Type is still present, so Firefly's `AcceptHeaders` check passes. An intermediary that rejects an empty JSON body was not ruled out. Cover it with the integration tier.
- **S-3, A8 trace ID.** It is unknown whether Firefly versions before 6.4.0 validate `X-Trace-Id` as a UUID. If they do not, a hard check in the node breaks users who work today.
- **S-4, C1 Export port.** Porting `ApiRequestV2`'s `encoding: null, resolveWithFullResponse: true` to `encoding: 'arraybuffer', returnFullResponse: true` was not exercised. Add it to the integration tier.
- **S-5, B1 permission check.** On n8n builds between 2026-08-24 (PR #34937) and 2026-11-30 (#45472), `getActiveCredentialTypes` read raw parameters. A saved node with no `authentication` key may have its credential permission check skipped. That is lenient; no user-facing failure was found.
- **S-6, E3 resource locators.** Whether `getNodeParameter(..., { extractValue: true })` returns a plain string unchanged on a `resourceLocator` property in every n8n version still supported. Test it before relying on it (finding 14).

---

## Tried to break and could not

- **A1.** Moving the Trigger Rule Group dates to the query matches Trigger Rule (`Fireflyiii.node.ts:1312-1329`). The only change is that the date range now applies, which is the fix; changelog it.
- **A4.** The mapping sits inside `handleTransaction` (`Fireflyiii.node.ts:59-70`). The stored option value is kept, and the List filter has its own options (`transactions.resource.ts:281-287`). Saved Opening Balance creates get a 422 today, so none is working and none can break.
- **A5, `accountBalanceDate`.** Sending `.date` fixes a call that always gets a 422 today.
- **A6, other parts.** Adding `source_id` to the update form (absent from saved nodes, so not sent) and removing the dead fields (one is never shown, one is ignored).
- **A8, Insights.** Option-level `displayOptions` exist in n8n-workflow 1.114 (`interfaces.d.ts:1110-1120`). The `groupBy` default `asset` is valid for every scope. A hidden saved combination still sends, and still returns 404 as it does today.
- **B1 credential resolution.**
  - At execution, a saved node with no `authentication` normalises to OAuth2 (S8a), and token mode works (S8b).
  - In the editor, `normalizeWorkflowData` hydrates the default, and `serializeNode` prunes the credential that is not shown.
  - The fix is sound apart from finding 8.
- **B3.** Moving the cron token into a credential works with the parameter as a fallback. Two details:
  - `cliToken` is `required: true` (`about.resource.ts:49`), so it must become optional with a runtime check. Otherwise the editor still demands it.
  - The parameter must stay in the description. A removed parameter is dropped on normalisation.

  Its value is low: the cron route needs no auth (`ff-6.4.0/routes/api-noauth.php:33-37`) and the token stays in the URL either way.
- **C1, other parts.** Array query serialisation is identical (`accounts%5B0%5D=1&accounts%5B1%5D=2`, S5). Content-Type is kept on body-less writes (S10). HTML on a GET behaves the same as today (S7).
- **C2.** Sorting options, collections and fixed collections changes display order only; no default or value changes. `usableAsTool` is ignored by older n8n. Note that it exposes delete operations to AI agents.
- **E, light-versioning mechanics.** Duplicate `resource` and `accountId` definitions gated by `@version` normalise correctly per version (`r3-opus-versioning.out`). New nodes get version 2 without `defaultVersion` (editor `resolveNodeVersion`: `defaultVersion ?? version.slice(-1)[0]`). The draft's advice not to set `defaultVersion` stands.

---

## Closing recommendation

The closing line "Releases A and B are worth doing regardless: a few days of work, no risk to saved workflows" is **not right as written**:
- A2, A5, A6, A7 and A8 each change saved-workflow results (findings 4, 5, 6, 10, 15);
- A5 and A6 can cause silent data effects if implemented literally;
- A is closer to two weeks than a few days.

The direction is still right. Recommended wording:

> Do A and B, but:
> - Ship A as two releases: A-targeted first, then A-wide behind a thin C3.
> - Use minor versions, with a behaviour-changes changelog.
> - Include the `preinstall` removal and the n8n 3.x install note in the first one.
> - Apply the corrected fixes for A2 (mutate the error; `item.error` shape), A5 (per-operation outputs), A6 (create-only null), A7 (per-operation validation, no value removal) and A3 (keep `%XX` escapes).
> - B1 must switch both request helpers and give the token credential an SSL option.
> - Treat C1 as the riskiest change in the plan, not a mechanical one: ship it only with redirect and TLS safeguards and the integration test tier.
> - Ask n8n whether verification really requires a version 2 before committing to E.

The paragraph on C and E being the price of default installability stands.
