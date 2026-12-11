# Adversarial Verification Report: n8n Architecture Audit (`n8n-nodes-fireflyiii`)

- **Date:** 2026-12-10
- **Target report reviewed:** `<scratch>/fable-n8n-architecture.md`
- **Primary sources verified against:**
  - `n8n-io/n8n` `master` @ `c2104e0ed3` (plus release tags `n8n@1.123.106`, `n8n@2.50.9`, `n8n@3.0.0`, `n8n@3.1.0`–`n8n@3.5.6`)
  - `n8n-io/n8n-docs` `main` @ `1646ebd08e`
  - `n8n-io/n8n-nodes-starter` `master` @ `2bb8d4cdba`
  - npm registry (`registry.npmjs.org`, `api.npmjs.org`), live `@n8n/scan-community-package@1.6.1`, `@n8n/eslint-plugin-community-nodes@1.6.1`, `@n8n/node-cli@1.5.5` (bundling plugin `1.5.1`), `eslint-plugin-n8n-nodes-base@2.0.0`
  - n8n vetted community-node index (`https://api.n8n.io/api/community-nodes`) and blocklist API (`https://api.n8n.io/api/package`)
- **Constraints respected:** Repository `<repo>` left clean at HEAD `12ba259`; nothing under `credentials/` was read by any route; all scratch work isolated under `r2-gemini-*` in the reports scratchpad. *(Operational note: an initial `npm --prefix ... init -y` call in npm 11 ignored `--prefix` and touched `package.json` in CWD; it was immediately detected via `git status`, verified that the scratch copy predated it, and restored with `git checkout -- package.json`.)*

---

## Summary Verdict Table

| ID | Verdict | One-line summary |
|---|---|---|
| N1 | **PARTIAL** | Default flipped to `false` in `n8n@3.0.0` (stable from `3.4.1`, 2026-11-26) and docs claim installed unverified nodes stop loading, **but the actual loader (`CommunityPackagesModule.nodeLoaders`) does NOT check `unverifiedEnabled`** — on-disk packages keep loading; only installs/updates/reinstalls/env-managed boots are blocked. |
| N2 | **PARTIAL** | Mandatory provenance from 2026-05-01 and the scanner gate apply to **verification candidates / Creator Portal submissions**, not to unverified installs when `N8N_UNVERIFIED_PACKAGES_ENABLED=true` (n8n's installer never checks provenance). |
| N3 | **CONFIRMED** | `@n8n/scan-community-package` runs ESLint with `allowInlineConfig: false` (`scanner.ts:493`) and enforces all listed `@n8n/community-nodes` and `n8n-nodes-base` unsorted-items rules at `error` level. |
| N4 | **CONFIRMED** | `requestWithAuthentication` is `@deprecated`; `httpRequestWithAuthentication` returns `{ body, headers, statusCode, statusMessage }` for `returnFullResponse: true`, while `legacy-request.ts` never reads `returnFullResponse` and only honours `resolveWithFullResponse`. |
| N5 | **CONFIRMED** | When `execute()` throws with `onError: 'continueRegularOutput'` or `'continueErrorOutput'`, `handleNodeExecutionError()` sets `nodeSuccessData = [executionData.data.main[0]]` (input items on output 0) and bypasses `handleNodeErrorOutput()`, routing nothing to the error output (except AI tool executions, which return `{ error }`). |
| N6 | **PARTIAL** | Light versioning (`version: [1, 2]`, `@version`, `typeVersion`), saved-workflow retention, and the docs' ban on declarative + full versioning are confirmed — **but omit `defaultVersion` on light-versioned array nodes**: it is unnecessary and triggers a bug in `injectCustomApiCallOptions()` (`defaultVersion === version` is `false` for arrays). |
| N7 | **CONFIRMED** | `authentication` + `displayOptions` on `credentials[]` is the starter pattern; `Workflow` constructor and `getActiveCredentialTypes()` hydrate missing parameters with their `default`; n8n provides a community credential no hook to add custom headers to OAuth2 token exchange/refresh requests. |
| N8 | **CONFIRMED** | `usableAsTool: true` enables synthetic AI tool generation; `N8N_COMMUNITY_PACKAGES_ALLOW_TOOL_USAGE` does not exist in `n8n` (`1.123.106`, `2.50.9`, `3.5.6`, `master`) or `n8n-docs`, and no dedicated env var gates community nodes as tools. |
| N9 | **PARTIAL** | n8n-managed installs pass `--ignore-scripts=true` (`community-packages.service.ts:1068`), **but manual installs** (`cd ~/.n8n/nodes && npm i ...` per `manual-installation.md`) do **not**, so `preinstall: "npx only-allow pnpm"` actively breaks manual npm installs. |
| N10 | **CONFIRMED** | Every quoted UX requirement ("must conform", Resource Locator "whenever possible", Simplify >10 fields, delete `{"deleted": true}`, don't repeat resource in operation name, "Get Many") matches `ux-guidelines.md` verbatim. |
| N11 | **PARTIAL** | No runtime deps, `n8n-node` tool ("should"), author/maintainer match, and trigger node for same service are in `verification-guidelines.md` — **but `n8n.strict: true` is NOT in verification docs or the scanner**; it is only a local `@n8n/node-cli` guard (`cloud-support` / `lint`). |
| N12 | **CONFIRMED** | `webhook()` reads the raw `Buffer` via `this.getRequestObject().rawBody`; `node:crypto` (and `crypto`) are explicitly allow-listed in `no-restricted-imports.ts`; `crypto.createHmac('sha3-256', ...)` works on all Node versions current n8n runs on (`>=22.16` / `>=24` / `>=26`). |
| N13 | **PARTIAL** | Error counts reproduce identically (**123** real errors + 1 `no-credential-reuse` harness artifact across both plugin 1.5.1 and live scanner 1.6.1), **but live `@n8n/scan-community-package@1.6.1` reports 54 warnings (not 53)** due to a new warning (`non-required-fields-in-collection` on `xTraceId`). |

---

## Detailed Verification (N1–N13)

### N1 — `N8N_UNVERIFIED_PACKAGES_ENABLED` default in n8n 3.0, loader behaviour, manual installs, self-hosted, Cloud
- **Verdict:** `PARTIAL`
- **Primary sources:**
  - `n8n-io/n8n-docs` `docs/changelog/v30-breaking-changes.md:36,308-309` @ `1646ebd08e`
  - `n8n-io/n8n-docs` `docs/integrations/community-nodes/installation-and-management/README.md:20-24` @ `1646ebd08e`
  - `n8n-io/n8n-docs` `docs/integrations/community-nodes/installation-and-management/manual-installation.md:25-44` @ `1646ebd08e`
  - `n8n-io/n8n` `packages/cli/src/modules/community-packages/community-packages.config.ts:23-25` @ `n8n@2.50.9`, `n8n@3.0.0`, `n8n@3.4.1`, `n8n@3.5.6`, `c2104e0ed3` (changed in PR #37084, commit `ca4620d7e7`)
  - `n8n-io/n8n` `packages/cli/src/modules/breaking-changes/rules/v3/unverified-packages.rule.ts:42-44` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/modules/community-packages/community-packages.module.ts:35-45` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/core/src/nodes-loader/scan-directory-for-packages.ts:15-67` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/load-nodes-and-credentials.ts:118-135,366-378` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/modules/community-packages/community-packages.service.ts:391-442,524-528` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/modules/community-packages/community-packages.lifecycle.service.ts:79-111` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/instance-settings-loader/loaders/community-packages.instance-settings-loader.ts:152-157` @ `c2104e0ed3`
- **Direct quotes:**
  - `v30-breaking-changes.md:36`: `"n8n 3.0 is the stable release from n8n 3.4.1, released on November 26, 2026. Earlier 3.x versions were beta releases."`
  - `v30-breaking-changes.md:308`: `"The default for N8N_UNVERIFIED_PACKAGES_ENABLED changes from true to false. After the upgrade, you can't install unverified community nodes from npm, and installed ones stop loading."`
  - `community-packages.module.ts:35-44`:
    ```ts
    async nodeLoaders() {
        const { CommunityPackagesConfig } = await import('./community-packages.config.js');
        if (Container.get(CommunityPackagesConfig).preventLoading) return [];
        const dir = path.join(Container.get(InstanceSettings).nodesDownloadDir, 'node_modules');
        ...
        return await scanDirectoryForPackages(dir, { excludeNodes: nodes.exclude, includeNodes: nodes.include });
    }
    ```
  - `community-packages.service.ts:524-527`:
    ```ts
    private checkInstallPermissions(checksumProvided: boolean) {
        if (!this.config.unverifiedEnabled && !checksumProvided) {
            throw new UnexpectedError('Installation of unverified community packages is forbidden!');
        }
    }
    ```
  - `installation-and-management/README.md:23`: `"Unverified community nodes aren't available on n8n cloud and require self-hosting n8n."`
- **Detailed findings (a)–(e):**
  - **(a) First version & stable line:** `n8n@2.50.9` still has `unverifiedEnabled: boolean = true`. `n8n@3.0.0` (prerelease, published `2026-10-27`) is the first release with `unverifiedEnabled: boolean = false`. The 3.x stable line began with `n8n@3.4.1` (`2026-11-26`, `prerelease: false`).
  - **(b) Load time vs install time (docs vs code mismatch):** Although `v30-breaking-changes.md`, the v3 migration rule (`unverified-packages.rule.ts:43`), and the JSDoc on `community-packages.config.ts:23` all state that installed unverified packages stop loading, **the actual startup loader does NOT enforce `unverifiedEnabled`**. `CommunityPackagesModule.nodeLoaders()` checks only `preventLoading` (`N8N_COMMUNITY_PACKAGES_PREVENT_LOADING`), then `scanDirectoryForPackages()` loads every `n8n-nodes-*` / `@*/n8n-nodes-*` directory in `nodesDownloadDir/node_modules` whose `n8nNodesApiVersion` is compatible, and `LoadNodesAndCredentials.init()` calls `loader.loadAll()` on each without checking `unverifiedEnabled` or the vetted list. A repo-wide search of `n8n-io/n8n` confirms `unverifiedEnabled` is ONLY checked on: (1) install/update/reinstall in `checkInstallPermissions()` (including `checkForMissingPackages()` when `N8N_REINSTALL_MISSING_PACKAGES=true` and `~/.n8n/nodes` was wiped on upgrade); (2) UI/Public API/MCP install & update in `CommunityPackagesLifecycleService.resolveVetted()`; (3) `npm outdated` checks in `listInstalledPackages()`; and (4) `N8N_COMMUNITY_PACKAGES_MANAGED_BY_ENV=true` boot reconciliation without an explicit `checksum`.
  - **(c) Manual installations:**
    - Custom extensions (`~/.n8n/custom` and `N8N_CUSTOM_EXTENSIONS`) are loaded via `LoadNodesAndCredentials.loadNodesFromCustomDirectories()` (`CustomDirectoryLoader`) — completely unaffected by `N8N_UNVERIFIED_PACKAGES_ENABLED` (or even `N8N_COMMUNITY_PACKAGES_ENABLED` / `N8N_COMMUNITY_PACKAGES_PREVENT_LOADING`).
    - Manual `npm install` inside `~/.n8n/nodes` writes directly into `nodesDownloadDir/node_modules`, bypassing `checkInstallPermissions()`, and is loaded on restart by `CommunityPackagesModule.nodeLoaders()` regardless of `N8N_UNVERIFIED_PACKAGES_ENABLED` (subject only to `N8N_COMMUNITY_PACKAGES_PREVENT_LOADING` and `N8N_DISABLED_MODULES`).
  - **(d) Self-hosted setting:** Set `N8N_UNVERIFIED_PACKAGES_ENABLED=true` (with default `N8N_COMMUNITY_PACKAGES_ENABLED=true`) to install, update, or reinstall unverified packages via UI/API/reinstall-missing, and to protect against n8n later tightening the loader to match its docs. Under `N8N_COMMUNITY_PACKAGES_MANAGED_BY_ENV=true`, pinning an explicit `version` + `checksum` in `N8N_COMMUNITY_PACKAGES` also passes even when `N8N_UNVERIFIED_PACKAGES_ENABLED=false`.
  - **(e) n8n Cloud:** Unverified community nodes are never available on n8n Cloud; only verified community nodes can be installed (controlled via Instance settings in the n8n Cloud console).
- **Correction / recommended wording:**
  > "n8n 3.0 (`n8n@3.0.0`, stable from `n8n@3.4.1` on 2026-11-26) changed the default of `N8N_UNVERIFIED_PACKAGES_ENABLED` from `true` to `false`. While n8n's breaking-changes docs warn that already-installed unverified packages stop loading, in n8n 3.5.6/`master` the startup loader (`CommunityPackagesModule.nodeLoaders`) still loads packages already on disk in `~/.n8n/nodes/node_modules` (as well as `N8N_CUSTOM_EXTENSIONS` and manual `npm install`s in `~/.n8n/nodes`). What actually breaks immediately on default 3.x is installing, updating, reinstalling missing packages (`N8N_REINSTALL_MISSING_PACKAGES=true` on ephemeral containers), or env-managed boot without a pinned checksum — and n8n may enforce load-time blocking in a future patch to match its docs. Self-hosted users should set `N8N_UNVERIFIED_PACKAGES_ENABLED=true` until the package is verified; n8n Cloud users can only install verified packages."

---

### N2 — 2026-05-01 GitHub Actions + npm provenance requirement
- **Verdict:** `PARTIAL`
- **Primary sources:**
  - `n8n-io/n8n-docs` `docs/connect/create-nodes/build-your-node/reference/verification-guidelines.md:19,26` @ `1646ebd08e`
  - `n8n-io/n8n-docs` `docs/reusable-content/.gitbook/includes/integrations/submit-community-node.md:21,26-29,65-68` @ `1646ebd08e`
  - `n8n-io/n8n` `packages/@n8n/scan-community-package/src/scanner.ts:611,704-718` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/@n8n/scan-community-package/src/provenance.ts:1,24-48` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/modules/community-packages/community-packages.service.ts:243-260,530-549,1018-1073` @ `c2104e0ed3`
- **Direct quotes:**
  - `verification-guidelines.md:26`: `"From May 1st 2026 you must publish **ALL** community nodes using a GitHub action and include a provenance statement"` (under page banner: `"Follow these guidelines while building your node if you want to submit it for verification by n8n."`)
  - `submit-community-node.md:28`: `"From May 1st 2026, nodes submitted for verification must be published using GitHub Actions with a provenance statement. n8n won't accept verified nodes published directly from a local machine."`
  - `provenance.ts:36-41`: `"Package was not published with npm provenance."` (and `scanner.ts:710-717` aborts with `passed: false, check: CHECKS.PROVENANCE` before fetching source or running ESLint).
- **Verification details:**
  - **Verification candidates only:** `submit-community-node.md` explicitly scopes this to nodes submitted for verification through the Creator Portal. `@n8n/scan-community-package` refuses to proceed on npm-registry scans without SLSA v1 provenance (`https://slsa.dev/provenance/v1`), though local directory scans (`npx @n8n/scan-community-package .`) skip provenance (`LOCAL_SKIPPED_CHECKS`).
  - **Unverified packages without provenance when `N8N_UNVERIFIED_PACKAGES_ENABLED=true`:** `CommunityPackagesService.runRegistryChecks()` and `downloadPackage()` **never inspect npm provenance or attestations** — they check only `checkInstallPermissions()`, the blocklist (`POST https://api.n8n.io/api/package`), optional `checksum` (when vetted/pinned), and version existence. An unverified package published locally without provenance installs and runs normally when `N8N_UNVERIFIED_PACKAGES_ENABLED=true`.
- **Correction / recommended wording:**
  > "Since 2026-05-01, n8n requires GitHub Actions publishing with npm provenance (`https://slsa.dev/provenance/v1`) for **verified community nodes** and Creator Portal submissions; `@n8n/scan-community-package` fails immediately on npm scans without provenance. Unverified packages without provenance still install and run normally on self-hosted n8n when `N8N_UNVERIFIED_PACKAGES_ENABLED=true` (n8n's runtime installer does not check provenance)."

---

### N3 — `@n8n/scan-community-package` ESLint config, inline disables, and rule severities
- **Verdict:** `CONFIRMED`
- **Primary sources:**
  - `n8n-io/n8n` `packages/@n8n/scan-community-package/src/scanner.ts:410-470,491-496` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/@n8n/eslint-plugin-community-nodes/src/plugin.ts:17-77` @ `c2104e0ed3`
  - `eslint-plugin-n8n-nodes-base@2.0.0` `configs.nodes.rules` (inspected directly from npm package)
- **Direct quotes:**
  - `scanner.ts:491-496`:
    ```ts
    const eslint = new ESLint({
        cwd: packageDir,
        allowInlineConfig: false,
        overrideConfigFile: true,
        overrideConfig: await buildScanConfig(),
    });
    ```
  - `scanner.ts:415,444-453`: Applies `n8nCommunityNodesPlugin.configs.recommended`, `{ rules: { 'no-console': 'error' } }`, and `...n8nNodesPlugin.configs.nodes.rules` on `**/nodes/**/*.ts` (overriding only `node-class-description-inputs-wrong-regular-node`, `node-class-description-outputs-wrong`, and `node-param-type-options-max-value-present` to `'off'`).
- **Rule-by-rule severity confirmation (all `'error'`):**
  - `@n8n/community-nodes/missing-paired-item`: `'error'` (`plugin.ts:60`)
  - `@n8n/community-nodes/no-deprecated-workflow-functions`: `'error'` (`plugin.ts:30`)
  - `@n8n/community-nodes/node-connection-type-literal`: `'error'` (`plugin.ts:59`)
  - `@n8n/community-nodes/node-usable-as-tool`: `'error'` (`plugin.ts:33`)
  - `@n8n/community-nodes/no-forbidden-lifecycle-scripts`: `'error'` (`plugin.ts:40`)
  - `n8n-nodes-base/node-param-options-type-unsorted-items`: `'error'` (`eslint-plugin-n8n-nodes-base@2.0.0`)
  - `n8n-nodes-base/node-param-collection-type-unsorted-items`: `'error'` (`eslint-plugin-n8n-nodes-base@2.0.0`)
  - `n8n-nodes-base/node-param-fixed-collection-type-unsorted-items`: `'error'` (`eslint-plugin-n8n-nodes-base@2.0.0`)
- **Minor citation note:** `allowInlineConfig: false` is at `scanner.ts:493` on `c2104e0ed3` (analyst cited `497`).

---

### N4 — `requestWithAuthentication` deprecation and `returnFullResponse` vs `resolveWithFullResponse` trap
- **Verdict:** `CONFIRMED`
- **Primary sources:**
  - `n8n-io/n8n` `packages/core/src/execution-engine/node-execution-context/utils/request-helpers/authentication.ts:102-112,211-212` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/core/src/execution-engine/node-execution-context/utils/request-helpers/oauth.ts:581-630` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/core/src/execution-engine/node-execution-context/utils/request-helpers/legacy-request-adapter.ts:19-45` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/@n8n/backend-network/src/http/legacy-request.ts:138-146,174-184` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/@n8n/backend-network/src/http/axios/request.ts:243-254` @ `c2104e0ed3`
  - `n8n-io/n8n-docs` `docs/connect/create-nodes/build-your-node/reference/http-request-helpers.md:88,111,117` @ `1646ebd08e`
  - Repo: `nodes/FireFlyIII/utils/ApiRequest.ts:58,67`
- **Direct quotes:**
  - `authentication.ts:211`: `/** @deprecated use httpRequestWithAuthentication */`
  - `axios/request.ts:243-251`:
    ```ts
    if (requestOptions.returnFullResponse) {
        return {
            body: result.data,
            headers: result.headers,
            statusCode: result.status,
            statusMessage: result.statusText,
        };
    }
    ```
  - `legacy-request.ts:138-146`:
    ```ts
    return requestObject.resolveWithFullResponse
        ? { body, headers: { ...response.headers }, statusCode: response.status, statusMessage: response.statusText, request: response.request }
        : body;
    ```
    (`returnFullResponse` does not appear anywhere in `legacy-request.ts`.)
  - `ApiRequest.ts:58,67`: sets `returnFullResponse: true` while calling `this.helpers.requestWithAuthentication.call(this, 'fireflyiiiOAuth2Api', options)`.
- **Note:** This upgrades the analyst's "Medium confidence" on `returnFullResponse` being inert today to **High confidence** — `legacy-request.ts` proves it is completely ignored by the legacy helper and will change every output shape if not removed alongside the migration to `httpRequestWithAuthentication`.

---

### N5 — Thrown error inside programmatic `execute()` under On Error "Continue" / "Continue (using error output)"
- **Verdict:** `CONFIRMED`
- **Primary sources:**
  - `n8n-io/n8n` `packages/core/src/execution-engine/workflow-execute.ts:1097-1102,2158-2167,2383-2439,2743-2820` @ `c2104e0ed3`
- **Direct quotes:**
  - `workflow-execute.ts:1097-1102`:
    ```ts
    private continuesOnError(node: INode): boolean {
        return (
            node.continueOnFail === true ||
            ['continueRegularOutput', 'continueErrorOutput'].includes(node.onError ?? '')
        );
    }
    ```
  - `workflow-execute.ts:2427-2439`:
    ```ts
    if (this.continuesOnError(executionData.node) || aiToolDefaultsToContinue) {
        if (isAiToolExecution) {
            nodeSuccessData = [[{ json: { error: executionError.message } }]];
        } else if (Object.hasOwn(executionData.data, 'main') && executionData.data.main.length > 0) {
            // Simply get the input data of the node if it has any and pass it through
            // to the next node
            if (executionData.data.main[0] !== null) {
                nodeSuccessData = [executionData.data.main[0]];
            }
        }
        return { continueExecution: true, nodeSuccessData };
    }
    ```
- **Verification details:** `handleNodeErrorOutput()` is called **only** inside `processNodeOutput()` (`workflow-execute.ts:2161-2166`), which is skipped when `execute()` throws (control jumps to `catch` at line `2774` -> `handleNodeExecutionError()` at line `2797`). For regular (non-AI-tool) workflow runs, `nodeSuccessData` becomes `[executionData.data.main[0]]` — a 1-element array putting all input items on output 0 (regular output), with nothing on output 1 (error output). (In AI-tool mode, `isAiToolExecution` returns `[[{ json: { error: executionError.message } }]]` instead.)

---

### N6 — Light versioning (`version: [1, 2]`, `defaultVersion`, `@version`, `typeVersion`, declarative + full versioning)
- **Verdict:** `PARTIAL`
- **Primary sources:**
  - `n8n-io/n8n-docs` `docs/connect/create-nodes/build-your-node/reference/versioning.md:19-26,28-60,134-145` @ `1646ebd08e`
  - `n8n-io/n8n` `packages/workflow/src/interfaces.ts:3037` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/workflow/src/node-operations.ts:23-26` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/frontend/editor-ui/src/app/composables/useCanvasOperations.ts:1788-1798` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/load-nodes-and-credentials.ts:441-460` @ `c2104e0ed3`
- **Direct quotes:**
  - `versioning.md:19`: `"If a user builds and saves a workflow using version 1, n8n continues to use version 1 in that workflow, even if you create and publish a version 2 of the node."`
  - `versioning.md:25`: `"If you build a node using the declarative style, you can't use full versioning."`
  - `versioning.md:34-35`: `"1. Change the main version parameter to an array... 2. You can then access the version parameter with @version in your displayOptions in any object... You can also query the version from a function using const nodeVersion = this.getNode().typeVersion;."`
  - `load-nodes-and-credentials.ts:443-444`:
    ```ts
    const isLatestVersion =
        node.defaultVersion === undefined || node.defaultVersion === node.version;
    ```
- **Correction / recommended wording:**
  - Light versioning (`version: [1, 2]`, `@version` in `displayOptions`, `this.getNode().typeVersion`, saved workflows keeping stored `typeVersion`) and the docs' statement that declarative nodes cannot use full versioning are **confirmed**.
  - **Correction on `+ defaultVersion`:** `versioning.md` does **not** use `defaultVersion` in light versioning (only in full versioning, line 143). When `defaultVersion` is omitted on `version: [1, 2]`, n8n defaults new nodes to the latest version (`Math.max(...version)` in `node-operations.ts:25` and `version.slice(-1)[0]` in `useCanvasOperations.ts:1793`). Setting `defaultVersion: 2` alongside an array `version: [1, 2]` actually hits a bug in `load-nodes-and-credentials.ts:444` (`2 === [1, 2]` is `false`), suppressing automatic `Custom API Call` option injection. **Do not set `defaultVersion` on a light-versioned node unless intentionally pinning the default below the highest array element.**

---

### N7 — Multiple credential types via `authentication`, saved-workflow default, and OAuth2 custom token headers
- **Verdict:** `CONFIRMED`
- **Primary sources:**
  - `n8n-io/n8n-nodes-starter` `nodes/GithubIssues/GithubIssues.node.ts:24-66` @ `2bb8d4cdba`
  - `n8n-io/n8n` `packages/@n8n/eslint-plugin-community-nodes/src/rules/single-credential-per-node.ts` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/workflow/src/workflow.ts:107-117` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/workflow/src/node-helpers.ts:636-663,990-999` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/nodes-base/credentials/OAuth2Api.credentials.ts:12-280` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/workflow/src/interfaces.ts:101-116` (`IOAuth2Options`) @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/controllers/oauth/oauth2-credential.controller.ts:165-229,344-370` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/core/src/execution-engine/node-execution-context/utils/request-helpers/oauth.ts:41-67,223-256` @ `c2104e0ed3`
- **Direct quotes:**
  - `node-helpers.ts:636-639`: `"Saved nodes drop parameters that hold their default value, but the Workflow constructor restores those defaults before a node reads its credentials. Resolve the same defaults here so the credential display options evaluate what execution evaluates."`
  - `workflow.ts:108-116`: calls `NodeHelpers.getNodeParameters(nodeType.description.properties, node.parameters, true, false, node, nodeType.description)` so any missing `options` property receives `nodeProperties.default` (`node-helpers.ts:992-998`).
  - `oauth2-credential.controller.ts:344-370` (`convertCredentialToOptions`): constructs `ClientOAuth2Options` solely from `clientId`, `resolveClientAuthOptions`, `accessTokenUrl`, `authUrl`, `authentication`, `redirectUri`, `scope`, `resource`, `ignoreSSLIssues`, and `additionalBodyProperties` (body only, and only shown for `clientCredentials` + `body` auth in `OAuth2Api.credentials.ts:194-214`). No custom headers are read from credentials.
  - `oauth.ts:223-234`: `refreshOrFetchToken()` only ever sets `tokenRefreshOptions.headers = { Authorization: '' }` when `oAuth2Options?.includeCredentialsOnRefreshOnBody` is true.
- **Verification details:** Confirmed in full. Note as a minor detail that n8n has an instance-level `externalHooks.run('oauth2.callback', [oAuthOptions])` (`oauth2-credential.controller.ts:207`) for self-hosted external hook scripts on callback only, which is unavailable to a community credential and does not run on token refresh. Also pass `'oAuth2'` as the fallback argument in `getNodeParameter('authentication', 0, 'oAuth2')` as defensive coding.

---

### N8 — `usableAsTool: true` and env-var gating for community nodes as AI tools
- **Verdict:** `CONFIRMED`
- **Primary sources:**
  - `n8n-io/n8n` `packages/cli/src/utils.ts:28-30` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/node-types.ts:140-142` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/tool-generation/ai-tools.ts:27-90` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/modules/community-packages/community-packages.config.ts` @ `n8n@1.123.106`, `n8n@2.50.9`, `c2104e0ed3`
  - `n8n-io/n8n-docs` `docs/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/nodes.md` @ `1646ebd08e`
- **Direct quotes:**
  - `packages/cli/src/utils.ts:28-30`:
    ```ts
    export function satisfiesToolCapability(syntheticToolName: string, nodeType: INodeType): boolean {
        return isHitlToolType(syntheticToolName) || !!nodeType.description.usableAsTool;
    }
    ```
- **Verification details:** Code search across `n8n-io/n8n` (`master`, `n8n@2.50.9`, `n8n@1.123.106`) and `n8n-io/n8n-docs` returned **zero** matches for `N8N_COMMUNITY_PACKAGES_ALLOW_TOOL_USAGE` or `allowToolUsage`. No community-tool-specific environment variable gates AI tool usage on current n8n; once `usableAsTool: true` is set on a loaded community node, n8n synthesizes the `<name>Tool` variant automatically (unless excluded via general `NODES_EXCLUDE` or community packages being disabled).

---

### N9 — `--ignore-scripts` on install and whether `preinstall` ever runs for users
- **Verdict:** `PARTIAL`
- **Primary sources:**
  - `n8n-io/n8n` `packages/cli/src/modules/community-packages/community-packages.service.ts:1062-1071` @ `c2104e0ed3`
  - `n8n-io/n8n-docs` `docs/integrations/community-nodes/installation-and-management/manual-installation.md:31-42` @ `1646ebd08e`
  - Repo: `package.json:25` (`"preinstall": "npx only-allow pnpm"`)
- **Direct quotes:**
  - `community-packages.service.ts:1062-1070`:
    ```ts
    ['install', '--audit=false', '--fund=false', '--bin-links=false', '--install-strategy=shallow', '--ignore-scripts=true', '--package-lock=false']
    ```
  - `manual-installation.md:40-41`: `"Install the node: npm i n8n-nodes-nodeName"` (no `--ignore-scripts` flag).
- **Correction / recommended wording:**
  > "n8n-managed installs (GUI, Public API, env-var install, reinstall-missing) pass `--ignore-scripts=true`, so `preinstall` never runs on those paths. However, users who follow n8n's manual installation docs (`cd ~/.n8n/nodes && npm i n8n-nodes-fireflyiii`) run plain `npm i` **without** `--ignore-scripts`, causing `"preinstall": "npx only-allow pnpm"` to execute and break installation. Removing `preinstall` fixes both the scanner error and manual npm installs."

---

### N10 — UX guidelines exact text
- **Verdict:** `CONFIRMED`
- **Primary source:** `n8n-io/n8n-docs` `docs/connect/create-nodes/build-your-node/reference/ux-guidelines.md` @ `1646ebd08e`
- **Direct quotes:**
  - Line 15: `"Your node's UI must conform to these guidelines to be a verified community node candidate."`
  - Line 47: `"Use a Resource Locator component whenever possible. This provides a much better UX for users. The Resource Locator Component is most often useful when you have to select a single item."`
  - Line 70: `"When an endpoint returns data with more than 10 fields, add the \"Simplify\" boolean parameter to return a simplified version of the output with max 10 fields."` *(And line 80 for AI tool nodes: `"When an endpoint returns data with more than 10 fields, add the 'Output' option parameter with 3 modes."`)*
  - Line 64: `"When deleting an item (like a record or a row), return an array with a single object: {\"deleted\": true}."`
  - Line 140: `"**Don't repeat the resource (if the resource selection is above):** The resource is often displayed above the operation, so it's not necessary to repeat it in the operation (this is the case if the object of the operation is the resource itself)."`
  - Lines 37, 203: `"**Get Many:** also used when some filtering or search is available"` / `"**Get Many**"`

---

### N11 — Verification guidelines & `n8n.strict: true`
- **Verdict:** `PARTIAL`
- **Primary sources:**
  - `n8n-io/n8n-docs` `docs/connect/create-nodes/build-your-node/reference/verification-guidelines.md:31,43,48,56` @ `1646ebd08e`
  - `n8n-io/n8n-docs` `docs/reusable-content/.gitbook/includes/integrations/submit-community-node.md:72-73` @ `1646ebd08e`
  - `n8n-io/n8n` `packages/@n8n/node-cli/src/commands/cloud-support.ts:116-143` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/@n8n/node-cli/src/commands/lint.ts:68-80` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/@n8n/eslint-plugin-community-nodes/src/rules/n8n-object-validation.ts:114-125` @ `c2104e0ed3`
- **Direct quotes:**
  - `verification-guidelines.md:56`: `"Ensure that your package does **not** include any external dependencies to keep it lightweight and easy to maintain."` (`submit-community-node.md:73`: `"Specifically, verified community nodes aren't allowed to use any run-time dependencies."`)
  - `verification-guidelines.md:31`: `"All verified community node authors should use the n8n-node tool to create and check their package."`
  - `verification-guidelines.md:48`: `"Confirm that the package author / maintainer matches between npm and the repository."`
  - `verification-guidelines.md:43`: `"You can include a trigger node for the same service alongside the main node. Build the trigger node in the programmatic style, because the declarative style doesn't support triggers."`
  - `cloud-support.ts:116,132`: `const isStrictMode = packageJson?.n8n?.strict === true; ... const isCloudSupported = isStrictMode && isUsingDefaultConfig;`
  - `n8n-object-validation.ts:115-116`: `const strictProp = findJsonProperty(n8nObject, 'strict'); if (!strictProp) return; // optional`
- **Correction / recommended wording:**
  - All four Verification Guidelines items (no runtime dependencies, authors "should use the `n8n-node` tool", author/maintainer match between npm and repo, trigger node for same service) are **confirmed**.
  - **Correction on `n8n.strict: true`:** `n8n.strict: true` is **NOT** mentioned in `verification-guidelines.md` or `submit-community-node.md`, is **NOT** checked by `@n8n/scan-community-package`, and is explicitly optional in `n8n-object-validation`. It is a **local `@n8n/node-cli` setting** used by `n8n-node cloud-support` (to report Cloud readiness locally) and `n8n-node lint` (to reject edits to `eslint.config.mjs`). Actual n8n Cloud eligibility is enforced by passing the scanner's Cloud rules (`no-restricted-imports`, `no-restricted-globals`, `no-runtime-dependencies`, etc.).

---

### N12 — Webhook raw request body, `node:crypto` allowance, and `sha3-256` HMAC support
- **Verdict:** `CONFIRMED`
- **Primary sources:**
  - `n8n-io/n8n` `packages/cli/src/middlewares/body-parser.ts:82-153` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/cli/src/webhooks/webhook-helpers.ts:1920` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/nodes-base/nodes/Github/GithubTriggerHelpers.ts:55-76` @ `c2104e0ed3`
  - `n8n-io/n8n` `packages/@n8n/eslint-plugin-community-nodes/src/rules/no-restricted-imports.ts:10-21` @ `c2104e0ed3`
  - `n8n-io/n8n` `package.json` `engines.node` @ `n8n@1.123.106` (`>=22.16`), `n8n@2.50.9` (`>=24.0.0`), `n8n@3.5.6` (`>=24.0.0`), `c2104e0ed3` (`>=26.0.0`)
  - Local runtime verification on Node `v26.14.0` (OpenSSL `4.1.1`)
- **Direct quotes:**
  - `body-parser.ts:107`: `req.rawBody = await getRawBody(stream, { length: contentLength, limit: `${String(payloadSizeMax)}mb` });`
  - `GithubTriggerHelpers.ts:44,57-66`: `const req = this.getRequestObject(); ... if (!req.rawBody) { return false; } ... hmac.update(req.rawBody);`
  - `no-restricted-imports.ts:10-21`: `const allowedModules = ['n8n-workflow', 'ai-node-sdk', 'lodash', 'moment', 'p-limit', 'luxon', 'zod', 'crypto', 'node:crypto', '@n8n/ai-node-sdk'];`
- **Verification details:**
  - Raw body in `webhook()` is accessed via `this.getRequestObject().rawBody` (`Buffer`), populated by `parseBody(req)` in `webhook-helpers.ts:1920` prior to calling `webhook()`.
  - Both `'crypto'` and `'node:crypto'` are explicitly allow-listed in `no-restricted-imports`, so they pass Cloud-eligible/verified scanning.
  - `crypto.createHmac('sha3-256', ...)` has been supported in Node/OpenSSL since Node 10 (OpenSSL 1.1.1), well below all maintained n8n Node requirements (`>=22.16`, `>=24.0.0`, `>=26.0.0`). Tested live on Node `v26.14.0`: `crypto.getHashes().includes('sha3-256') === true` and `crypto.createHmac('sha3-256', 'secret').update('12345.{}').digest('hex')` returns a valid 64-character hex digest.

---

### N13 — Independent lint count reproduction
- **Verdict:** `PARTIAL`
- **Method:** Created scratch copy of `nodes/`, `package.json`, and `tsconfig.json` (no `credentials/`) in `r2-gemini-lint/pkg/`. Independently installed both `@n8n/scan-community-package@1.6.1` (bundling `@n8n/eslint-plugin-community-nodes@1.6.1` + `eslint-plugin-n8n-nodes-base@2.0.0`) and `@n8n/node-cli@1.5.5` (bundling `@n8n/eslint-plugin-community-nodes@1.5.1` + `eslint-plugin-n8n-nodes-base@2.0.0`) with `--ignore-scripts`, and linted with `allowInlineConfig: false`.
- **Results comparison:**

| Rule | Severity | Analyst (plugin `1.5.1`) | Our run (plugin `1.5.1`) | Our run (live scanner `1.6.1`) |
|---|---:|---:|---:|---:|
| `@n8n/community-nodes/missing-paired-item` | error | 89 | 89 | 89 |
| `n8n-nodes-base/node-param-options-type-unsorted-items` | error | 24 | 24 | 24 |
| `@n8n/community-nodes/no-deprecated-workflow-functions` | error | 4 | 4 | 4 |
| `@n8n/community-nodes/node-connection-type-literal` | error | 2 | 2 | 2 |
| `@n8n/community-nodes/node-usable-as-tool` | error | 1 | 1 | 1 |
| `n8n-nodes-base/node-param-collection-type-unsorted-items` | error | 1 | 1 | 1 |
| `n8n-nodes-base/node-param-fixed-collection-type-unsorted-items` | error | 1 | 1 | 1 |
| `@n8n/community-nodes/no-forbidden-lifecycle-scripts` | error | 1 | 1 | 1 |
| **Total real errors** | **error** | **123** | **123** | **123** |
| *`@n8n/community-nodes/no-credential-reuse` (harness artifact: `credentials/` excluded)* | *error* | *1* | *1* | *1* |
| `@n8n/community-nodes/operation-name-repeats-resource` | warn | 47 | 47 | 47 |
| `@n8n/community-nodes/hint-max-length` | warn | 3 | 3 | 3 |
| `@n8n/community-nodes/codex-node-name` | warn | 1 | 1 | 1 |
| `@n8n/community-nodes/icon-prefer-themed-variants` | warn | 1 | 1 | 1 |
| `@n8n/community-nodes/require-homepage` | warn | 1 | 1 | 1 |
| `@n8n/community-nodes/non-required-fields-in-collection` | warn | 0 | 0 | **1** |
| **Total warnings** | **warn** | **53** | **53** | **54** |

- **Explanation of difference:**
  1. **All 123 error counts match 100%** across both plugin `1.5.1` and live `@n8n/scan-community-package@1.6.1`.
  2. **+1 warning on the live scanner (`54` vs `53`):** The analyst ran plugin `1.5.1` (bundled in `@n8n/node-cli@1.5.5`), whereas live `@n8n/scan-community-package@1.6.1` ships plugin `1.6.1`, which adds `@n8n/community-nodes/non-required-fields-in-collection` and flags `xTraceId` at `nodes/FireFlyIII/Fireflyiii.node.ts:236` (`"\"xTraceId\" is not marked as required. Set \"required: true\" if users must fill it in, or move it into an \"Additional Options\" or \"Additional Fields\" collection."`).
  3. **Note on `@n8n/node-cli@1.5.5` default config:** Running the full `node-cli` default ESLint config (outside the scanner) additionally triggers 7 `@typescript-eslint/no-explicit-any` and 2 `@typescript-eslint/no-unused-vars` errors (matching Appendix A), plus `15` `import-x/no-unresolved` errors if `n8n-workflow` is not installed in the scratch directory.

---

## Ecosystem Facts (E1–E3)

### E1 — `n8n-nodes-fireflyiii` verification status, provenance, and npm downloads
- **Verified community node?** **No.**
  - Queried n8n's production vetted community-node index (`https://api.n8n.io/api/community-nodes`, which holds `2,928` verified entries as of 2026-12-10; confirmed working by sampling entry #1 `n8n-nodes-ticktick`): both `filters[packageName][$containsi]=firefly` and `filters[displayName][$containsi]=firefly` return `total: 0`.
  - Checked n8n's blocklist API (`POST https://api.n8n.io/api/package` with `{"name":"n8n-nodes-fireflyiii"}`): returns `{"status":"OK"}` (not blocklisted).
- **Provenance attestation on `1.1.0`?** **No.**
  - `https://registry.npmjs.org/n8n-nodes-fireflyiii`: `1.1.0` was published `2026-02-10T12:20:54.923Z`. Its `dist` object contains only a standard npm registry `signatures` entry and no `attestations` field.
  - `GET https://registry.npmjs.org/-/npm/v1/attestations/n8n-nodes-fireflyiii@1.1.0` returns HTTP `404 {"error":"Not found"}`.
- **Recent npm downloads** (`https://api.npmjs.org/downloads/point/.../n8n-nodes-fireflyiii`):
  - **Last week** (`2026-12-03` to `2026-12-09`): **24**
  - **Last month** (`2026-11-10` to `2026-12-09`): **56**

### E2 — Competing Firefly III nodes on npm & built-in n8n node
- **Built-in Firefly III node in n8n?** **No.** Listed `n8n-io/n8n` `packages/nodes-base/nodes` @ `c2104e0ed3`: `0` directories match `firefly` (case-insensitive).
- **Other Firefly III community nodes on npm:** Found **1** other package across searches (`keywords:n8n-community-node-package firefly`, `fireflyiii`, `firefly-iii`, `firefly3`, `n8n-nodes-firefly`, `n8n firefly`):

| Package | Latest version | Last published | Weekly downloads (`12-03`–`12-09`) | Monthly downloads (`11-10`–`12-09`) | Verified? | Provenance? | Notes |
|---|---|---|---|---|---|---|---|
| `n8n-nodes-fireflyiii` *(this repo)* | `1.1.0` | `2026-02-10` | 24 | 56 | No | No (HTTP 404) | Public GitHub repo (`44` stars, `5` open issues) |
| `n8n-nodes-firefly-iii-full` | `0.1.1` | `2026-10-06` | 10 | 37 | No | No (HTTP 404) | `repository: null`, `author: null`, 1.15 MB unpacked |

  *(Unrelated "Firefly" n8n packages excluded: `@musallam/n8n-nodes-firefly-services` for Adobe Firefly Services and `n8n-nodes-hyperledger` for Hyperledger FireFly.)*

### E3 — Verification process, review time, and blockers for a programmatic CRUD node of this size
- **How verification is requested:** Publish the package to npm via GitHub Actions with SLSA v1 provenance (`submit-community-node.md:23-58`), ensure `@n8n/scan-community-package` passes and UX/docs requirements are met, then sign up or log in to the **n8n Creator Portal** (`https://creators.n8n.io/nodes`) and submit the package (`submit-community-node.md:78-79`). Official vendor nodes may additionally check `"I am an official representative of this integration"` (`verification-guidelines.md:84`).
- **Stated review time:** `"Reviews can take up to four weeks. n8n emails you as your submission moves through review."` (`submit-community-node.md:81`).
- **Requirements that could block or slow down a programmatic-style CRUD node of this size:**
  1. **Declarative-by-default policy (reviewer friction, not a hard technical ban):** `choose-a-node-building-style.md` states `"Build your node in the declarative style. It's the default for new nodes."` and `"The programmatic style ... Treat it as the exception."` `using-the-n8n-node-tool.md:117` describes the declarative template as `"designed for faster approval for n8n Cloud"`. Staying programmatic for a REST CRUD node is allowed if justified (v1 backward compatibility + pagination + multi-step attachment upload + split-transaction shaping), but should be explicitly documented for reviewers.
  2. **Strict automated scanner gates (`@n8n/scan-community-package`):** Requires npm provenance from a public GitHub repo (`scanner.ts:704-762`) and **0 ESLint errors** with inline disables ignored (123 errors currently in `nodes/` + `package.json`, plus any uninspected errors in `credentials/`).
  3. **Author/maintainer & package hygiene:** `verification-guidelines.md:47-51,60-61` requires npm author/maintainer consistency with the public GitHub repo (currently `package.json` has placeholder `JK` / `test@test.com`), MIT license, and a README with usage instructions, example workflows, and accurate authentication steps.
  4. **Manual UX review across a large operation surface (~88 operations / 15 resources):** `ux-guidelines.md:15` states the UI `"must conform"` — Resource Locators (`"whenever possible"`), `Simplify` (and AI tool `Output`) for >10-field responses, `{"deleted": true}` on deletes, CRUD operation naming/vocabulary, and proper error handling/validation (`verification-guidelines.md:72`). Inconsistency across 15 resources is the biggest non-automated rejection risk.
  5. **Paid-feature competition clause:** `submit-community-node.md:83` reserves the right to reject nodes competing with paid/enterprise n8n features (not applicable to Firefly III).

---

## Material Errors or Omissions Noted in the Analyst's Report

1. **ARCH-22 / Bottom line #2 (n8n 3.x load-time breakage overstated):** The analyst quoted `v30-breaking-changes.md` and `checkInstallPermissions()` without checking `CommunityPackagesModule.nodeLoaders()`. In n8n 3.5.6/`master`, already-installed unverified packages on a persistent `~/.n8n/nodes` volume **do not stop loading**; only installs, updates, reinstall-missing on ephemeral volumes, and checksum-less env-managed boots fail. (The README note is still wise because n8n's docs/JSDoc intend load-time blocking and may enforce it later.)
2. **ARCH-19 / Phase 0 (2026-05-01 provenance scope overstated):** Phase 0 pulls `publish.yml` forward asserting `"the 2026-05-01 rule applies to every release, including this one"`. In fact, provenance is only required for Creator Portal verification and `@n8n/scan-community-package`; unverified self-hosted installs with `N8N_UNVERIFIED_PACKAGES_ENABLED=true` do not check provenance.
3. **ARCH-20 (`preinstall` impact understated):** Claiming `preinstall` `"never runs for users. It only fails the lint."` overlooks n8n's documented manual install path (`npm i n8n-nodes-fireflyiii` in `~/.n8n/nodes`), where `npx only-allow pnpm` runs and actively breaks installation.
4. **ARCH-03 / N6 (`defaultVersion` trap in light versioning):** Recommending `defaultVersion` alongside `version: [1, 2]` (if adopted) would trigger `load-nodes-and-credentials.ts:444` (`node.defaultVersion === node.version` evaluating `false` for arrays), silently suppressing `Custom API Call` injection. Omit `defaultVersion` when the highest version in the array is the default.
5. **ARCH-18 / Checklist #13 (`n8n.strict: true` over-attributed):** The checklist marks `n8n.strict: true` as a verification-readiness failure for Cloud eligibility, whereas it is only a local `@n8n/node-cli` guard and is neither in `verification-guidelines.md` nor checked by `@n8n/scan-community-package`.
6. **ARCH-13 / Appendix A (live scanner `1.6.1` warning on `xTraceId`):** The analyst ran plugin `1.5.1` and called moving `xTraceId` into an Options collection `"Nice to have"` (report line 308). Live `@n8n/scan-community-package@1.6.1` (plugin `1.6.1`) now actively warns on `xTraceId` via `@n8n/community-nodes/non-required-fields-in-collection` (`54` warnings total, not `53`).
7. **ARCH-04 (`returnFullResponse` confidence):** Verified `packages/@n8n/backend-network/src/http/legacy-request.ts` directly — the analyst's "Medium confidence" that `returnFullResponse: true` is inert today is now proven with High confidence.
8. **Section 6.1 unknowns resolved (E1/E2):** Confirmed `n8n-nodes-fireflyiii` is unverified with no provenance (24 wk / 56 mo downloads), not blocklisted, and faces only one small unverified competitor (`n8n-nodes-firefly-iii-full`, 10 wk / 37 mo downloads, no provenance).
