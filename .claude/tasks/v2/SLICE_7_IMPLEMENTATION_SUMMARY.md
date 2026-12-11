# Version 2, slice 7 (the release): implementation summary

Date: 2026-12-11. Branch: `master`. Design: `DESIGN_V2.md`, sections 13 and 14.

**Done. 2.0.0 is on npm as `latest` and is the latest release on GitHub. Open is the submission for verification by n8n, which needs the owner's login.**

## Outcome

| Step | Commit, tag | Result |
|---|---|---|
| Beta | `b5b60eb`, `v2.0.0-beta.1` | npm dist-tag `next`, pre-release on GitHub |
| Merge of `v2` into `master` | `794303c` | A merge with the strategy `ours`, made on `v2`: the three commits `master` had alone (the release of 1.1.1) are in the history, the files are those of `v2`. `master` was then moved forward to it. Version 1 ends at the tag `v1.1.1`. |
| Release | `a8aa3cc`, `v2.0.0` | npm dist-tag `latest`, release on GitHub with the 2.0.0 section of `CHANGELOG.md` as its notes |

Both versions were published by `.github/workflows/publish.yml` through npm trusted publishing, with a provenance statement. The workflow had not run on this branch before the beta.

The owner asked for one push at the end and no beta per slice, then for one beta, and released 2.0.0 the same day without trying the beta ("I want to test the final version"). On their request each change in the changelog has a short title in bold before its sentence.

## Checks

Run on `35ecfd7`. The commits between it and the tag change the changelog and the version number only.

| Check | Result |
|---|---|
| `pnpm format:check`, `pnpm lint`, `pnpm typecheck` | pass |
| `pnpm test` | 55 files, 2,011 tests pass |
| `pnpm test:live` (Firefly III 6.4.0 and 6.7.17) | 19 files, 1,052 pass, 2 skipped (250 s) |
| `pnpm dlx @n8n/scan-community-package@1 .` | passed |
| CI on GitHub (Node 22 and 24), `master` and `v2` at the tag | success |
| Publish workflow (type-check, build and test, publish, release) | success, for the beta and for 2.0.0 |
| The published package against a local build at the tag | `dist` (526 files), `package.json` and `README.md` are the same byte for byte; 529 files, 1.1 MB unpacked |

The two skipped tests need webhooks turned off, which cannot be done on a running 6.4.0.

## In real n8n servers

Clean containers, driven through the REST routes that "Settings > Community nodes" uses. Nothing was looked at in the editor.

| n8n | What was done | Result |
|---|---|---|
| 3.5.6, default settings | Install 1.1.1, install the beta | HTTP 400 "Package n8n-nodes-fireflyiii is not vetted for installation", for both |
| 3.5.6 with `N8N_UNVERIFIED_PACKAGES_ENABLED=true` | The beta while 1.1.1 is installed | HTTP 400 "already installed" |
| | Uninstall, then `n8n-nodes-fireflyiii@2.0.0-beta.1` | Installed, and served at once |
| | 1.1.1 installed, then the Update button once 2.0.0 was `latest` | The list shows `updateAvailable: 2.0.0`; updated; n8n serves Firefly III version 2 (507 properties, the 19 resources and n8n's own Custom API Call), the trigger, the tool form of the node and both credentials |
| | A first install by the name alone | 2.0.0, and the same is served |
| 1.93.0 | The beta after uninstalling 1.1.1; the update from 1.1.1 to 2.0.0 | Installed both times. n8n goes on serving the node of version 1 until it restarts, because the file has the same path. After a restart it serves version 2. |

## What the release taught

- **n8n 3 refuses a package it has not verified.** `N8N_UNVERIFIED_PACKAGES_ENABLED` is `false` unless set since 3.0.0 (read in the source of 2.0.0 to 3.5.6, seen in 3.5.6). The README says so. Until n8n has verified the package, nobody on a default n8n 3 can install it.
- **The registry of npm needs up to four minutes** before it lists a new version. A request for the file of a version before then is answered with a 404 that is kept for five minutes.
- **`push.followTags` is on in the git configuration of this machine.** A push of the branch sends the tag as well, and the tag starts the publish workflow.
- **While it starts, n8n answers every address with 200** and a page that says so. A script has to wait for an answer in JSON.

## What differs from the design

- One beta in place of one per slice, and no test of the beta by the owner before 2.0.0.
- The task documents (the audit, the design, the summaries) are in the repository.

## Still open

- **The submission for verification**, in the n8n Creator Portal (`https://creators.n8n.io/nodes`), with the owner's account. n8n says a review can take up to four weeks.
- **Example workflows.** n8n's verification guidelines ask the documentation for usage, authentication and example workflows. The README has no example workflow.
- **`LICENSE.md`** is the MIT licence, with the copyright line of n8n's starter ("Copyright 2022 n8n").
- **Not seen in the editor**: the forms of both nodes, the record pickers, what the editor shows when a test event arrives. Not run: OAuth2 from end to end, the node as a tool of an agent, queue mode, x64, and going back from version 2 to 1.1.1.
- **The issues #5, #11, #14, #15 and #16** are answered by 2.0.0. Nothing was written to them.
- **The dist-tag `next`** still points to 2.0.0-beta.1. npm is not signed in on this machine.
- **The branch `v2`** on GitHub is at the release commit and is no longer needed. The CI still names it.
- The open points of the earlier slices stand; see their summaries.
