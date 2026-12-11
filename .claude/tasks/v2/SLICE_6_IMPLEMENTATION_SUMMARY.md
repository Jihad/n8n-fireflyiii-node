# Version 2, slice 6 (the trigger node): implementation summary

Date: 2026-12-11. Branch: `v2`. Local only (not pushed). Design: `DESIGN_V2.md`, section 14, and `SLICE_6_DESIGN_NOTE.md`.

**Done. Both reviews are in and their findings are fixed.**

## Outcome

The package has a second node, **Firefly III Trigger**. Activating a workflow creates a webhook in Firefly III, deactivating it deletes the webhook, and each message whose signature is valid starts the workflow.

- **Events**: Any Event, Transaction Created, Updated or Deleted, Budget Created, Updated or Deleted, Budget Limit Created or Updated.
- **Payload**: The Record (the transaction with its splits, the budget or the budget limit), Accounts of the Transaction, or Nothing.
- **Options**: Output (Simplified or Raw), Split Out Splits, Max Signature Age (300 seconds; 0 turns the check of the age off).

It was built by a delegated agent (Fable) in a worktree of its own, from the design note, and merged commit by commit (`d272e32` to `de0f42c`) without a conflict. The fixes after the two reviews are the commits `64071ac` to `878f3ad`.

## What exists

| Area | Files | Lines |
|---|---|---|
| The node | `FireflyiiiTrigger.node.ts` (description, the three lifecycle methods, `webhook()`), `FireflyiiiTrigger.node.json` | 173 |
| Settings | `trigger/settings.ts`: Events, Payload and Options, read and checked before a request (Any Event stands alone; the accounts go with transaction events only) | 189 |
| Lifecycle | `trigger/lifecycle.ts`: `checkExists`, `create`, `remove`; the ID and the secret of each webhook in the static data of the workflow, by the address of the webhook, the one of the test address marked `test` | 334 |
| Receiving | `trigger/receive.ts`: the header, the raw body, the signature against the secret of the webhook of the address the message came to, the age, then the items | 83 |
| Output | `trigger/output.ts`: Raw is the message; Simplified is one item per record with `event` and `messageId` | 110 |
| Signature | `helpers/signature.ts`: `t=<unix seconds>,v1=<hex>`, HMAC SHA3-256 over the timestamp, a dot and the body as it arrived (`node:crypto`) | 65 |
| Transport | `FireflyContext` takes the context of a lifecycle method; a 404 from `/webhooks` says that webhooks are probably turned off, and where to turn them on | |
| Tests | unit: trigger 100, signature 45; integration: 41 (the lifecycle and deliveries inside n8n-core against a mock of `/webhooks`); live: `webhook.test.ts`, 25 tests per version, with a listener that Firefly III in Docker delivers to; 50 captured messages in `test/support/webhook-messages.json` | |

## Checks

Run on `v2` at `878f3ad`, after the fixes of both reviews.

| Check | Result |
|---|---|
| `pnpm format:check` | pass |
| `pnpm lint` (strict, default configuration) | pass |
| `pnpm typecheck` (sources and tests) | pass |
| `pnpm test` (build, unit and integration) | 55 files, 2,011 tests, all pass |
| `pnpm test:live` (Firefly III 6.4.0 and 6.7.17) | 19 files, 1,052 tests pass, 2 skipped (224 s) |
| `pnpm dlx @n8n/scan-community-package@1 .` | passed |

Each of the eight commits of the fixes was checked on its own in a separate worktree: format, lint, typecheck and `pnpm test` pass at every one. The two skipped live tests need webhooks turned off, which on 6.4.0 is an environment variable and cannot be changed on a running server.

Before the reviews, at `de0f42c`: 55 files and 1,995 tests, the live run with 1,039 passed and 1 skipped (221 s), the scanner passed.

## What the real servers taught

In `SLICE_6_DESIGN_NOTE.md`, sections 2 to 4 (before the build) and 11 and 12 (from the build), and in short in `CLAUDE.md` ("Webhooks"). The points that shaped the node most:

- **The signature is over the bytes.** Firefly III writes `/` as `\/` and every character outside ASCII as `\uXXXX`, so a body that was parsed and written again never gives the same digest.
- **The ID of a webhook that is gone gives 401 on newer versions**, as a revoked token does. The node reads the list of webhooks to tell the two apart.
- **Webhooks are off by default**, with a switch in two places, and off looks like a wrong address: a plain 404.
- **`active` is false unless sent**, and an update needs the three lists every time.
- **A workflow has two addresses**, one for production and one for "Listen for test event", so the node keeps one entry per address.
- **Newer versions refuse a URL whose host does not resolve to an IPv4 address on the server**, and lose a message whose host does not resolve when it is sent.
- **Budget limits and deleted transactions come differently on each version** (see the note, section 12).

## What differs from the design

In the note, section 12, "Built differently from this note" and "Changed after the two reviews". In short: `delete` reads the list first, deletes only the webhook the list has at the address of the workflow, and returns `false` instead of throwing; a message is accepted with the secret of the webhook of its own address only; `checkExists` compares the title as well; a stored entry whose webhook is gone is dropped, and so is the entry of an address the workflow had before; an n8n that moved to another address stops with an error that names the title and touches no webhook of another address; a title that is too long loses the end of the workflow's name, not the name of the node; Split Out Splits gives `transaction_id`; a missing raw body is an error that shows.

## Independent review

Two reviews, each by a delegated agent without the author's notes, each with the servers in Docker. Both ran the checks first (all passed) and found the signature helper, the output, the transport and the claims about the servers sound.

**Claude Opus 5.5**: six findings.

| # | Finding | What was done |
|---|---|---|
| 1 | `delete` sent `DELETE` for the stored ID without looking at the address of that webhook. A webhook pointed elsewhere in Firefly III, or the webhook of another server after a change of credential, was deleted. | Fixed (`64ae6a3`): the list is read first. Pinned in unit, integration and live tests. |
| 2 | Simplified kept `bill_id`, `budget_id`, `category_id` and `foreign_currency_id` as `""`, where the action node has no such key. | Fixed (`b414210`). |
| 3 | A message can be repeated within Max Signature Age, and every stored secret was accepted at every address. | The second half is fixed (`64071ac`): one secret per address, one entry of each kind. A list of messages already seen is not built; the README says why `https://` matters and that `messageId` tells a repeated message apart (note, section 12). |
| 4 | Any 404 on delete counted as "already gone". | Fixed with 1: no request is made for an ID the list does not have, and the 404 of webhooks that are turned off comes from the list. |
| 5 | "Budget Limit Created or Updated" did not say that newer versions send it for a deleted limit, with the budget. | Fixed (`8cddbdb`), in the README too. |
| 6 | n8n's path after a failed `create` was not modelled in the tests. | Read in n8n 1.85.0: n8n then runs `delete` with the static data it had saved. `openTrigger` does the same now, with two integration tests (`64ae6a3`). |

**Gemini 4 Neon**: eight findings, the first three confirmed with a probe on both servers.

| # | Finding | What was done |
|---|---|---|
| 1 | As Opus 1. | Fixed (`64ae6a3`). |
| 2 | After n8n moved and the workflow was renamed, the secret of the old address stayed in the static data and was accepted; the test address accepted the production secret. | Fixed (`64071ac`). Integration test "no longer accepts the secret of the old address…". |
| 3 | With webhooks turned off, `delete` took the 404 for a webhook that is gone and forgot a webhook that was still there. | Fixed (`64ae6a3`): the entry is kept, and the next activation finds the webhook. Live test on 6.7.17. |
| 4 | The subtitle failed for one event given by an expression. | Fixed (`50535ee`), tested through n8n's own expression evaluation. |
| 5 | Split Out Splits refused `'true'` and `'false'` as text. | Fixed (`50535ee`). |
| 6 | A long workflow name pushed the name of the node out of the title, so two triggers of one workflow got the same title. | Fixed (`4ffd10e`). |
| 7 | As Opus 5. | Fixed (`8cddbdb`). |
| 8 | Gaps in the tests: delete at another address, on another server and with webhooks off; `openTrigger` saved static data that no method had changed; no live test of Any Event; the payload tests did not tell two payloads of one webhook apart. | All added (`64ae6a3`, `acb0dd6`). |

One thing went beyond what either review asked. A `delete` that throws was read in n8n's source: the workflow is deactivated, but n8n 1.85.0 keeps the address registered and goes on starting the workflow. So `delete` no longer throws at all (`64ae6a3`).

## Still open

- **Not run in a real n8n editor, nor on n8n 1.85.** Unseen there: `rawBody` as n8n hands it over, the 401 as it is really sent, the separate static data of the test listener, and the removal of the test webhook after a test.
- **The live tests on a Linux CI runner** are not tried. They are not part of the CI.
- **The clocks.** The 300 seconds assume that the clocks of both servers agree within minutes.
- **After n8n's address changes**, the old webhook has to be deleted in Firefly III by hand. The error says so.
- **A webhook can stay in Firefly III after a deactivation**: when the server cannot be reached then, or webhooks are turned off. Only the log of n8n says so. The next activation uses the webhook again.
- **The modes n8n runs the methods in** (`manual` for a test listener) were read in n8n's source, 1.85.0 and the newest, not seen in a running n8n. If a test listener ever ran in another mode, its messages would be refused with 401.
- **A message can be repeated within Max Signature Age** by someone who can read the traffic. Not prevented; the README names `https://` and `messageId`.
- **A message that is lost on newer versions** when the host of n8n does not resolve at the time of sending cannot be seen by the node.
