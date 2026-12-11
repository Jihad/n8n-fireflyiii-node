# Version 2, slice 0 (foundation): implementation summary

Date: 2026-12-11. Branch: `v2` (pushed to GitHub on 2026-12-11). Design: `DESIGN_V2.md`, section 14, slice 0.

## Outcome

The foundation is built and checked: tooling, both credentials, the transport, the router, the shared helpers, the picker searches and one small resource (System) that proves the path end to end. Every check below passes. Nothing has run against a live Firefly III or inside a running n8n editor yet; that is the live tier planned before `2.0.0-beta.1`.

## What exists

| Area | Files | Lines |
|---|---|---|
| Node shell and router | `nodes/FireFlyIII/Fireflyiii.node.ts`, `actions/router.ts` | 197 |
| Transport | `transport/index.ts` | 571 |
| Helpers | `helpers/values.ts`, `params.ts`, `output.ts`, `locators.ts`, `descriptions.ts` | 831 |
| Picker searches | `methods/listSearch.ts` (12 searches) | 95 |
| System resource | `actions/system/` (Get Info, Get Current User, Run Cron Jobs) | 180 |
| Credentials | `FireflyiiiApi.credentials.ts` (new), `FireflyiiiOAuth2Api.credentials.ts` (reworked) | 257 |
| Tests | `test/unit` (10 files), `test/integration` (3 files), `test/support` (6 files) | 3,514 |
| CI | `.github/workflows/ci.yml`, `publish.yml` | |

Removed: every version 1 source file, `gulpfile.js`, `index.js`, `tslint.json`, both `.eslintrc*.js`, the unused PNG icon.

## Checks

| Check | Command | Result |
|---|---|---|
| Format | `pnpm format:check` | pass |
| Lint, n8n strict mode | `pnpm lint` | pass, no warnings |
| Types, sources and tests | `pnpm typecheck` | pass |
| Build | `pnpm build` | pass |
| Unit tests | `vitest run test/unit` | 256 pass |
| Integration tests | `vitest run test/integration` | 49 pass |
| n8n package scanner 1.6.1, local mode | `pnpm dlx @n8n/scan-community-package@1 .` | pass, no warnings |
| Tarball | `npm pack --dry-run` | 51 files, 32 KB packed, 142 KB unpacked |
| All of the above from a clean clone of `v2` (commit `1e18152`) after `pnpm install --frozen-lockfile` | as above | pass, 305 tests |

The integration tests run the built node inside n8n-core 3.5.5: its real execution context, request helpers, OAuth2 token refresh and workflow engine, against a local HTTP and HTTPS server.

Not checked:

- Nothing ran against a real Firefly III. Every request went to the mock server, so the server's behaviour is taken from the OpenAPI spec and the audit.
- The version 2 publish workflow has never run. The dist-tag step was checked against npm's source, not by publishing. (CI ran on GitHub on 2026-12-11 and passed on Node 22 and 24. Trusted publishing itself worked for 1.1.1, through the 1.x workflow of the same file name.)
- Any n8n version other than 3.5.5. The stated minimum is 1.85.
- The credential test button, the OAuth2 connect step and the editor's rendering of the node.

## Independent review

Two reviewers read the finished code: Claude Opus (transport, credentials, router) and Gemini Neon (helpers, pickers, tests). Each claim was checked against the n8n source or reproduced before anything was changed. These were fixed; all but the wording changes have a test:

| Finding | Fix |
|---|---|
| Two pickers used endpoints Firefly III removed after 6.4.0 | `/autocomplete/currencies` and `/autocomplete/transactions` |
| A date-time in a clock-change gap moved backwards, in Chile to the day before | Rewritten; a test compares every half hour of 2026 in five zones with Luxon |
| Text with a space before its offset was sent on unchanged | Parsed from its parts |
| A `DateTime` gave a different date at the top level than inside a collection | An instant is always read in the workflow timezone |
| Continue-on-fail items lost their details on n8n 3.x | The item is `{ error }` only; validation errors carry the fields in the message |
| A version 1 node set to continue let the workflow go on as if it had run | One error item per input item |
| Custom headers were sent to the host a GET redirect named | Redirects are never followed |
| A server ignoring `page` caused 10,000 requests and duplicate records | A reply for another page than asked is an error |
| An OAuth2 credential never connected failed with a TypeError | Checked before any request |
| The OAuth2 URLs defaulted to a domain anyone can register | Empty, with a placeholder |
| A proxy's error page was reported as a Firefly III error | Reported as not from Firefly III |
| Base URL with a query, fragment, user name or `/api/v1` ending misrouted requests | Rejected or removed |
| Timeouts were called "server offline"; n8n's reconnect marker was lost | Named; markers kept; the failing host and port shown |
| Custom headers could set `Host` and `Content-Length` | Refused |
| Blank text counted as a value; `'   '` became the number 0 | One `isEmpty` rule in every reader |
| Selected Fields dropped a requested field that was `null`, and could return prototype functions | Kept; own fields only; Fields is required |
| A picker given a whole record said the field was "required" | Says what it got |
| Numbers below 0.000001 were refused as amounts | Written out to 12 decimals |
| A `Date` from another JavaScript realm was not recognised | Recognised by tag |
| Duplicate picker rows for a transaction with several splits | Listed once |
| Unencodable text threw a raw `URIError` | Rejected in a path, replaced in a query |
| Two picker and three description details | Fixed |

Not changed, and why:

- **Client Secret stays required** on the OAuth2 credential. The refresh step works with an empty secret; the connect step could not be checked here.
- **The credential test** probably passes on a web page answered with HTTP 200, because a declarative test only fails on an error status.
- **Amounts** such as `.5` and `+12.50` are refused. This is deliberate strictness; revisit if real data needs them.

## Differences from the design

`DESIGN_V2.md` was corrected in place. The ones that matter later:

- The peer dependency on `n8n-workflow` must be `*`. The minimum n8n version goes in the README.
- Tests cannot import Node built-ins from `.ts` files; support code is `.mjs`.
- The folder stays `nodes/FireFlyIII/`; the icon moved to `icons/`.
- Releases use `npm version` and a tag push. `n8n-node release` works only inside GitHub Actions for this repository, because locally it requires a branch named `main`.
- Run Cron Jobs returns Firefly's result, not `{ success: true }`.
- The TypeScript build cache is no longer emitted into `dist`; it was 228 KB of the published package (audit D21).

## Decisions by the owner (2026-12-11)

1. **Cron token** stays a masked node parameter, as designed. (n8n stores it in the workflow JSON in plain text; the review had recommended a credential field.)
2. **Author email** in `package.json` stays the GitHub no-reply address.
3. **`.claude/tasks/audit-2026-12/` and `.claude/tasks/v2/`** stay uncommitted for now. When all slices are finished, the task documents and the README are updated or deleted as needed and pushed in one go.
4. **CI** is the implementer's to shape: "the simplest and smoothest CI possible".

Still open:

- **OAuth2 Client Secret** is required. A Firefly III public client has none. Test the connect step with an empty secret against a real Firefly III before making the field optional.
- **`LICENSE.md`** still says "Copyright 2022 n8n".

## For slice 1

- Pickers inside collections and split lists need `asLocator` readers that take a value rather than a parameter name, and the Currency (By Code) and Tag (By Name or ID) modes.
- `/autocomplete/accounts` takes `types` as one comma-separated value.
- Selected Fields reads top-level fields only. Transaction fields live inside `transactions[]`; decide how to select them.
- Add a workflow timezone to the n8n harness and test `{{ $now }}` end to end in a non-UTC zone.
- Run the live tier against Firefly III in Docker before `2.0.0-beta.1`, including n8n 1.85.
