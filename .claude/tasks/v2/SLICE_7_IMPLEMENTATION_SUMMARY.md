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

## After the release: 2.0.1 (2026-12-12)

The owner tried to submit the package. n8n's Creator Portal sends a token that confirms the ownership to the author's address in the package, which was a GitHub no-reply address, and mail to such an address is not delivered. 2.0.1 (`50b6cdd`, tag `v2.0.1`) names the address of the owner's npm account, which npm already showed as the maintainer's. With it went what a check against n8n's verification and UX guidelines found:

| Rule of the guidelines | State |
|---|---|
| An action has no article ("Create account") | 76 labels changed; `test/unit/node.test.ts` now refuses an article |
| The description of an operation includes its resource | 9 descriptions changed |
| The documentation has example workflows | Three in the README; the one that is printed as JSON is run by `test/integration/readme.test.ts` |
| Title Case labels, sentence case descriptions, "Whether" for a switch, "e.g." placeholders, From List first in a record picker (1,061 properties read by a script) | No finding |
| Delete returns `{ "deleted": true }`; Output with Simplified, Raw and Selected Fields; Selected Fields keeps the ID | As built |
| No runtime dependency, no environment variable, no file access, MIT, provenance | As built; `scan-community-package` passes on the published 2.0.1, provenance included |
| **Names of parameters and fields in single quotation marks** in messages and descriptions | **Not met.** About 170 messages and many descriptions name a field without them. |
| **Simplified has at most 10 fields** | **Not met.** Simplified is the whole record without its empty fields, as the design says (section 6). Changing it changes the default output of every operation that reads. |

Other changes of 2.0.1: `LICENSE.md` names the author under n8n's line, and the publish workflow takes the dist-tag `next` away after a stable release (`npm dist-tag rm` through trusted publishing, which needs "Allow npm dist-tag" on the publisher at npmjs.com and npm 11.21 or later; the workflow calls npm 11.21.3 for that step).

Checks before the tag: format, lint and typecheck pass; `pnpm test` 56 files, 2,014 tests pass; `pnpm test:live` 1,052 pass, 2 skipped (261 s), run before two last touches that change no behaviour (a test expectation and the line breaks of one description); the scan passed. After it: the publish workflow and the CI succeeded, npm lists `latest: 2.0.1` and no `next`, and the scan of the published package passed with provenance.

The issues #5, #11, #14, #15 and #16 were answered and closed, and the branch `v2` was deleted, on the owner's word.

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
- **The two rules of the UX guidelines that are not met** (above): the quotation marks, and the 10 fields of Simplified, which is the owner's decision.
- **Not seen in the editor**: the forms of both nodes, the record pickers, what the editor shows when a test event arrives. Not run: OAuth2 from end to end, the node as a tool of an agent, queue mode, x64, and going back from version 2 to 1.1.1.
- The open points of the earlier slices stand; see their summaries.
