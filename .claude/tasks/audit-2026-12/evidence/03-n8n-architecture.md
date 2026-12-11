# n8n architecture gap analysis: `n8n-nodes-fireflyiii` 1.1.0

Lane: implementation architecture compared with current n8n node standards and platform features.
Out of lane (other analysts): line-level bugs, Firefly III endpoint coverage.

- Date of analysis: 2026-12-10
- Repo state: branch `master`, HEAD `12ba259` ("1.1.0", 2026-02-10), clean tree. Read-only; nothing in the repo was created, changed or built.
- Paths below are relative to the repository root unless they start with `/`.

---

## 0. Bottom line

1. **The package cannot pass n8n verification today.** A scanner-equivalent lint run on `nodes/` and `package.json` reports **123 error-level findings** (plus 53 warnings). There is no GitHub Actions publish pipeline, so no npm provenance, which n8n has required since 2026-05-01. Several UX guidelines that the docs say a verified candidate "must conform" to are not met.
2. **That matters more than it did a year ago.** n8n 3.0 changed the default of `N8N_UNVERIFIED_PACKAGES_ENABLED` to `false`. The docs say: "After the upgrade, you can't install unverified community nodes from npm, and installed ones stop loading." Existing users who upgrade to n8n 3.x lose this node unless they set that variable.
3. **Most of the required work is mechanical and does not break saved workflows.** 115 of the 123 scanner errors come from two patterns: a missing `pairedItem` (89) and unsorted option lists whose inline `eslint-disable` comments the scanner ignores (26).
4. **Recommended target (a recommendation, not a survey):** keep the node **programmatic**, restructure it into `actions/` + `router` + `transport/` + `methods/`, and introduce **light versioning** (`version: [1, 2]`) so the five genuinely breaking corrections (output shape, Simplify, delete output, Return All/Limit, resource locators) apply only to new nodes. Do not convert to declarative and do not introduce `VersionedNodeType` now. Add a Personal Access Token credential next to OAuth2, and later a webhook trigger node in the same package.
5. **The highest user-visible gap is authentication, not structure.** One OAuth2-only credential explains open issues #5 and #11 and is consistent with the five closed OAuth setup issues described in the brief. A second credential type is additive and non-breaking.

---

## 1. Method, evidence and limits

### 1.1 What was checked

| Check | How | Result |
|---|---|---|
| Repo facts | Read `package.json`, `.eslintrc.js`, `nodes/**`, `README.md`, `LICENSE.md`, git history | Cited as `file:line` |
| n8n standards | Live sources fetched 2026-12-10 (list in Appendix B) | Quoted with URL |
| Developer lint (`n8n-node lint` equivalent) | Default config from `@n8n/node-cli@1.5.5` run on a scratch **copy** of `nodes/` + `package.json` | 108 errors, 53 warnings |
| Scanner lint (`@n8n/scan-community-package` equivalent) | Replica of the scanner's `buildScanConfig`, `--no-inline-config` | 124 errors, 53 warnings |
| Engine behaviour | Read n8n core source (`workflow-execute.ts`, `request-helpers/*`) | Cited per finding |

### 1.2 Limits that affect confidence

- **The credential file was not inspected.** The repo's `credentials/` directory is access-restricted in this session. It was not read by any route (working tree, git objects, `dist/`, npm tarball, GitHub). What is known comes from the brief: one credential type `fireflyiiiOAuth2Api`, OAuth2 with grant type PKCE, fields `baseUrl`, `clientId`, `clientSecret`, `authUrl`, `accessTokenUrl`. Every statement about that file is marked **unknown**. The only contact with the directory was a count of tracked files in it (`git ls-files | grep -c '^credentials/'`, result 1); no file name or content was read from it. The credential file name cited in this report comes from `package.json:40`.
- **The lint runs exclude `credentials/`.** One reported error, `@n8n/community-nodes/no-credential-reuse` at `nodes/FireFlyIII/Fireflyiii.node.ts:116`, is an **artifact of that exclusion** and is not counted (124 becomes 123; 108 becomes 107). Credential-file rules never ran.
- **The real scanner was not executed.** `npx @n8n/scan-community-package` would lint the credential file and query npm for the package. The replica used plugin version 1.5.1 (bundled in `@n8n/node-cli@1.5.5`); npm `latest` for the plugin is 1.6.1, so the live rule set may differ slightly.
- **The package's own npm page, GitHub repository and issues were not queried** (privacy rule for outside requests). Issue numbers and their content are taken from the brief.
- **Nothing was executed against a Firefly III instance or an n8n instance.**

### 1.3 Classification used

| Label | Meaning |
|---|---|
| **Required (scanner)** | Error-level rule in the scanner's lint config. The verification guidelines name the scanner as the pass criterion. |
| **Required (docs)** | A strict sentence in the verification or submission docs. |
| **Required (UX review)** | In the UX guidelines, whose first sentence says the UI "must conform". Judged by a human reviewer, not by a tool, so the enforcement level is less certain. |
| **Recommended** | Documented best practice or warning-level lint. |
| **Nice to have** | No standard requires it. |

Effort: S = under a day, M = one to three days, L = more than three days.

---

## 2. Verification-readiness checklist

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Package name starts with `n8n-nodes-` | Pass | `package.json:2` |
| 2 | Keyword `n8n-community-node-package` | Pass | `package.json:5-7` |
| 3 | `n8n` block with `n8nNodesApiVersion`, `nodes`, `credentials` under `dist/` | Pass | `package.json:37-45` |
| 4 | MIT licence | Pass | `package.json:8`. `LICENSE.md` still reads "Copyright 2022 n8n" (ARCH-21) |
| 5 | No runtime dependencies | Pass | `package.json` has no `dependencies`; rule `no-runtime-dependencies` passed |
| 6 | No environment variable or file system access | Pass for `nodes/`; **unknown** for the credential file | grep of `nodes/` found no `process.env`, `fs`, restricted globals |
| 7 | Not an existing n8n node | Pass | No Firefly node among the 299 entries in `packages/nodes-base/nodes` of `n8n-io/n8n` |
| 8 | One third-party service per package | Pass | Single node, single service |
| 9 | English only | Pass | Node UI and README are English |
| 10 | Linter / scanner passes | **Fail** | 123 scanner-equivalent errors (Appendix A) |
| 11 | Published from GitHub Actions with npm provenance | **Fail (by inference)** | No `.github/` directory in the tree or in git history (`git log --all -- .github` is empty). Registry not queried. |
| 12 | Built and checked with the `n8n-node` tool | **Fail** | No `@n8n/node-cli`, no `eslint.config.mjs`, ESLint 8 legacy config (ARCH-18) |
| 13 | `n8n.strict: true` (n8n Cloud eligibility) | **Fail** | Absent from `package.json:37-45` |
| 14 | npm author/maintainer matches the repository; repository URL correct and public | **Unknown / at risk** | `package.json:10-13` author is `JK` / `test@test.com`; `homepage` is `""` (`package.json:9`) |
| 15 | README with usage instructions, example workflows, authentication details | **Fail** | `README.md:49-56` describes pasting an "API token", which the node does not accept; no example workflow; no install or compatibility section |
| 16 | `pairedItem` on returned items | **Fail** | 89 lint errors (ARCH-06) |
| 17 | No deprecated request helpers | **Fail** | 4 lint errors (ARCH-04) |
| 18 | `usableAsTool` declared | **Fail** | 1 lint error (ARCH-15) |
| 19 | `NodeConnectionTypes` for inputs/outputs | **Fail** | 2 lint errors (ARCH-13) |
| 20 | No lifecycle scripts | **Fail** | `package.json:25` `preinstall` (ARCH-20) |
| 21 | Option lists sorted | **Fail in the scanner** | 26 errors hidden locally by inline disables (ARCH-13) |
| 22 | Error handling (`continueOnFail`, `NodeApiError`) | **Fail (reviewer-judged)** | No `try`, no `continueOnFail()` in `Fireflyiii.node.ts` (ARCH-07) |
| 23 | UX: operation naming and vocabulary | **Fail** | 47 warnings (ARCH-10) |
| 24 | UX: Resource Locator for single-item selection | **Fail** | 16 ID parameters, all `type: 'string'` (ARCH-11) |
| 25 | UX: Simplify for responses with more than 10 fields | **Fail** | No `simplify` parameter anywhere (ARCH-08) |
| 26 | UX: delete returns `{"deleted": true}` | **Fail** | Three different delete outputs, none matching (ARCH-09) |
| 27 | UX: "Always include the OAuth credential if available" | Pass (per brief) | `Fireflyiii.node.ts:114-119` |
| 28 | Credential: password fields, icon, `documentationUrl`, naming, `test` | **Unknown** | File not inspected. `.eslintrc.js` disables `cred-class-field-documentation-url-missing` and `-miscased`, which suggests `documentationUrl` needs attention |
| 29 | Codex file | Warning | `Fireflyiii.node.json:2` has the wrong `node` value (ARCH-21) |
| 30 | Icon | Pass with warning | SVG present; no light/dark variants (ARCH-21) |
| 31 | No competing verified node for the same service | **Unknown** | Not checked |
| 32 | Tests | None | Not a stated verification requirement |

---

## 3. Findings

### Area 1: node style and structure

#### ARCH-01: Stay programmatic, and record why

- **What n8n expects.** "Build your node in the declarative style. It's the default for new nodes." Programmatic: "Treat it as the exception." Listed exceptions include "A node that needs to transform data beyond what routing handles … Use the programmatic style when your node needs to work on incoming items independently of a single API call."
  https://docs.n8n.io/connect/create-nodes/plan-your-node/choose-a-node-building-style
  The starter's agent guide adds: "If you choose programmatic-style, briefly explain **why** declarative-style won't work for this particular node."
  https://github.com/n8n-io/n8n-nodes-starter/blob/master/.agents/nodes-programmatic.md
- **What the repo does.** Programmatic. `execute()` starts at `nodes/FireFlyIII/Fireflyiii.node.ts:264`.
- **Gap.** None in code. The gap is an unrecorded decision that a reviewer reading today's docs will question, because `n8n-node new` describes the declarative template as "designed for faster approval for n8n Cloud".
- **Recommendation: stay programmatic.** Reasons, in order of weight:
  1. Version 1 is programmatic and has saved workflows under node name `fireflyiii`. The engine runs a node programmatically whenever the node type has `execute` (`if (nodeType.execute || customOperation)`, `packages/core/src/execution-engine/workflow-execute.ts:1501` on n8n `master`). One class cannot serve version 1 through `execute()` and version 2 through `routing`.
  2. The only way to put a declarative version 2 behind the same node name is full versioning, and the docs rule that out: "If you build a node using the declarative style, you can't use full versioning." (https://docs.n8n.io/connect/create-nodes/build-your-node/reference/versioning). n8n's own HighLevel node does combine `VersionedNodeType` with a declarative `HighLevelV2` (observed on `master`), so the engine tolerates it, but a community node should not depend on behaviour the docs say is unsupported.
  3. A new declarative node under a new name would strand every existing workflow and put two Firefly nodes in the node panel.
  4. Some operations need code beyond one request per item: split-transaction bodies (`handleTransaction`, `Fireflyiii.node.ts:47-98`), Return All across paginated responses, and attachment upload (create metadata, then upload bytes).
- **Cost of this choice.** The engine gives declarative nodes item pairing, continue-on-fail, error wrapping and pagination for free. A programmatic node must implement them (ARCH-05 to ARCH-08).
- **Class:** Recommended (decision record). **User impact:** none directly. **Effort:** S (a paragraph in the README or submission notes). **Breaks saved workflows:** No.
- **Confidence:** Medium. The facts are High (docs quoted, engine line read). The conclusion is a judgment call; whether a reviewer accepts a programmatic CRUD node was not verified.

#### ARCH-02: One 1,691-line `execute()` and two transports; half of the recommended layout is missing

- **What n8n expects.** "For more complex nodes, n8n recommends a directory structure." `actions/` holds a resource file plus "Files for operations `<operationName>.operation.ts`. These files should have two exports: `description` of the operation and an `execute` function." Also `methods/` and `transport/`. Airtable is named "A best-practice example for programmatic nodes".
  https://docs.n8n.io/connect/create-nodes/plan-your-node/choose-node-file-structure
  Verified live in Airtable v2: `execute` delegates to `router.call(this)`, operations use `constructExecutionMetaData(..., { itemData: { item: i } })` inside `try/catch` with `continueOnFail`.
- **What the repo does.**
  - `nodes/FireFlyIII/Fireflyiii.node.ts` is 1,955 lines. `execute()` spans lines 264-1954 as one if/else chain over resource and operation, with 88 request call sites and 89 `returnData.push` sites.
  - Parameter descriptions are already split per resource under `nodes/FireFlyIII/actions/` (15 files, 4,824 lines). Operation logic is not.
  - Two transport functions with different signatures and different helper option types: `utils/ApiRequest.ts:9-26` (object argument, `IHttpRequestOptions`) and `utils/ApiRequestV2.ts:12-21` (positional, `IRequestOptions`). The second has one caller (`Fireflyiii.node.ts:341`).
  - Both transports read a node parameter themselves with a fixed item index: `this.getNodeParameter('xTraceId', 0, '')` (`ApiRequest.ts:34`, `ApiRequestV2.ts:29`).
  - No `methods` property on the node, so no `loadOptions` or `listSearch`.
- **Gap.** Every cross-cutting fix (pairing, error handling, output shaping, pagination) has to be repeated at 89 sites instead of written once.
- **Class:** Recommended. **User impact:** indirect; it is what makes the required fixes expensive and error-prone. **Effort:** L. **Breaks saved workflows:** No, as long as resource values, operation values and parameter names are kept.
- **Confidence:** High. Line counts and call sites counted with `wc` and `grep`.

### Area 2: versioning and backward compatibility

#### ARCH-03: No versioning strategy; use light versioning, not `VersionedNodeType`

- **What n8n expects.** "If a user builds and saves a workflow using version 1, n8n continues to use version 1 in that workflow, even if you create and publish a version 2 of the node." Light versioning "is available for all node types": make `version` an array, gate properties with `@version` in `displayOptions`, and read `this.getNode().typeVersion` in code.
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/versioning
  Starter rule: "Do **not** introduce full versioning unless: the node already uses it, or you are explicitly asked to add a new full version, or you're doing a complete **rewrite** of the node from scratch and it has different resources/operations compared to last version."
  https://github.com/n8n-io/n8n-nodes-starter/blob/master/.agents/versioning.md
- **What the repo does.** `version: 1` (`Fireflyiii.node.ts:106`). No `@version` conditions, no `typeVersion` checks.
- **Gap.** Five corrections in this report change what saved workflows receive or how they are configured. Without a version gate each of them either breaks users or cannot ship.
- **Recommendation: light versioning, `version: [1, 2]`.** Reasons:
  1. The breaking surface is small and centralisable. On the description side it is **12** `paginationOptions` definitions and **16** `*Id` string parameters (counted with `grep`). On the execution side it is the output shape, which belongs in one shared helper.
  2. Naming corrections do not need a version at all. The lint rule docs for the operation rules say: "Keep `value` as it is: saved workflows store it, so changing it breaks them." Display names can change freely (ARCH-10).
  3. Version 1 code cannot be frozen in a `v1/` folder anyway. The scanner lints every file under `nodes/`, so the 123 errors must be fixed in version 1 code whichever versioning style is chosen. A frozen copy would double the lint surface without isolating anything.
  4. It matches the starter's rule quoted above.
- **When to escalate to `VersionedNodeType`.** Only if the maintainers decide to rename resource or operation **values**, or to remodel the transaction or recurrence parameter trees. That is a rewrite with "different resources/operations" in the starter's terms.
- **Do not adopt feature-based versioning yet.** `features`, `@feature` and `isNodeFeatureEnabled()` exist in `n8n-workflow` 3.5.3 but not in the installed 1.114.0. The 2.x line was not checked. n8n 1.123.x and 2.50.x are still maintained release lines, so plain `@version` and `typeVersion` are the portable choice. `_cnd` conditions (for example `'@version': [{ _cnd: { gte: 2 } }]`) are present in 1.114.0 typings.
- **Breaking-change register for version 2:**

  | Change | Finding | Gate |
  |---|---|---|
  | List operations return one item per record | ARCH-08 | `typeVersion >= 2` in the output helper |
  | Simplify on by default | ARCH-08 | New parameter shown for `@version >= 2` |
  | Delete returns `{ deleted: true }` | ARCH-09 | `typeVersion >= 2` in the output helper |
  | Return All + Limit replace `paginationOptions` | ARCH-05 | Two property sets with disjoint `@version` |
  | ID fields become resource locators | ARCH-11 | Two property definitions per ID with disjoint `@version` |

- **Class:** Recommended (prerequisite for every breaking correction). **User impact:** protects existing workflows. **Effort:** S to introduce, then carried by the gated changes. **Breaks saved workflows:** No; it is the mechanism that prevents breakage.
- **Confidence:** High for the docs and the counts. Medium for the light-versus-full judgment.

### Area 3: request layer

#### ARCH-04: Deprecated request helper, with a trap in the migration

- **What n8n expects.** "New nodes should all use the new helper. You should strongly consider migrating existing custom nodes to the new helper." Migration notes: "Accepts `url`. Doesn't accept `uri`." / "`encoding: null` now must be `encoding: arrayBuffer`." / "`resolveWithFullResponse` is now `returnFullResponse` and has similar behavior".
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/http-request-helpers
  Lint rule `@n8n/community-nodes/no-deprecated-workflow-functions` is error-level.
  https://github.com/n8n-io/n8n/tree/master/packages/%40n8n/eslint-plugin-community-nodes
- **What the repo does.**
  - `utils/ApiRequest.ts:67` calls `this.helpers.requestWithAuthentication` and passes an `IHttpRequestOptions` object (`ApiRequest.ts:46-59`) to it.
  - `utils/ApiRequestV2.ts:3`, `:40`, `:54` use `IRequestOptions` and the same deprecated helper.
  - The export operation passes legacy options `{ encoding: null, resolveWithFullResponse: true }` (`Fireflyiii.node.ts:353`).
  - Errors are raised with a plain `Error` (`ApiRequest.ts:30`, `ApiRequestV2.ts:26`).
  - Return type is `Promise<any>` (`ApiRequest.ts:26`, `ApiRequestV2.ts:21`).
- **Gap.** 4 scanner errors. The helper still exists and is marked `@deprecated` in `n8n-workflow` 3.5.3, so there is no runtime failure today.
- **Migration trap.** `ApiRequest.ts:58` sets `returnFullResponse: true`, an option of the new helper, while calling the old one. In the legacy path the switch n8n's code reads is `resolveWithFullResponse` (`request-helpers/oauth.ts:603`, `request-helpers/authentication.ts:353` on n8n `master`), and the node only handles a `{ body, headers }` result in the one call that passes `resolveWithFullResponse` (export, `Fireflyiii.node.ts:353-369`). So the flag appears to be inert today. After switching to `httpRequestWithAuthentication` it is honoured: that helper routes OAuth2 credentials to `this.helpers.httpRequest` (`oauth.ts:584-585`), and the docs define the result as `{body: body, headers: object, statusCode: 200, statusMessage: 'OK'}`. Every output item would change shape. **Remove line 58 in the same commit as the helper switch**, use `returnFullResponse: true` only for the binary download, and capture the output of one operation on a live instance before and after to prove the shape is unchanged.
- **Design notes for the single transport.**
  - Error wrapping differs between the helpers. The new helper catches failures, including those from the OAuth2 branch, and rethrows `NodeApiError` without an item index (`authentication.ts:104-112`, `:153-207`). The legacy helper with an OAuth2 credential rethrows the raw error (`authentication.ts:347-351`). The switch therefore improves error display by itself; the router should still add `itemIndex` and the Firefly III validation details (ARCH-07).
  - `requestWithAuthenticationPaginated` takes legacy options, so the node needs its own all-items loop (ARCH-05).
  - Path segments are built from raw parameters (for example ``endpoint: `/accounts/${accountId}` ``, `Fireflyiii.node.ts:517-519`). Encode them with `encodeURIComponent`. The 3.x SDK helpers `requestPath` and `toPathSegment` are not in 1.114.0, so do not depend on them yet.
  - The transport should take `itemIndex` and headers as arguments and should not read node parameters itself.
- **Class:** Required (scanner). **User impact:** none today; a wrong migration would break every workflow. **Effort:** S to M. **Breaks saved workflows:** No if the body-only return is preserved.
- **Confidence:** High for the lint result (run locally) and the docs quotes. Medium for "inert today": the low-level legacy client (`@n8n/backend-network`) was not read and the node was not executed. High for the behaviour after the switch (docs and source agree).

#### ARCH-05: No Return All / Limit and no pagination helper

- **What n8n expects.** UX vocabulary uses "Get Many". The starter's guide says: "For 'Get Many' operations add 'Return All' toggle that would return all of the items, and a 'Limit' parameter to limit the number of items, if 'Return All' is `false`."
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines
  https://github.com/n8n-io/n8n-nodes-starter/blob/master/.agents/nodes.md
- **What the repo does.** List operations expose a `paginationOptions` collection with `limit` (default 50) and `page`, for example `actions/accounts/accounts.resource.ts:220-255`. There are 12 such definitions. The values are spread into the query string unchanged (`Fireflyiii.node.ts:471-479`). No `returnAll` parameter exists. Users who want every record must build a loop in the workflow.
- **Gap.** Manual paging is pushed onto the user. Firefly III responses carry `meta.pagination.total_pages` (`.claude/docs/firefly-iii-6.4.0-v1.yaml`, around line 25131), so an all-items loop is straightforward.
- **Recommendation.** Add `apiRequestAllItems()` to the transport (loop pages until `current_page >= total_pages`, stop early at `limit`). In version 2 show `returnAll` + `limit`; keep `paginationOptions` visible only for version 1.
- **Class:** Recommended (starter convention; UX vocabulary). **User impact:** high for list-heavy workflows and for AI agents, which cannot page. **Effort:** M. **Breaks saved workflows:** Yes if applied to version 1; gate behind version 2.
- **Confidence:** High for repo facts. Medium for the class: no docs sentence makes Return All mandatory.

### Area 4: execution contract

#### ARCH-06: `pairedItem` is missing on all 89 returned items

- **What n8n expects.** "You must include input and output item pairing information in the data you return."
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/base-files/programmatic-style-execute-method
  "As a node developer, you must ensure any items returned by your node support this."
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/item-linking
  Lint rule `@n8n/community-nodes/missing-paired-item` is error-level.
- **What the repo does.** 89 `returnData.push({ json: response })` calls, 0 occurrences of `pairedItem` (first at `Fireflyiii.node.ts:302`; `grep -c pairedItem` returns 0).
- **Gap.** 89 scanner errors, 72% of the total.
- **Runtime nuance.** Today the practical effect is nil. Every operation emits exactly one item per input item, and the engine auto-pairs when "number of input and output items match exactly" (`assignPairedItems`, `workflow-execute.ts:3310-3315` on n8n `master`). It becomes a real defect the moment list operations emit one item per record (ARCH-08) with more than one input item.
- **Recommendation.** Phase 0: add `pairedItem: { item: i }` at each push. After the router refactor: `this.helpers.constructExecutionMetaData(this.helpers.returnJsonArray(data), { itemData: { item: i } })` in one place.
- **Class:** Required (scanner and docs). **User impact:** none today; expression failures downstream once outputs are split. **Effort:** S. **Breaks saved workflows:** No.
- **Confidence:** High. Lint run locally; engine logic read in source.

#### ARCH-07: No `continueOnFail()` handling and no `NodeApiError` wrapping

- **What n8n expects.** The error-handling reference shows `try/catch` per item with `if (this.continueOnFail())` and `NodeApiError` / `NodeOperationError` carrying `itemIndex`.
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/error-handling
  Verification guidelines: "Ensure proper error handling and validation."
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines
- **What the repo does.** `Fireflyiii.node.ts` contains no `try` block and no `continueOnFail()` call (`grep -c` returns 0 for both). The single `NodeOperationError` (`:851`) has no `itemIndex`. `NodeApiError` is never used. `.eslintrc.js` disables `node-execute-block-missing-continue-on-fail`.
- **Gap and verified impact.** When a node throws and the user has chosen "Continue" or "Continue (using error output)", the engine substitutes the node's **input** items as its output. The handler's own comment reads: "If the node continues on error, its input data passes through to the next node" (`handleNodeExecutionError`, `workflow-execute.ts:2376-2440` on n8n `master`; the assignment is `nodeSuccessData = [executionData.data.main[0]]`). So with ten input items and a failure on item seven, the next node receives the ten input items on the regular output: none of the six successful results, no error item, and, as far as that file shows, nothing routed to the error output. When the node runs as an AI tool the engine returns `{ error: message }` to the agent (`:2429-2431`), so the quality of the message matters there too.
- **No current lint rule detects this.** `node-execute-block-missing-continue-on-fail` only fires when the body of `execute()` is a single `for` statement, which is not the case here. Compliance is judged by a human reviewer.
- **Recommendation.** One `try/catch` around the per-item dispatch in the router: on `continueOnFail()` push `{ json: { error: message }, pairedItem: { item: i } }`; otherwise rethrow as `NodeApiError(this.getNode(), error, { itemIndex: i })` for HTTP failures and `NodeOperationError(..., { itemIndex: i })` for validation. Map Firefly III validation responses (`message`, `errors`) into the error description.
- **Class:** Recommended; a reviewer may treat it as required under "Ensure proper error handling". **User impact:** high for batch workflows and agents. **Effort:** S once a router exists (one wrapper). **Breaks saved workflows:** No. It changes behaviour only for nodes whose "On Error" setting is not "Stop", and for those the present behaviour is not useful.
- **Confidence:** High for repo facts and the engine behaviour (source read). Medium for the class.

#### ARCH-08: List operations return the API envelope as a single item; no Simplify

- **What n8n expects.** "For operations that are supposed to return multiple items … make sure you return those items, instead of single object that has them."
  https://github.com/n8n-io/n8n-nodes-starter/blob/master/.agents/nodes.md
  "When an endpoint returns data with more than 10 fields, add the "Simplify" boolean parameter to return a simplified version of the output with max 10 fields." / "In the Simplify mode, it's often best to flatten nested fields".
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines
- **What the repo does.** Every operation pushes the raw response, for example `listAccounts` at `Fireflyiii.node.ts:471-480`. A list call therefore yields one n8n item shaped `{ data: [ … ], meta: { … }, links: { … } }`, and a single-record call yields `{ data: { type, id, attributes: { … } } }`. There is no `simplify` parameter and no use of `returnJsonArray`.
- **Gap.** Users need a Split Out node after every list call and must reach into `data.attributes` for every field. The UX rule on Simplify is not met.
- **Recommendation (version 2 only).** One output helper: lists become one item per element of `data`; `simplify: true` (default) flattens to `{ id, ...attributes }` and trims to the most useful fields; `simplify: false` returns the raw resource object. For transactions decide explicitly whether a split transaction yields one item per group or one per journal, and document it.
- **Class:** Required (UX review) for Simplify; Recommended for one item per record. **User impact:** high; this is the most visible everyday friction. **Effort:** M. **Breaks saved workflows:** Yes; gate behind version 2.
- **Confidence:** High for repo facts and quotes. Medium for how strictly reviewers apply the Simplify rule.

#### ARCH-09: Delete operations return three different shapes, none of them the documented one

- **What n8n expects.** "When deleting an item (like a record or a row), return an array with a single object: `{"deleted": true}`."
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines
- **What the repo does.**
  - Eight deletes push the HTTP response, which is empty for a 204: `Fireflyiii.node.ts:521`, `599`, `716`, `786`, `947`, `1027`, `1104`, `1173`.
  - Three deletes push `{ success: true }` with or without `id`: around `Fireflyiii.node.ts:1520`, `1609`, `1935`.
- **Gap.** Inconsistent and non-standard confirmation output.
- **Class:** Required (UX review). **User impact:** low to medium. **Effort:** S. **Breaks saved workflows:** Yes for workflows that read `success`; gate behind version 2.
- **Confidence:** High.

### Area 5: parameter UX

#### ARCH-10: Resource and operation names do not follow the naming rules

- **What n8n expects.** Operation `name`: "**Don't repeat the resource (if the resource selection is above)**". Vocabulary: Create, Create or Update, Delete, Get, Get Many, Update. `action`: sentence case, "**Omit articles**".
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines
  Lint: `operation-name-repeats-resource` (warning). Rule docs: "Keep `value` as it is: saved workflows store it, so changing it breaks them."
- **What the repo does.**
  - Resource names carry an "API" suffix and are plural: "About API", "Accounts API", "Rules & Groups API" and so on (`Fireflyiii.node.ts:137-216`).
  - Operation names repeat the resource and use "List": "List Accounts", "Create Account", "Get Account", "Update Account" (`actions/accounts/accounts.resource.ts:39-59`). 47 lint warnings.
  - `action` strings contain articles: "Create an account", "Get a single account" (`accounts.resource.ts:48`, `:54`).
  - Positive: every operation has an `action`; `noDataExpression` is set on the resource selector.
- **Recommendation.** Change display strings only: resources "Account", "Bill", "Budget"; operations "Create", "Delete", "Get", "Get Many", "Update"; actions "Get many accounts". Leave every `value` untouched. Split "Rules & Groups" into two resources only in version 2 (new values shown for `@version >= 2`).
- **Class:** Required (UX review); the lint part is warning-level. **User impact:** medium; also improves the auto-generated AI tool description. **Effort:** S. **Breaks saved workflows:** No.
- **Confidence:** High.

#### ARCH-11: IDs are free-text strings; no resource locator, `listSearch` or `loadOptions`

- **What n8n expects.** "Use a Resource Locator component whenever possible. This provides a much better UX for users." / "The default option for the Resource Locator Component should be `From list` (if available)."
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines
- **What the repo does.** 16 `*Id` parameter definitions, all `type: 'string'`, for example `accountId` (`actions/accounts/accounts.resource.ts:80-94`) and `transactionId` (`actions/transactions/transactions.resource.ts:102-124`). No `resourceLocator`, no `methods`. Type histogram for the whole node: 186 string, 44 number, 42 options, 41 collection, 13 boolean, 8 fixedCollection, 6 notice, 1 dateTime.
- **Gap.** Users must look up numeric IDs in the Firefly III UI and paste them. The same applies to source and destination accounts, budgets and categories inside transaction splits.
- **Recommendation.** Add `methods.listSearch` functions backed by Firefly III's autocomplete endpoints (`/api/v1/autocomplete/*`, `.claude/docs/firefly-iii-6.4.0-v1.yaml` lines 113, 205, 280, 355, 1091), which take a `query` and return small payloads. Offer modes `list` and `id`. Read values with `getNodeParameter(name, i, undefined, { extractValue: true })`.
- **Compatibility detail.** At runtime `extractValue` returns a non-object value unchanged (`packages/core/.../utils/extract-value.ts`, "Not an RLC value" branch), so a stored plain string still executes. How the editor renders a stored string in a parameter whose type changed in place was not verified. Use two definitions with the same `name` and disjoint `@version` conditions.
- **Class:** Required (UX review; wording is "whenever possible"). **User impact:** high. **Effort:** L in total; it can ship per resource. **Breaks saved workflows:** No when version-gated.
- **Confidence:** High for repo facts and quotes. Medium for the compatibility detail.

#### ARCH-12: Dates are free-text strings

- **What n8n expects.** "n8n uses ISO timestamp strings for dates and times. Make sure that any date or timestamp field you add supports all ISO 8601 formats."
  https://docs.n8n.io/connect/create-nodes/plan-your-node/node-ui-design
- **What the repo does.** One `dateTime` field in the node (`actions/transactions/createTransaction.fields.ts:22`). Other dates are strings with a format in the description, for example "Start date for the export (YYYY-MM-DD)" (`actions/general/general.resource.ts:433-445`). "YYYY-MM-DD" occurs 40 times under `actions/`.
- **Gap.** A value mapped from another node (for example `{{ $now }}` or an ISO timestamp from a trigger) is passed to Firefly III unchanged and can be rejected.
- **Recommendation.** Normalise in code: accept any ISO 8601 input and format to what the endpoint needs (`YYYY-MM-DD` for date filters). This is non-breaking because existing `YYYY-MM-DD` strings stay valid. Switching the field type to `dateTime` is optional and belongs in version 2.
- **Class:** Recommended. **User impact:** medium. **Effort:** M. **Breaks saved workflows:** No for normalisation.
- **Confidence:** High for repo facts. Medium for the failure mode (not tested against Firefly III).

#### ARCH-13: Node description fails error-level rules that the scanner sees and local lint hides

- **What n8n expects.** "If you need only one connector, use `inputs: [NodeConnectionTypes.Main]`."
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/base-files/standard-parameters
  "Sort list options alphabetically."
  https://docs.n8n.io/connect/create-nodes/plan-your-node/node-ui-design
  The scanner runs ESLint with `allowInlineConfig: false` (`packages/@n8n/scan-community-package/src/scanner.ts:497`), so `eslint-disable` comments in source are ignored.
- **What the repo does.**
  - `inputs: ['main']`, `outputs: ['main']` (`Fireflyiii.node.ts:112-113`): 2 errors, `node-connection-type-literal`.
  - 14 `eslint-disable` comments across `nodes/FireFlyIII` (for example `Fireflyiii.node.ts:1`). With them ignored the scanner reports 24 `node-param-options-type-unsorted-items`, 1 `node-param-collection-type-unsorted-items` (`actions/accounts/updateAccount.fields.ts:19`) and 1 `node-param-fixed-collection-type-unsorted-items` (`actions/recurrences/recurrences.resource.ts:421`).
  - `group: ['input']` (`Fireflyiii.node.ts:105`). The docs say `input`, `output`, `transform` "currently have no effect".
  - 3 `hint-max-length` warnings (`recurrences.resource.ts:290`, `:367`; `actions/rules/rulesAndGroups.resource.ts:183`).
  - Positive: `subtitle` (`Fireflyiii.node.ts:107`) is identical to the docs' example.
- **Gap.** 28 scanner errors, 26 of which the maintainers cannot see with their current lint setup.
- **Recommendation.** Use `NodeConnectionTypes.Main`. Sort the option lists and delete the disable comments. In the lint output only 1 of the 26 sorting findings carried an automatic fix, so expect to sort by hand; `node-connection-type-literal`, `node-usable-as-tool` and `codex-node-name` do carry fixes. Where a non-alphabetical order is intentional, there is no supported way to keep it under the scanner. Sorting changes display order only.
- **Class:** Required (scanner). **User impact:** none functionally. **Effort:** S. **Breaks saved workflows:** No.
- **Compatibility caveat.** `NodeConnectionTypes` is exported as a value in `n8n-workflow` 1.114.0 and 3.5.3. The oldest n8n release that exports it was not determined. State a minimum n8n version in the README.
- **Confidence:** High. Both lint modes were run; `allowInlineConfig: false` read in scanner source.

**Reviewed in this area, no change recommended**

- `fixedCollection` for transaction splits, recurrence repetitions and rule triggers/actions is the right component. `resourceMapper` fits schema-driven column mapping (tables, sheets) and would not help here.
- 98 snake_case parameter names (for example `amount_min`, `repeat_freq`). The starter says "Use camelCase for property names", but renaming is breaking and invisible to users. Leave existing names; use camelCase for new parameters.
- The top `notice` (`Fireflyiii.node.ts:122-128`) and the global `xTraceId` field (`:236-243`) add noise on every operation. Moving `xTraceId` into an "Options" collection is a version 2 tidy-up (Nice to have).
- Node-level `hints` are not used. An execution hint when Limit truncates a result would be a Nice to have.

### Area 6: credentials

#### ARCH-14: One OAuth2-only credential; add a Personal Access Token credential with optional custom headers

- **What n8n expects.**
  - "Always include the OAuth credential if available." / "API key and sensitive credentials should always be password fields."
    https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines
  - Several auth methods on one node are allowed. The rule `single-credential-per-node` permits them "when mutually exclusive `displayOptions.show` conditions on a single-value property let the user select only one credential". The starter's GithubIssues node does exactly this with an `authentication` parameter, an API-token credential with `authenticate` and `test`, and an OAuth2 credential with `extends = ['oAuth2Api']`. Its transport picks the credential type from the `authentication` parameter.
    https://github.com/n8n-io/n8n-nodes-starter
  - A custom `authenticate` function can merge a user-defined name/value header collection into every request.
    https://github.com/n8n-io/n8n-nodes-starter/blob/master/.agents/credentials.md
  - `credential-test-required` is error-level but exempts credentials that extend `oAuth2Api` (read in the rule source).
- **What Firefly III offers.** Personal Access Tokens, sent as `Authorization: Bearer <token>`, alongside OAuth2 clients. "Make sure you have a header `Accept: application/json`".
  https://docs.firefly-iii.org/how-to/firefly-iii/features/api/ (read from the `firefly-iii/docs` source; the site returned HTTP 403 to automated fetches)
- **What the repo does.** One required credential, hard-coded in three places: `Fireflyiii.node.ts:114-119`, `utils/ApiRequest.ts:27` and `:67`, `utils/ApiRequestV2.ts:23` and `:54`. The README tells users to "Create a new API token" and paste it (`README.md:51-56`), which the node cannot accept.
- **Gap.**
  - Issue #11 (per the brief): OAuth cannot work behind `remote_user_guard`. A token credential is the fix.
  - Issue #5 (per the brief): Cloudflare Access needs `CF-Access-Client-Id` and `CF-Access-Client-Secret` on every request. There is nowhere to put them.
  - Five closed issues were OAuth setup failures (per the brief). The README gives no OAuth setup steps and describes a different mechanism.
- **Recommendation.**
  1. New credential `fireflyiiiApi`: `baseUrl`, `accessToken` (password field), optional `headers` fixed collection. `authenticate` adds `Authorization: Bearer`, `Accept: application/json` and the custom headers. `test` requests `GET {{baseUrl}}/api/v1/about/user`.
  2. `authentication` options parameter on the node (`oAuth2` | `accessToken`) with `displayOptions` on both `credentials[]` entries. **The default must be `oAuth2`**, so saved nodes that lack the parameter keep resolving the existing credential.
  3. The transport chooses the credential type from that parameter and calls `httpRequestWithAuthentication`. Keep the credential name `fireflyiiiOAuth2Api` unchanged; saved workflows reference it.
  4. Rewrite the README authentication section for both methods.
- **Limit for issue #5 with OAuth2.** With the token credential, custom headers reach every API call and the credential test. With OAuth2, the node can add headers to API calls, but the token exchange and refresh are made by n8n itself against `accessTokenUrl` and offer no hook for extra headers, so Cloudflare Access would still block them. This is reasoned from the request-helper source and the generic OAuth2 credential's fields, not tested. Recommend the token credential as the supported route for proxied instances.
- **Could not inspect; the maintainers should check in the existing credential file:** `extends = ['oAuth2Api']`; class and `name` end in `OAuth2Api`; `documentationUrl` set (two related rules are disabled in `.eslintrc.js`); a credential icon (`cred-class-field-icon-missing` is error-level); every secret is a password field; whether `authUrl` and `accessTokenUrl` can be derived from `baseUrl` instead of typed by the user. n8n's base OAuth2 credential marks `clientSecret` as `required: true`, while Firefly III's docs say a non-confidential client "comes without a secret". Whether that combination works with the PKCE grant was not verified and is a plausible source of the setup failures.
- **Class:** Recommended. Not a verification requirement, but the largest user-reported gap. **User impact:** high. **Effort:** M. **Breaks saved workflows:** No, given the default above.
- **Confidence:** High for the n8n patterns (starter and rule sources read). Medium for the non-breaking claim (standard pattern, not executed here). Low for the OAuth2 plus Cloudflare limit. Issue content is taken from the brief.

### Area 7: AI and agent usability

#### ARCH-15: `usableAsTool` is not declared, and the node is expensive for an agent to use

- **What n8n expects.** Lint rule `@n8n/community-nodes/node-usable-as-tool` is error-level. The starter says to set `usableAsTool: true` unless the node "works heavily with **binary data**". n8n generates a "Tool" variant for every node with a truthy `usableAsTool` and adds `descriptionType` and `toolDescription` parameters (`packages/cli/src/tool-generation/ai-tools.ts` on n8n `master`).
  For tool nodes: "When an endpoint returns data with more than 10 fields, add the 'Output' option parameter with 3 modes" (Simplified, Raw, Selected fields).
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines
- **What the repo does.** No `usableAsTool` in the description (`Fireflyiii.node.ts:100-119`): 1 scanner error.
- **Gap beyond the flag.**
  - Outputs are full JSON:API envelopes (ARCH-08), which costs tokens and buries the useful fields.
  - No Return All (ARCH-05); an agent cannot page.
  - IDs must be known in advance (ARCH-11); an agent has to call a list operation first and parse an envelope.
  - Errors reach the agent as plain messages (ARCH-07).
  - Operation names repeat the resource (ARCH-10), which feeds the automatic tool description.
- **Recommendation.** Phase 0: `usableAsTool: true`. Version 2: the fixes above plus an `Output` parameter for the tool variant. Review parameter descriptions with an agent as the reader: state formats ("Date in YYYY-MM-DD"), units and allowed values.
- **Class:** Required (scanner) for the flag; Recommended for the rest. **User impact:** medium, growing. **Effort:** S for the flag, M for the rest (shared with other findings). **Breaks saved workflows:** No.
- **Confidence:** High for the rule and generation code. Medium for whether any instance setting still gates community nodes as tools: `N8N_COMMUNITY_PACKAGES_ALLOW_TOOL_USAGE`, which I remembered, appears neither in the current environment-variable docs nor in the community-packages config on `master`.

### Area 8: trigger node

#### ARCH-16: No trigger; Firefly III webhooks make one feasible

- **What n8n allows.** "You can include a trigger node for the same service alongside the main node. Build the trigger node in the programmatic style".
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines
  Lint rules `webhook-lifecycle-complete` and `trigger-node-conventions` are error-level. Reference implementation read: `packages/nodes-base/nodes/Autopilot/AutopilotTrigger.node.ts` (`group: ['trigger']`, `inputs: []`, `webhooks[]`, `webhookMethods.default.{checkExists, create, delete}`, `getWorkflowStaticData('node')`, `getNodeWebhookUrl('default')`).
- **What Firefly III offers.** `POST/GET/DELETE /api/v1/webhooks` (`.claude/docs/firefly-iii-6.4.0-v1.yaml:17026`, `:17167`). Trigger enum in 6.4.0 (`:24611-24625`): `ANY`, `STORE_TRANSACTION`, `UPDATE_TRANSACTION`, `DESTROY_TRANSACTION`, `STORE_BUDGET`, `UPDATE_BUDGET`, `DESTROY_BUDGET`, `STORE_UPDATE_BUDGET_LIMIT`. The target URL "Has to start with `https`". Firefly III generates the secret. Deliveries carry a `Signature` header (`t=<timestamp>,v1=<hash>`), an HMAC with SHA-3 256 over `timestamp + "." + raw body`.
  https://docs.firefly-iii.org/how-to/firefly-iii/features/webhooks/ (read from the `firefly-iii/docs` source)
- **What the repo does.** One action node; nothing under `nodes/` implements `webhook`, `trigger` or `poll`.
- **Design.** `FireflyiiiTrigger` in the same package:
  - Parameters: events (multi-select mapped to `triggers`), response payload type.
  - `create`: `POST /webhooks` with `url = getNodeWebhookUrl('default')`; store the returned `id` and `secret` in static data. `checkExists`: `GET /webhooks/{id}`. `delete`: `DELETE /webhooks/{id}`.
  - `webhook()`: verify `Signature` with `createHmac('sha3-256', secret)` from `node:crypto` over the raw request body; reject on mismatch; emit `content` plus `trigger`, `uuid`, `version`. `crypto` and `node:crypto` are on the allow-list of the Cloud `no-restricted-imports` rule.
  - Reuse the shared transport and both credential types.
- **Constraints to document.** n8n must be reachable from Firefly III over HTTPS. Webhooks must be enabled in the Firefly III configuration. `ANY` cannot be combined with other triggers. Check the trigger enum against the newest Firefly III spec before fixing the option list.
- **Class:** Nice to have (additive). **User impact:** high for event-driven use; today users must poll. **Effort:** M. **Breaks saved workflows:** No.
- **Confidence:** Medium. API and signature details come from the spec and the docs source; nothing was executed. Raw-body access in `webhook()` is from memory of other n8n triggers and was not re-verified.

### Area 9: binary data

#### ARCH-17: The only binary path uses legacy options, a hard-coded property and an empty `json`

- **What n8n expects.** "Don't use the terms "binary data" or "binary property" for this field. Instead, use a more descriptive name: **Input data field name** / **Output data field name**."
  https://docs.n8n.io/connect/create-nodes/plan-your-node/node-ui-design
  Request migration: `encoding: 'arraybuffer'` and `returnFullResponse` (see ARCH-04).
- **What the repo does.** Export (`Fireflyiii.node.ts:341-376`) requests with `{ encoding: null, resolveWithFullResponse: true }` (`:353`), takes the file name from `content-disposition`, calls `prepareBinaryData(response.body, fileName)` (`:369`) and pushes `{ json: {}, binary: { data } }` (`:371-376`) without `pairedItem`. Commented-out `console.log` lines remain at `:356-358`. No operation reads binary input.
- **Gap.** The output field name cannot be chosen; `json` carries no metadata; there is no upload path. The Firefly III attachment endpoints exist (`.claude/docs/firefly-iii-6.4.0-v1.yaml:5475`, `:5811`, `:5873`): create metadata, then `POST /attachments/{id}/upload` with a raw binary body.
- **Recommendation.**
  - Now: move export to the single transport with `encoding: 'arraybuffer'`, `returnFullResponse: true`; add `pairedItem`; put `fileName` and `mimeType` in `json`. Add an optional "Put Output File in Field" parameter with default `data` (additive, non-breaking).
  - Phase 3: `transport.apiRequestBinary()`; attachment upload using `this.helpers.assertBinaryData(i, field)` and `getBinaryDataBuffer(i, field)`; attachment download.
- **Class:** Recommended. **User impact:** low now, high once attachments are implemented. **Effort:** S now, M for attachments. **Breaks saved workflows:** No.
- **Confidence:** High for repo facts. Medium for the upload design (spec read, not executed).

### Area 10: tooling and distribution

#### ARCH-18: Pre-CLI toolchain

- **What n8n expects.** "All verified community node authors should use the `n8n-node` tool to create and check their package."
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines
  Current starter (`n8n-io/n8n-nodes-starter`, refreshed 2026-12-10 from `@n8n/node-cli@1.5.5`): scripts `n8n-node build | dev | lint | release | prerelease`; `"n8n": { "strict": true }`; `eslint.config.mjs` containing only `import { config } from '@n8n/node-cli/eslint'; export default config;`; devDependencies `@n8n/node-cli`, `eslint` 9.39.4, `prettier`, `release-it`, `typescript`; no `main`, no `engines`. `n8n-node cloud-support` ties n8n Cloud eligibility to `n8n.strict: true` plus the unmodified default ESLint config.
  https://docs.n8n.io/connect/create-nodes/build-your-node/using-the-n8n-node-tool
- **What the repo does.**
  - `package.json:26-32`: `tsc && gulp build:icons`, `eslint nodes credentials package.json`.
  - `package.json:46-55`: `eslint ^8.56.0`, `eslint-plugin-n8n-nodes-base ^1.16.1`, `gulp`, `@typescript-eslint/parser ^7`. No `@n8n/node-cli`.
  - `.eslintrc.js` (ESLint 8 format) disables six rules across package, credentials and nodes. `.eslintrc.prepublish.js`, `tslint.json`, `gulpfile.js`, an empty `index.js` referenced by `main` (`package.json:23`), and `README_TEMPLATE.md` are leftovers from an older starter.
  - `n8n-workflow` resolves to 1.114.0 in the lockfile (published 2025-10-21); npm `latest` is 3.5.3.
  - No tests, no `CHANGELOG.md`.
- **Gap.** The local lint runs a different, older rule set from the one n8n applies, which is why 123 errors are invisible to the maintainers. No strict mode, so no Cloud eligibility.
- **Recommendation.** Adopt `@n8n/node-cli` and the default flat config; set `n8n.strict: true`; delete the leftovers; raise the development copy of `n8n-workflow`; keep pnpm (the CLI detects the package manager from the lockfile). `n8n-node dev` needs Docker or Podman since n8n 3.0, or `--external-n8n` against the existing `n8n-dev` container.
- **Class:** Recommended (the docs say "should"); Required in practice for Cloud eligibility. **User impact:** indirect. **Effort:** M. **Breaks saved workflows:** No.
- **Confidence:** High.

#### ARCH-19: No CI and no provenance publish

- **What n8n expects.** "From May 1st 2026 you must publish **ALL** community nodes using a GitHub action and include a provenance statement".
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines
  "n8n won't accept verified nodes published directly from a local machine." Existing nodes: add the starter's `publish.yml` and use `@n8n/node-cli` 0.23.0 or later.
  https://docs.n8n.io/connect/create-nodes/deploy-your-node/submit-community-nodes
  The scanner treats provenance as a precondition: "Provenance is already mandatory for the scan to proceed" (`scanner.ts:281-282`). It then lints the attested GitHub source and the published tarball.
- **What the repo does.** No `.github/` directory, now or in history. `prepublishOnly` (`package.json:32`) builds and lints locally. Version 1.1.0 was committed on 2026-02-10, before the deadline.
- **Gap.** Any release from now on is expected to carry provenance, and a verification submission cannot be scanned without it.
- **Recommendation.** Add the starter's `ci.yml` (lint and build on pull requests) and `publish.yml` (tag-triggered, `permissions: id-token: write`, npm Trusted Publisher configured for the repository). The repo tags with a `v` prefix (`v1.1.0`); the starter's filter is `'*.*.*'`, so change it to `'v*.*.*'` or change the tag convention. Until the CLI is adopted, `npm publish --provenance` from the same workflow yields the attestation the scanner looks for.
- **Class:** Required (docs). **User impact:** blocks verification, and through ARCH-22 blocks default installation on n8n 3.x. **Effort:** S. **Breaks saved workflows:** No.
- **Confidence:** High for the requirement and the repo state. Whether the published 1.1.0 already carries provenance was not checked; with no workflow in history it is unlikely.

#### ARCH-20: `package.json` problems

- **What n8n expects.** Lint rule `no-forbidden-lifecycle-scripts` is error-level. "Confirm that the package author / maintainer matches between npm and the repository." Lint rule `require-homepage` (warning).
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines
- **What the repo does.**
  - `package.json:25`: `"preinstall": "npx only-allow pnpm"`: 1 scanner error. n8n installs community packages with `--ignore-scripts=true` (`packages/cli/src/modules/community-packages/community-packages.service.ts:1068`), so the script never runs for users. It only fails the lint.
  - `package.json:10-13`: author `JK` / `test@test.com`, a placeholder.
  - `package.json:9`: `"homepage": ""`.
  - `package.json:18-21`: `engines.node >= 18.10`. Current n8n requires newer Node (n8n 2.50.9 declares `>=24`); the starter declares no `engines`.
  - `package.json:23`: `main` points at an empty file.
- **Recommendation.** Remove `preinstall`. Set a real author name and contact email that match the npm maintainer. Set `homepage` to the repository README. Drop `engines` and `main`.
- **Class:** Required (scanner) for `preinstall`; Required (docs) for author consistency; Recommended for the rest. **User impact:** none. **Effort:** S. **Breaks saved workflows:** No.
- **Confidence:** High. The `valid-author` rule did not flag the placeholder email, so that point rests on the docs sentence, not on lint.

#### ARCH-21: README, codex, icon and licence file

- **What n8n expects.** "Include usage instructions, example workflows, and any necessary authentication details."
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines
  Codex `node`: "in the format `<package-name>.<node-name>`".
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/codex-files
  Icons: "To provide different icons for light and dark modes, use an object with `light` and `dark` properties."
  https://docs.n8n.io/connect/create-nodes/build-your-node/reference/base-files/standard-parameters
- **What the repo does.**
  - `README.md` (65 lines): no installation section, no compatibility statement, no example workflow, no OAuth2 setup steps. Lines 51-56 describe an API token. The licence link points at `LICENSE`, but the file is `LICENSE.md`.
  - `nodes/FireFlyIII/Fireflyiii.node.json:2`: `"node": "n8n-nodes-base.Fireflyiii"`. It should be `n8n-nodes-fireflyiii.fireflyiii`. Lint warning `codex-node-name`.
  - `Fireflyiii.node.ts:104`: a single SVG, no dark variant (warning `icon-prefer-themed-variants`). `nodes/FireFlyIII/fireflyiii.png` is 1363 x 2022, not square and not referenced.
  - `LICENSE.md:1`: "Copyright 2022 n8n".
- **Recommendation.** Rewrite the README around: installation, compatibility (minimum n8n version; the `N8N_UNVERIFIED_PACKAGES_ENABLED` note from ARCH-22), credentials (OAuth2 step by step; token), operations, one or two example workflows, version history. Fix the codex value. Add a dark icon variant and delete the PNG. Correct the copyright holder.
- **Class:** Required (docs) for the README; Recommended for the rest (warnings). **User impact:** medium; setup failures are the dominant issue type per the brief. **Effort:** S to M. **Breaks saved workflows:** No.
- **Confidence:** High.

#### ARCH-22: On n8n 3.x an unverified package is not installable and stops loading by default

- **What n8n says.** "n8n 3.0 is the stable release from n8n 3.4.1, released on November 26, 2026." / "**Unverified community packages off by default.** The default for `N8N_UNVERIFIED_PACKAGES_ENABLED` changes from `true` to `false`. After the upgrade, you can't install unverified community nodes from npm, and installed ones stop loading." / "**What to do:** Set `N8N_UNVERIFIED_PACKAGES_ENABLED=true` to keep installing unverified community nodes from npm, or move to verified community nodes".
  Source: https://github.com/n8n-io/n8n-docs/blob/main/docs/changelog/v30-breaking-changes.md (the rendered URL was not confirmed).
  Confirmed in code: `unverifiedEnabled: boolean = false` (`packages/cli/src/modules/community-packages/community-packages.config.ts:24-25` on n8n `master`), enforced in `checkInstallPermissions` ("Installation of unverified community packages is forbidden!", `community-packages.service.ts:524-527`).
- **What the repo does.** Nothing in the README mentions this. The package cannot become verified in its present state (section 2).
- **Gap.** Existing self-hosted users who upgrade to n8n 3.x lose the node until they set the variable. New users on default 3.x settings cannot install it. n8n Cloud users can only use verified nodes.
- **Recommendation.** Immediately: add the environment-variable note to the README. Strategically: treat verification as the goal that orders the rest of this report.
- **Class:** Not a rule; it is the reason the Required items are urgent. **User impact:** very high. **Effort:** S for the note. **Breaks saved workflows:** n8n's change does; nothing the package does.
- **Confidence:** High for the n8n behaviour (docs and source agree). Whether this package is currently listed as verified was not checked; given the scanner result it is assumed not to be.

---

## 4. Recommended target architecture

```
nodes/FireFlyIII/
  Fireflyiii.node.ts            description shell: name 'fireflyiii', version [1, 2],
                                usableAsTool, NodeConnectionTypes, authentication selector,
                                two credentials, methods, execute -> router
  FireflyiiiTrigger.node.ts     programmatic webhook trigger (Phase 3)
  Fireflyiii.node.json          codex, node = n8n-nodes-fireflyiii.fireflyiii
  fireflyiii.svg, fireflyiii.dark.svg
  actions/
    router.ts                   per-item loop, try/catch, continueOnFail, error wrapping,
                                dispatch table [resource][operation]
    common.descriptions.ts      returnAll/limit, simplify, ID field factory (string for v1,
                                resourceLocator for v2), date-range fields
    account/                    one folder per resource (existing option values unchanged)
      account.resource.ts       operation selector + operation descriptions
      getAll.operation.ts       exports description and execute(this, itemIndex)
      get.operation.ts, create.operation.ts, update.operation.ts, delete.operation.ts
    bill/ budget/ category/ transaction/ ...
  methods/
    listSearch.ts               searchAccounts, searchBudgets, ... (autocomplete endpoints)
    loadOptions.ts              currencies and other short lists
  transport/
    index.ts                    apiRequest, apiRequestAllItems, apiRequestBinary;
                                credential type from the authentication parameter;
                                httpRequestWithAuthentication only
  helpers/
    output.ts                   toItems, simplify, deleted; the only place that reads typeVersion
    dates.ts                    ISO 8601 -> YYYY-MM-DD
credentials/
  FireflyiiiOAuth2Api.credentials.ts   existing name kept
  FireflyiiiApi.credentials.ts         token + optional custom headers; authenticate + test
.github/workflows/ci.yml, publish.yml
eslint.config.mjs               default from @n8n/node-cli, unmodified
```

Invariants that keep saved workflows working:

- Node `name` stays `fireflyiii`; credential name stays `fireflyiiiOAuth2Api`.
- Every existing resource value, operation value and parameter name stays valid for `typeVersion` 1.
- The `authentication` parameter defaults to OAuth2.
- Behavioural differences between versions live in `helpers/output.ts` and in `@version`-gated property pairs, nowhere else.

---

## 5. Phased migration path

### Phase 0: non-breaking fixes on 1.x

1. Publish path: `publish.yml` with provenance (ARCH-19). Pulled forward from tooling because the 2026-05-01 rule applies to every release, including this one.
2. Authentication: token credential, `authentication` selector, custom headers, README authentication section and the n8n 3.x note (ARCH-14, ARCH-21, ARCH-22).
3. Execution contract: `pairedItem` at all 89 sites; one `try/catch` with `continueOnFail` and `NodeApiError` around the loop body (ARCH-06, ARCH-07).
4. Request layer: one transport on `httpRequestWithAuthentication`; remove `returnFullResponse: true` at `ApiRequest.ts:58` in the same commit; delete `ApiRequestV2.ts`; export uses `encoding: 'arraybuffer'` (ARCH-04, ARCH-17).
5. Description: `usableAsTool: true`, `NodeConnectionTypes.Main`, sorted options with the inline disables removed, display-name corrections, codex, shortened hints (ARCH-10, ARCH-13, ARCH-15, ARCH-21).
6. Package: remove `preinstall`, fix author and homepage, licence file (ARCH-20, ARCH-21).

Exit test: `npx @n8n/scan-community-package .` in the repo after a build. The scanner's README documents this local mode; it skips only the provenance and attested-source checks.

### Phase 1: tooling

1. Adopt `@n8n/node-cli`, the default `eslint.config.mjs`, `n8n.strict: true`; remove `.eslintrc*`, `tslint.json`, `gulpfile.js`, `index.js`, `README_TEMPLATE.md` (ARCH-18).
2. `ci.yml` blocking on lint and build; switch `publish.yml` to `n8n-node release`; start `CHANGELOG.md` (ARCH-19).
3. Request-snapshot tests: stub the single transport and record `{ method, url, qs, body }` per operation from fixture parameters. This is the safety net for Phase 2.

### Phase 2: node version 2

1. Internal restructure into router, per-operation files and `methods/` with no behaviour change, verified by the snapshots (ARCH-02). Ship as a 1.x release.
2. `version: [1, 2]` and the output helper: one item per record, Simplify, `{ deleted: true }` (ARCH-03, ARCH-08, ARCH-09).
3. Return All + Limit with `apiRequestAllItems` (ARCH-05).
4. Resource locators with `listSearch`, resource by resource; later ones can ship as 2.1, 2.2 (ARCH-11).
5. Date normalisation (ARCH-12).
6. Submit for verification through the Creator Portal ("Reviews can take up to four weeks").

### Phase 3: new capabilities

1. `FireflyiiiTrigger` (ARCH-16).
2. Attachments with binary upload and download (ARCH-17).
3. Tool-variant `Output` parameter (ARCH-15).
4. Remaining resources, as prioritised by the API-coverage analysis.

### Why this order

- **Phase 0 before Phase 1.** The problems users report (authentication) and the scanner errors are code problems that the present build can ship. Landing the new toolchain on a codebase that already passes its lint lets CI block from its first run and keeps pipeline risk separate from code risk. The one exception is the provenance workflow, because the rule already applies.
- **Phase 1 before Phase 2.** Version 2 touches the output of every operation and is the riskiest change in the plan. It needs blocking lint, a reproducible release and the request snapshots first. The node has no tests today, and version 1 behaviour must be provably unchanged by the restructure.
- **Phase 2 before Phase 3.** New operations should be written once in the version 2 conventions (transport, locators, Return All, Simplify), not written in the old style and migrated. The trigger needs the shared transport and the token credential. Verification is judged on the default (latest) version, so the UX corrections must precede submission.
- **Verification at the end of Phase 2, not Phase 3.** n8n 3.x makes verification the gate to default installability (ARCH-22). The trigger and new resources do not affect whether the existing node qualifies.

---

## 6. What could not be verified, and where live sources overrode memory

### 6.1 Not verified

1. Contents of the credential file (access-restricted; see 1.2).
2. npm provenance status, maintainer metadata and the published tarball of this package (registry not queried).
3. The GitHub issues themselves; numbers and content come from the brief.
4. Whether another verified community node for Firefly III exists.
5. The real `npx @n8n/scan-community-package` output. The replica used plugin 1.5.1; credential rules and the compiled-tarball leg were not replicated.
6. Whether n8n reviewers accept a programmatic CRUD node, and how strictly they apply "whenever possible" (resource locator) and the Simplify rule.
7. Editor behaviour when a stored string value meets a `resourceLocator` definition of the same name.
8. Any behaviour against a live Firefly III or n8n instance, including the `returnFullResponse` trap in ARCH-04 (derived from source).
9. Whether Firefly III's OAuth server accepts PKCE with or without a client secret, and how n8n's required `clientSecret` interacts with that.
10. Whether n8n's OAuth2 token exchange can carry custom headers (ARCH-14); the "cannot" is reasoned from source, not tested.
11. The oldest n8n release that exports `NodeConnectionTypes` as a value, and whether the 2.x SDK has feature-based versioning.
12. The rendered public URL of the n8n 3.0 breaking-changes page; the GitHub source is cited instead.
13. Raw-body access in a trigger's `webhook()` method (from memory of other n8n triggers).
14. `docs.firefly-iii.org` returned HTTP 403 to automated fetches; Firefly III statements come from the `firefly-iii/docs` repository source.

### 6.2 Live source differed from what I remembered

| Remembered | Live source on 2026-12-10 |
|---|---|
| Node docs under `docs.n8n.io/integrations/creating-nodes/...` | Moved to `docs.n8n.io/connect/create-nodes/...` |
| Declarative and programmatic as equal choices | Declarative is "the default for new nodes"; programmatic is "the exception" |
| Local `npm publish` acceptable | GitHub Actions with provenance required since 2026-05-01 |
| Unverified community packages installable by default | Off by default since n8n 3.0 |
| Community lint is `eslint-plugin-n8n-nodes-base` with `.eslintrc.js` | `@n8n/node-cli` with `@n8n/eslint-plugin-community-nodes`, ESLint 9 flat config; scanner ignores inline disables |
| A separate environment variable gates community nodes as AI tools | Not present in the current config or docs table |
| `group: ['transform']` affects the node | `input`, `output`, `transform` "currently have no effect" |
| `n8n` is installable from npm at the latest version | n8n 3.x is not published as a runnable npm package; npm `latest` is 2.50.9 |
| Full versioning and declarative never combine | The docs still say so; n8n's own HighLevel node combines them |

---

## Appendix A: lint evidence

Harness (scratch only; the repo was not touched):

- Tool directory: `<scratch>/fable-lint/tool/` (`@n8n/node-cli@1.5.5`, ESLint 9.39.4, TypeScript 5.9.3, `n8n-workflow` 3.5.3, installed with `--ignore-scripts`).
- Linted copy: `<scratch>/fable-lint/pkg/` (`nodes/`, `package.json`, `tsconfig.json`; `credentials/` deliberately absent).
- Raw results: `<scratch>/fable-lint/fable-eslint-result.json` and `<scratch>/fable-lint/fable-scan-result.json`.

Scanner-equivalent run (inline config disabled): 124 errors, 53 warnings.

| Count | Rule | First location | Finding |
|---|---|---|---|
| 89 | `@n8n/community-nodes/missing-paired-item` | `nodes/FireFlyIII/Fireflyiii.node.ts:302` | ARCH-06 |
| 24 | `n8n-nodes-base/node-param-options-type-unsorted-items` | `nodes/FireFlyIII/Fireflyiii.node.ts:134` | ARCH-13 |
| 4 | `@n8n/community-nodes/no-deprecated-workflow-functions` | `nodes/FireFlyIII/utils/ApiRequest.ts:67` | ARCH-04 |
| 2 | `@n8n/community-nodes/node-connection-type-literal` | `nodes/FireFlyIII/Fireflyiii.node.ts:112` | ARCH-13 |
| 1 | `@n8n/community-nodes/node-usable-as-tool` | `nodes/FireFlyIII/Fireflyiii.node.ts:100` | ARCH-15 |
| 1 | `n8n-nodes-base/node-param-collection-type-unsorted-items` | `nodes/FireFlyIII/actions/accounts/updateAccount.fields.ts:19` | ARCH-13 |
| 1 | `n8n-nodes-base/node-param-fixed-collection-type-unsorted-items` | `nodes/FireFlyIII/actions/recurrences/recurrences.resource.ts:421` | ARCH-13 |
| 1 | `@n8n/community-nodes/no-forbidden-lifecycle-scripts` | `package.json:25` | ARCH-20 |
| 1 | `@n8n/community-nodes/no-credential-reuse` | `nodes/FireFlyIII/Fireflyiii.node.ts:116` | Harness artifact, not counted |

Warnings in both runs: 47 `operation-name-repeats-resource`, 3 `hint-max-length`, 1 `codex-node-name`, 1 `icon-prefer-themed-variants`, 1 `require-homepage`.

Developer run (`n8n-node lint` equivalent, inline disables honoured): 108 errors. It hides 25 of the 26 sorting errors and adds 7 `@typescript-eslint/no-explicit-any` (`Fireflyiii.node.ts:1724`, `1737`, `1810`, `1825`; `ApiRequest.ts:26`; `ApiRequestV2.ts:17`, `21`) and 2 `@typescript-eslint/no-unused-vars` (`ApiRequest.ts:42`, `ApiRequestV2.ts:36`). These are not in the scanner config but will fail `n8n-node lint` in CI.

Rules that passed: `resource-operation-pattern`, `require-node-api-error` (there are no catch blocks to check), `valid-node-categories`, `n8n-object-validation`, `valid-peer-dependencies`, `no-runtime-dependencies`, package name and keyword rules.

## Appendix B: sources (all fetched 2026-12-10)

| Source | Version or commit |
|---|---|
| `n8n-io/n8n-docs` | `main` at `1646ebd0` |
| `n8n-io/n8n-nodes-starter` | `master` at `2bb8d4cd` ("Refresh scaffold from @n8n/node-cli@1.5.5") |
| `n8n-io/n8n` | `master` at `18088e0d`; `workflow-execute.ts`, `community-packages.service.ts` and the HighLevel node were fetched later the same day from `master` |
| `firefly-iii/docs` | `main` at `041ec689` |
| n8n releases | `n8n@3.5.6` stable, `3.6.1` prerelease; `2.50.9` and `1.123.106` maintained |
| npm | `n8n-workflow` 3.5.3 (installed in the repo: 1.114.0); `@n8n/node-cli` 1.5.5; `@n8n/eslint-plugin-community-nodes` 1.6.1 (1.5.1 bundled in the CLI); `eslint-plugin-n8n-nodes-base` 2.0.0; `@n8n/scan-community-package` 1.6.1 |

Documentation pages cited:

- https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines
- https://docs.n8n.io/connect/create-nodes/deploy-your-node/submit-community-nodes
- https://docs.n8n.io/connect/create-nodes/plan-your-node/choose-a-node-building-style
- https://docs.n8n.io/connect/create-nodes/plan-your-node/choose-node-file-structure
- https://docs.n8n.io/connect/create-nodes/plan-your-node/node-ui-design
- https://docs.n8n.io/connect/create-nodes/build-your-node/reference/versioning
- https://docs.n8n.io/connect/create-nodes/build-your-node/reference/http-request-helpers
- https://docs.n8n.io/connect/create-nodes/build-your-node/reference/error-handling
- https://docs.n8n.io/connect/create-nodes/build-your-node/reference/item-linking
- https://docs.n8n.io/connect/create-nodes/build-your-node/reference/ux-guidelines
- https://docs.n8n.io/connect/create-nodes/build-your-node/reference/codex-files
- https://docs.n8n.io/connect/create-nodes/build-your-node/reference/base-files/standard-parameters
- https://docs.n8n.io/connect/create-nodes/build-your-node/reference/base-files/programmatic-style-execute-method
- https://docs.n8n.io/connect/create-nodes/build-your-node/using-the-n8n-node-tool
- https://github.com/n8n-io/n8n-docs/blob/main/docs/changelog/v30-breaking-changes.md
- https://github.com/n8n-io/n8n-nodes-starter (including `.agents/*.md` and `.github/workflows/*.yml`)
- https://github.com/n8n-io/n8n/tree/master/packages/%40n8n/eslint-plugin-community-nodes
- https://github.com/n8n-io/n8n/tree/master/packages/%40n8n/scan-community-package
- https://github.com/n8n-io/n8n/tree/master/packages/%40n8n/node-cli
- https://github.com/n8n-io/n8n/blob/master/packages/core/src/execution-engine/workflow-execute.ts
- https://github.com/n8n-io/n8n/tree/master/packages/core/src/execution-engine/node-execution-context/utils/request-helpers
- https://github.com/n8n-io/n8n/tree/master/packages/nodes-base/nodes/Airtable
- https://github.com/n8n-io/n8n/tree/master/packages/nodes-base/nodes/HighLevel
- https://docs.firefly-iii.org/how-to/firefly-iii/features/api/
- https://docs.firefly-iii.org/how-to/firefly-iii/features/webhooks/
