# Version 2, slice 6 (trigger): design note

Date: 2026-12-11. Status: draft, written before the slice starts. Design: `DESIGN_V2.md`, section 14, slice 6.

Everything under "What the servers do" was seen on Firefly III 6.4.0 and 6.7.17 (`fireflyiii/core:latest` on 2026-12-11), through the API, on fresh servers started like `test/live/servers.mjs` with `ALLOW_WEBHOOKS=true`. Requests were captured by a listener on the macOS host, reached from the containers as `host.docker.internal`. Same on both versions unless a version is named. "Source" means read in the image's PHP code, not seen on the wire.

n8n facts come from `n8n-core` 3.5.5 and `n8n-workflow` 3.5.3 (installed), from n8n's server code on GitHub (`n8n-io/n8n`, `master` on 2026-12-11), and from a throwaway trigger in JavaScript that ran inside n8n-core's real `HookContext` and `WebhookContext` against both servers (section 5). Lint facts come from `@n8n/eslint-plugin-community-nodes` 1.5.1 (through `@n8n/node-cli` 1.5.5) and `@n8n/scan-community-package` 1.6.1.

## 1. What is added

A second node in the package: **Firefly III Trigger** (`fireflyiiiTrigger`, class `FireflyiiiTrigger`, file `nodes/FireFlyIII/FireflyiiiTrigger.node.ts`, codex `FireflyiiiTrigger.node.json` with `"node": "n8n-nodes-fireflyiii.fireflyiiiTrigger"`). When the workflow is activated it creates a webhook in Firefly III, when it is deactivated it deletes it, and each delivery starts the workflow once its signature is checked. Same two credentials as the action node.

## 2. Firefly III: what the servers do

### Turning webhooks on

| The server | Consequence for the node |
|---|---|
| 6.4.0: only the environment variable `ALLOW_WEBHOOKS=true` turns them on. Every `/webhooks` endpoint answers 404 `"Resource not found"` otherwise; the controller's own text "Webhooks are not enabled." is lost. `configuration.allow_webhooks` is not in `/configuration` and cannot be set by API. | The node cannot tell "off" from a wrong URL. On a 404 from `POST /webhooks` the error says: webhooks are probably off; set `ALLOW_WEBHOOKS=true` (6.4.0) or turn them on under Administration. |
| 6.7.17: the admin setting `configuration.allow_webhooks` decides; `ALLOW_WEBHOOKS` is only its default (`config/firefly.php`: "no longer used, only for default"). It can be changed in the web interface or with `PUT /api/v1/configuration/configuration.allow_webhooks {"value": true}`. Off gives the same plain 404. | The README names both places. The node does not change the setting. |
| Sending is gated by the same switch (source). | Turning webhooks off silently stops deliveries; nothing reaches n8n. |

### Endpoints and fields

| The server | Consequence for the node |
|---|---|
| `GET/POST /webhooks`, `GET/PUT/DELETE /webhooks/{id}`, `POST /webhooks/{id}/submit`, `POST /webhooks/{id}/trigger-transaction/{groupId}`, `GET /webhooks/{id}/messages[/{mid}[/attempts[/{aid}]]]`, `DELETE` on a message and an attempt. | The node uses list, create, update and delete. |
| Create and update take only the plural lists `triggers`, `responses`, `deliveries`. The singular `trigger`, `response`, `delivery` give 422 "You must not submit anything in field.", on both. The specification still lists the singular ones as required. | Send the plural lists. |
| Names only: `STORE_TRANSACTION` works, `store_transaction` and `100` give 422. | Option values are the names. |
| Triggers (both): `ANY`, `STORE_TRANSACTION`, `UPDATE_TRANSACTION`, `DESTROY_TRANSACTION`, `STORE_BUDGET`, `UPDATE_BUDGET`, `DESTROY_BUDGET`, `STORE_UPDATE_BUDGET_LIMIT`. Up to 10. Responses: `TRANSACTIONS`, `ACCOUNTS`, `BUDGET`, `RELEVANT`, `NONE`, exactly one. Deliveries: `JSON` only. | Eight events, one payload choice, delivery fixed to `JSON`. |
| `ANY` with another trigger: 422 "If you select the "Any event"-trigger, you may not select any other triggers." Forbidden pairs (422 "cannot be combined"): `ANY` with `TRANSACTIONS`, `ACCOUNTS`, `BUDGET`; transaction triggers with `BUDGET`; budget triggers with `TRANSACTIONS`, `ACCOUNTS` (`config/webhooks.php`). | The node checks these before the request and names the conflict. |
| `RELEVANT` sends the transaction for a transaction event and the budget (or budget limit) for a budget event, on both. The message's `response` field then says `RELEVANT`. | Offer `RELEVANT` instead of `TRANSACTIONS` and `BUDGET`. Shape the output by the message's `trigger`, never by its `response`. |
| `title` is required on create and unique per user (422 "This name is already in use."). A deleted webhook is soft-deleted (`deleted_at`) and no longer blocks its title. | The title is built from the URL's role (section 5), so production and test never collide. |
| `active` defaults to **false**. Left out, the webhook exists and never fires. | Always send `active: true`. |
| Two webhooks may share a URL (different titles). | The node finds its webhook by URL, not only by ID. |
| The reply is HTTP 200 (not 201) with `data.attributes` holding `active`, `title`, **`secret`** (24 characters), `triggers`, `responses`, `deliveries`, `url`. `GET /webhooks` and `GET /webhooks/{id}` return the secret as well. | The secret is read from the create reply, and can be read again at any time. |
| **Update needs `triggers`, `responses` and `deliveries` every time** (422 otherwise), on both. `title`, `url`, `active` are optional. `secret: true` is accepted and ignored: the secret cannot be rotated through the API (the repository supports it, the request class never passes it). | Every update sends the full body. |
| Unknown webhook ID: 6.4.0 answers 404; **6.7.17 answers 401 "Unauthenticated."** to `GET`, `PUT` and `DELETE` (`Webhook::routeBinder` throws `AuthenticationException`). Other resources answer 404 on both. | Do not decide "deleted by hand" from the status of `GET /webhooks/{id}`. Read `GET /webhooks` and look for the ID. On delete, treat 404 and 401 as "already gone". |
| `trigger-transaction` gives HTTP 500 on 6.4.0 (`setTrigger(): ... null given`). On 6.7.17 it gives 204 and sends one message per trigger of the webhook, labelled with that trigger. `submit` gives 204 and sends nothing for messages that failed before (it only takes `errored = 0`). | Neither is used by the node. `trigger-transaction` is useful in live tests on newer versions only. |

### Which URLs are accepted

`url` must pass `url:<valid_url_protocols>`. 6.7.17 adds `IsValidWebhookUrl` (absent on 6.4.0, present since 6.6.0 per the audit), which resolves the host with `gethostbyname` (IPv4 only): `127.0.0.0/8` is allowed, any other reserved range is refused, private ranges are allowed.

| URL | 6.4.0 | 6.7.17 |
|---|---|---|
| `http://…` and `https://…`, with a port, query or user info | 200 | 200 |
| `http://localhost:47801/x`, `http://127.0.0.1:47801/x` | 200 | 200 |
| `http://10.0.0.5/x`, `http://192.168.1.10:5678/x`, `http://172.17.0.1:5678/x` | 200 | 200 |
| `http://host.docker.internal:5678/webhook-test/abc/webhook` | 200 | 200 |
| `http://n8n:5678/x` (a name that does not resolve in the container), `http://does-not-exist.invalid/x` | 200 | 422 "The URL must point to a valid IP address." |
| `http://169.254.169.254/x`, `http://0.0.0.0/x`, `http://[::1]/x` | 200 | 422 (same) |
| `ftp://example.com/x` | 200 | 200 |
| `mailto:a@example.com` | 422 | HTTP 500 |

Consequences: HTTPS is not needed (the specification's "Has to start with `https`" is wrong). n8n on a private network works if its name resolves to an IPv4 address inside the Firefly III container. On 6.7.17 a Docker service name works only when both containers share a network; an IPv6-only host is refused. `localhost` in a Firefly III container is the container itself. On 6.7.17 the same check runs again at send time (source).

### When a message is sent

| The server | Consequence for the node |
|---|---|
| Storing, updating or deleting a transaction or budget creates one message per active matching webhook, then fires a "send" event. Messages go out at once, after the API reply (`dispatch(...)->afterResponse()` on the default `sync` queue). The default Docker image runs no cron and no queue worker, and needs none for this. | Deliveries arrive within a second of the change. |
| **One "send" event sends at most 5 unsent messages, of all webhooks of all users** (`splice(0, 5)`). With 7 active webhooks, 5 got the message and 2 waited for the next event. Seen on both. | With more than five active webhooks on a server, deliveries lag behind by one or more events. The README says so. Live tests must keep their own webhooks few. |
| 6.7.17: a deleted budget creates its message but fires no "send" event, so it waits for the next event (seen; 6.4.0 sent it at once). | Documented. |
| The cron job sends waiting messages: `php artisan firefly-iii:cron --force --send-webhook-messages`, or `GET /api/v1/cron/{STATIC_CRON_TOKEN}`; without `--force` at most once per 10 minutes. | The live tests flush with the artisan command. The README points users with a backlog to Firefly III's cron job. |
| A reply other than 2xx (500 and 401 tried) marks the message `errored` with an attempt (`status_code`, logs). It is retried only when a later event fires, at most 3 attempts in all; then it stays unsent. Each attempt is signed again with a new timestamp (source; a retried message passed the check in section 5). | A rejected delivery is retried twice, on later events. The node needs no idempotency of its own; the message `uuid` is the same on every attempt. |
| A redirect: 6.4.0 follows it as a **GET** (the body is dropped, the `Signature` header kept). 6.7.17 does not follow it (`allow_redirects: false`) and records the message as sent. | n8n must be addressed directly, not through a redirecting proxy. |
| `timeout` and `connect_timeout` are sent as HTTP headers, so no timeout applies. A reply after 20 s was accepted; the API call that caused the message was not slowed. | n8n may answer after the workflow starts (`responseMode: onReceived`). |
| Failed attempts are visible at `GET /webhooks/{id}/messages` (`sent`, `errored`) and `/messages/{mid}/attempts`. A successful send leaves no attempt. | The README tells users where to look. |

### Deleting, deactivating, changing

| The server | Consequence for the node |
|---|---|
| Delete removes the webhook's messages first (`WebhookRepository::destroy`), so nothing in flight is sent. `GET /webhooks/{id}/messages` then gives 404 (6.4.0) or 401 (6.7.17). | Deactivating the workflow is final. |
| Deactivate (`active: false`): no new messages; **a message already waiting is still sent** (seen with a backlog on both). | Do not use deactivation to pause. |
| Changing `url`: a waiting message goes to the **new** URL (seen on both); its body keeps the old `url`. | The node never changes the URL of a webhook; it creates one per URL. |

### The request

`POST` to the webhook's URL, on both versions:

```
content-type: application/json
accept: application/json
signature: t=1796998830,v1=a75d9376…22c16e3
connect_timeout: 3.14
user-agent: FireflyIII/6.7.17
timeout: 10
content-length: 1649
```

The body is PHP's `json_encode` with default flags: `/` is sent as `\/`, and non-ASCII as `\uXXXX`. Every message has `uuid`, `user_id`, `user_group_id`, `trigger`, `response`, `url`, `version` (`"v0"`, while the header says `v1`) and `content`:

| Response | `content` |
|---|---|
| `TRANSACTIONS`, or `RELEVANT` on a transaction event | The transaction group: `id` (a number), `created_at`, `updated_at`, `user` (a number), `group_title`, `transactions` (the splits, 56 keys each, the same on both versions), `links`. Not the API's `{type, id, attributes}` shape. One message per group, whatever the number of splits. |
| `ACCOUNTS` | An array of every account of the group's splits (source and destination, without duplicates), each as `GET /accounts/{id}` attributes plus `id`. Two for one withdrawal. |
| `BUDGET`, or `RELEVANT` on a budget event | The budget (`STORE_`, `UPDATE_`, `DESTROY_BUDGET`) or the budget limit (`STORE_UPDATE_BUDGET_LIMIT`) as the API's attributes plus `id`. |
| `NONE` | `[]` |

**On `DESTROY_TRANSACTION`, 6.7.17 sends `transactions: []`; 6.4.0 still sends the splits.**

Trimmed example (6.7.17, one split, `STORE_TRANSACTION`):

```json
{"uuid":"3ec8991b-de1e-4e0b-a890-4623f9d4f5fc","user_id":1,"user_group_id":1,"trigger":"STORE_TRANSACTION","response":"TRANSACTIONS","url":"http:\/\/host.docker.internal:47801\/p1","version":"v0",
 "content":{"id":1,"created_at":"2026-12-11T14:20:30+00:00","updated_at":"2026-12-11T14:20:30+00:00","user":1,"group_title":null,
  "transactions":[{"user":1,"transaction_journal_id":"1","type":"withdrawal","date":"2026-12-01T00:00:00+00:00","order":0,"currency_code":"EUR","currency_symbol":"€","amount":"12.50","foreign_amount":null,"description":"One split \/ café \"x\"","source_id":"1","source_name":"Hook checking v1","destination_id":"2","destination_name":"Shop","budget_id":"","category_id":"","tags":[],"notes":null, "…": "45 more keys"}],
  "links":[{"rel":"self","uri":"\/transactions\/1"}]}}
```

Two splits: the same with two entries in `transactions` and `group_title` set. Update: the same with `UPDATE_TRANSACTION`. Delete on 6.7.17:

```json
{"uuid":"0ddb746e-…","user_id":1,"user_group_id":1,"trigger":"DESTROY_TRANSACTION","response":"TRANSACTIONS","url":"…","version":"v0","content":{"id":1,"created_at":"…","updated_at":"…","user":1,"group_title":null,"transactions":[],"links":[{"rel":"self","uri":"\/transactions\/1"}]}}
```

`NONE` (complete; used as unit test vectors in section 8):

```json
{"uuid":"cb966667-8110-4b31-af24-79d3c9f8a2d7","user_id":1,"user_group_id":1,"trigger":"STORE_TRANSACTION","response":"NONE","url":"http:\/\/host.docker.internal:47801\/none0","version":"v0","content":[]}
```

### The signature

| The server | Consequence for the node |
|---|---|
| Header `Signature`, format `t=<unix seconds>,v1=<64 lower-case hex>`. | Parse with `/^t=(\d+),v1=([0-9a-f]{64})$/`. Anything else is rejected. |
| `hex(HMAC-SHA3-256(key = secret, message = t + "." + rawBody))`; the secret is used as text. Same on both versions (`Sha3SignatureGenerator`). | Recomputed for 8 captured requests (4 per version): all matched. |
| Re-encoding the parsed body (`JSON.stringify(JSON.parse(raw))`) never matched, because of `\/` and `\uXXXX`. | Verify over the raw bytes only. |
| `t` is the time of each attempt, not of the event. | A freshness check of a few minutes does not break retries. |

## 3. SHA-3 under the package's rules

| Fact | Seen how |
|---|---|
| `import { createHmac, timingSafeEqual } from 'node:crypto'` and `from 'crypto'` pass `pnpm lint` (strict, cloud checks on). `crypto` and `node:crypto` are on the allow-list of `@n8n/community-nodes/no-restricted-imports`, next to `n8n-workflow`, `lodash`, `luxon` and a few others. Every other `node:*` module is refused. | Scratch files under `nodes/`, and the rule's source. |
| The global `crypto.subtle` also passes lint. `globalThis` is refused (`no-restricted-globals`), and so are `process`, `setTimeout`, `setInterval`, `setImmediate` and their clear functions, `global`, `__dirname`, `__filename`. `Buffer` is not restricted. | Same. |
| `@n8n/scan-community-package@1 .` passes a package whose trigger `require`s `node:crypto`, and fails it for `fs` and `process`. | A copy of the package with the prototype trigger in `dist/`. |
| `createHmac('sha3-256', …)` works on Node 20.20, 22.24, 24.24 and 26.14 (OpenSSL), and gives the same value everywhere. | `docker run node:<v>-alpine`. |
| WebCrypto `HMAC` with `SHA3-256`: "Unrecognized algorithm name" on Node 20 and 22; works on 24.24 and 26.14 (experimental warning on 26). | Same. |
| n8n's own triggers (GitHub, WooCommerce, Cal) verify with `createHmac` from `crypto`. | GitHub, `packages/nodes-base`. |
| A Keccak in plain code (32-bit lanes, no imports) is 24 dense lines, about 90 formatted TypeScript lines. It matched the NIST values for `""` (`a7ffc6f8…434a`) and `"abc"` (`3a985da7…1532`) and `node:crypto` for random inputs and keys of 0 to 100 000 bytes. HMAC over 100 kB: 5 ms, against 0.12 ms with `node:crypto`. | Scratch script, Node 26. |

**Recommendation: `createHmac('sha3-256', secret)` and `timingSafeEqual` from `node:crypto`**, in one helper (`helpers/signature.ts`). No Keccak. `CLAUDE.md` must then say "no Node built-in module except `crypto`". The Keccak stays a fallback if n8n Cloud ever drops `crypto` from its allow-list.

## 4. n8n: shape of the trigger

| Fact | Source |
|---|---|
| A webhook trigger has `group: ['trigger']`, `inputs: []`, `webhooks: [{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' }]`, `webhookMethods.default.{checkExists, create, delete}` each `(this: IHookFunctions) => Promise<boolean>`, and `webhook(this: IWebhookFunctions): Promise<IWebhookResponseData>`. | `n8n-workflow` 3.5.3 `interfaces.d.ts` (`WebhookSetupMethodNames`, `webhookMethods`); GitHub trigger. |
| Lint, error level: `trigger-node-conventions` (class name ends in `Trigger` → `name` ends in `Trigger`, `displayName` contains it, `inputs: []`), `webhook-lifecycle-complete` (all three methods), `node-registration-complete` (listed in `package.json` `n8n.nodes`), `codex-node-name`, `no-credential-reuse`, `node-usable-as-tool` (a trigger must **not** set `usableAsTool`). | Plugin 1.5.1 sources. |
| Activation runs `checkExists`, then `create` when it returned false; deactivation runs `delete`. An error in either fails the activation with its message. | `webhook.service.ts` `createWebhookIfNotExists`, `webhook-trigger-registrar.ts`. |
| Static data is saved after activation and after deactivation. | `active-workflow-manager.ts` `addWebhooks`, `clearWebhooks` (`saveStaticData`). |
| "Listen for test event" runs the same methods with `mode: 'manual'`, and `getNodeWebhookUrl('default')` then returns the **test URL** (`webhookTestBaseUrl`, path `/webhook-test/`). The test webhook is deleted after the event or the timeout. The test run works on a copy of `workflow.staticData`, which already holds the production entries of an active workflow (`setTestStaticData`). | `hook-context.js` (n8n-core 3.5.5), `test-webhooks.ts`; exercised in section 5. |
| The raw body is `this.getRequestObject().rawBody` (a `Buffer`, typed by n8n-workflow on `IncomingMessage`). n8n reads it before `webhook()` runs (`parseRequestBody` → `parseBody` → `readRawBody`) and also sets `body` for `application/json`. | `webhook-helpers.ts`, `middlewares/body-parser.ts` (master). |
| To refuse a request: `this.getResponseObject().status(401).send('…').end()` and return `{ noWebhookResponse: true }`; the workflow does not start. Returning `{ workflowData }` starts it and n8n answers 200 itself in `onReceived` mode. | GitHub trigger, `handleImmediateWebhookResponse`. |

Assumptions, not checked: that n8n 1.85 (the oldest supported) fills `rawBody` the same way and keeps test static data apart the same way; the code above is current `master`. That the whole path works in the editor (`pnpm dev`): not run.

## 5. Lifecycle, static data and the prototype

A throwaway trigger (plain JavaScript, using the built transport) was run inside `HookContext` and `WebhookContext` from n8n-core 3.5.5, against both servers, with `webhookBaseUrl` pointing at a host listener that fed each delivery into `webhook()`.

The first version stored one `{ webhookId, secret }` and dropped it when the stored webhook's URL was not the current one. **Listening for a test event on an active workflow then wiped the production entry, and the next production delivery was refused.** Static data must be keyed by URL.

Design that passed on both versions:

- Static data (`getWorkflowStaticData('node')`): `{ webhooks: { [url]: { id, secret } } }`. At most two entries: production and test.
- `checkExists`: no entry for the current URL → false. Otherwise read `GET /webhooks` (all pages) and find the entry's ID with the same `url`. Not found → drop the entry, false. Found → copy its current `secret` into the entry (this picks up a secret changed by hand), and return true only if it is active and its triggers and response equal the node's parameters; false makes `create` update it.
- `create`: read `GET /webhooks`; if one has the current URL, `PUT` the full body to it (adopts a webhook whose static data was lost, and applies changed parameters); otherwise `POST`. Store `{ id, secret }` under the URL. Title: `n8n: <workflow name> / <node name> (<workflow id>[, test])`, cut to 255 characters; "test" when the URL is the test URL.
- `delete`: if there is an entry for the current URL, `DELETE /webhooks/{id}`; 404 and 401 count as done. Drop the entry. Return true.
- `webhook()`: accept the signature if it matches the secret of any stored entry.

Seen, on 6.4.0 and 6.7.17: production and test webhooks side by side, each with its own secret; a delivery of a transaction with two splits accepted (one item, `transactions.length === 2`); a forged signature answered 401; a webhook deleted by hand was recreated on the next activation; with the static data cleared, `create` adopted the existing webhook by URL instead of failing on the title; changing the events made `checkExists` false and `create` updated the webhook in place; a message refused in an earlier run was retried on a later event with a new signature and accepted.

Why `GET /webhooks` instead of `GET /webhooks/{id}`: 6.7.17 answers 401 for an unknown ID, which looks like a bad token.

## 6. Parameters and output

Follows design sections 4 and 6.

- **Authentication**: Access Token (default) or OAuth2, with the same two credentials and display options as the action node.
- **Events** (`events`, multi-options, required): Transaction Created, Transaction Updated, Transaction Deleted, Budget Created, Budget Updated, Budget Deleted, Budget Limit Created or Updated, Any Event. Values are the trigger names. Any Event alone only.
- **Payload** (`payload`, options): The Record (`RELEVANT`, default), Accounts of the Transaction (`ACCOUNTS`, transaction events only), Nothing (`NONE`). `TRANSACTIONS` and `BUDGET` are not offered: `RELEVANT` gives the same, for every event.
- **Options**: Output (Simplified default, Raw), Split Out Splits (as in Transaction), Max Signature Age in seconds (default 300; 0 turns the timestamp check off).
- The signature is always checked; there is no switch. The node manages the secret itself, so a failure means something between the two altered or forged the request.

Output, one execution per message:

| Payload | Simplified | Raw |
|---|---|---|
| Record, transaction event | One item: the group's fields without `links` and without `null` keys, `id` as a string (as the action node returns it), splits in `transactions`, plus `event` (the trigger name) and `messageId` (the `uuid`). With Split Out Splits: one item per split with the group's `id`, `group_title`, `event`, `messageId`. A deleted transaction on newer versions has no splits: one item without them. | One item: the message body as received. |
| Record, budget event | One item: the budget or budget limit, plus `event` and `messageId`. | Same as above. |
| Accounts | One item per account, plus `event` and `messageId`. | Same as above. |
| Nothing | One item `{ event, messageId }`. | Same as above. |

Answers to Firefly III: a valid request → 200, from n8n. No `Signature` header, an unknown format, no stored secret, or a mismatch → 401 `Signature check failed`. A timestamp older or newer than the maximum age → 401 `Signature too old`. Firefly III records the 401 and retries twice on later events; then it gives up.

## 7. Transport and credentials

- `FireflyContext` becomes `IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions`. Nothing else changes: the transport only calls `getNodeParameter(name, fallback)` outside an execute context, `getCredentials`, `getNode` and `helpers.httpRequestWithAuthentication`, which `IHookFunctions` has. The prototype called `apiRequest`, `apiRequestNoContent` and `apiRequestAllItems` of the built transport from a `HookContext` unchanged, and read `httpCode` from its errors.
- `webhook()` makes no API call, so `IWebhookFunctions` is not added.
- One addition: on a 404 from `/webhooks`, say that webhooks may be off (section 2).
- The credentials are reused as they are. The trigger lists both, like the action node; `no-credential-reuse` is satisfied because both are in the package.

## 8. Tests

**Unit** (fake context):

- Signature helper against the two real captures below (raw body, header, secret), plus a changed byte, a changed timestamp, an upper-case hex, a missing `v1`, and the age check with an injected "now".

  | Version | Secret | Header | Body |
  |---|---|---|---|
  | 6.4.0 | `AXcCrr0FaveGD3ClruV9EYLO` | `t=1796998877,v1=3e0986c38e164f0c50d5db7b20c80eb461e71908c3044f8bca9673317a82671c` | the `NONE` example in section 2 |
  | 6.7.17 | `5WErGkjmQqTZzjBNmrCbEJEK` | `t=1796998902,v1=730edede747a17f70a1cab0864ec706db2a5cdd73703cfb89586e40b9ac24fc6` | the same with `"uuid":"e3a75329-7966-44bf-9821-35e8162c2eb8"` and `none1` in place of `none0` |

- The body each lifecycle method sends, the checks before it (Any Event alone, forbidden pairs), and output shaping for each payload, including a delete with no splits.

**Integration** (n8n-core): `test/support/n8n-harness.mjs` can drive the trigger; the prototype did exactly this. Add `runHook(setup, method, { isTest })`, which builds `new HookContext(workflow, node, additionalData, isTest ? 'manual' : 'trigger', 'activate', { webhookDescription, node: node.name, workflowId, workflowExecuteAdditionalData: additionalData, isTest })`, and `runWebhook(setup, { headers, rawBody })`, which builds `new WebhookContext(workflow, node, { ...additionalData, httpRequest, httpResponse }, 'trigger', webhookData, [])` with `httpRequest = { headers, header(name), rawBody, body, query: {}, params: {} }` and a recording `httpResponse` (`status`, `send`, `end`). The node needs a `webhookId` and `additionalData` needs `webhookBaseUrl` and `webhookTestBaseUrl`. The workflow needs the node's real description, or n8n drops parameters it does not know. `mock-server.mjs` needs the `/webhooks` routes. This tier cannot cover n8n's HTTP layer (body parsing, the 401 really sent): that is server code, not in `devDependencies`.

**Live** (`test/live/webhook.test.ts`):

- `servers.mjs`: add `ALLOW_WEBHOOKS: 'true'` to the environment; add `--add-host=host.docker.internal:host-gateway` to `docker run` (needed on Linux, where the name is not defined; Docker Desktop on macOS has it already, and accepting the flag there is not checked); return the container name in `LiveServer`, for the cron command.
- The test file starts an HTTP listener on `0.0.0.0` on a free port, hands each request to `runWebhook`, and uses `http://host.docker.internal:<port>/webhook` as `webhookBaseUrl`. On Linux a host firewall may block the containers; 6.7.17 accepts the resulting `172.17.0.1` (seen).
- Scenarios: activate (create), deliveries for create, update and delete of a one-split and a two-split transaction, a budget event, a forged request (401 and a failed attempt in `/messages`), the test URL beside the production one, deletion by hand, deactivate (delete).
- Other live files create transactions at the same time. The listener ignores deliveries of records it did not create, and a missing delivery is flushed with `docker exec <container> php artisan firefly-iii:cron --force --send-webhook-messages` before failing (the 5-per-event limit counts every webhook on the server).

Commands used for this note, short enough to rerun:

```bash
# webhooks on: in a copy of test/live/servers.mjs, add ALLOW_WEBHOOKS: 'true' to `environment`;
# on 6.7.17 they can also be turned on afterwards:
curl -X PUT -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -H 'Accept: application/json' \
  "$URL/api/v1/configuration/configuration.allow_webhooks" -d '{"value":true}'

# capture deliveries on the host (raw body kept as base64)
node -e "require('http').createServer((q,s)=>{const b=[];q.on('data',c=>b.push(c)).on('end',()=>{require('fs').appendFileSync('cap.jsonl',JSON.stringify({h:q.headers,b:Buffer.concat(b).toString('base64')})+'\n');s.end('{}')})}).listen(47801,'0.0.0.0')"

# a webhook to it
curl -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -H 'Accept: application/json' "$URL/api/v1/webhooks" \
  -d '{"title":"capture","url":"http://host.docker.internal:47801/x","triggers":["STORE_TRANSACTION"],"responses":["RELEVANT"],"deliveries":["JSON"],"active":true}'

# recompute the signature of one captured line
node -e "const c=JSON.parse(require('fs').readFileSync('cap.jsonl','utf8').trim().split('\n')[0]);const [,t,v]=/^t=(\d+),v1=(\w+)$/.exec(c.h.signature);console.log(require('crypto').createHmac('sha3-256',process.argv[1]).update(t+'.').update(Buffer.from(c.b,'base64')).digest('hex')===v)" "$SECRET"

# send waiting messages
docker exec <container> php artisan firefly-iii:cron --force --send-webhook-messages
```

## 9. n8n verification of community nodes

The published guidelines allow "a trigger node for the same service alongside the main node", built in the programmatic style, with no external dependencies. The local scanner checks the built JavaScript with the same community lint rules: it passed the package with the prototype trigger and its `node:crypto` import. Nothing else about triggers was found.

## 10. README

- Firefly III 6.4.0 or later with webhooks on (both places, section 2).
- n8n must be reachable from the Firefly III server: HTTP is fine; on 6.7.x the host must resolve to an IPv4 address there; no redirect in between; `localhost` means the Firefly III container.
- n8n's `WEBHOOK_URL` must be the address Firefly III can reach, since that is the URL the node registers.
- More than five active webhooks on one server delay deliveries; Firefly III's cron job sends what waits.
- Deleting a transaction on newer versions sends no splits.
- A failed delivery is retried twice, only when something else happens in Firefly III; see the webhook's messages.

## 11. Open

- Test against n8n 1.85 in a real editor (`pnpm dev`): `rawBody` filled, the 401 really sent, test static data kept apart, the test webhook deleted after the test. **Answered** in real n8n servers, 1.85.0 and 3.5.6, through their REST API (the implementation summary, "In real n8n servers"): all four hold, and the modes are as read in the source. The editor itself is still unseen.
- The live listener on a Linux CI runner. **Still open.**
- The Max Signature Age default (300 s) assumes the clocks of the two servers agree within minutes. **Stays so**; 0 turns the check of the age off.

Answered by the build (2026-12-11, both versions on fresh containers):

- **Budget limits.** 6.4.0 sends `STORE_UPDATE_BUDGET_LIMIT` with the budget limit when one is created or changed (`id` is the limit's, with `budget_id`, `start`, `end`, `amount`), and nothing when one is deleted. 6.7.17 sends it for create, update and delete, each time with the budget and without any field of the limit.
- **`--add-host=host.docker.internal:host-gateway`** is accepted by Docker Desktop (29.10.1). `/etc/hosts` gets an IPv4 entry and an IPv6 one, PHP resolves the IPv4 one, 6.7.17 accepts the URL, and deliveries reach a listener on `0.0.0.0`.
- **The send-time URL check of 6.7.17.** A message whose host does not resolve when it is sent is marked `sent: true, errored: false`, has no attempt, and never arrives, even after the name resolves again. Seen in a side experiment, not pinned by a test.
- **Simplified output.** Only `id` becomes text, as the action node has it; `user` stays a number. Decided before the build.

## 12. What the build found and changed

Facts from 50 captured messages and the tests:

- Every captured signature verified with the scheme of section 4.
- A webhook for `ANY` sends the real event name in `trigger`.
- The `ACCOUNTS` payload of `DESTROY_TRANSACTION` is `[]` on 6.7.17 and two accounts on 6.4.0.
- In a transaction message `id` and `user` are numbers. Accounts, budgets and limits have `id` as text, and `links`.
- 6.7.17 sends `DESTROY_BUDGET` only with the next event or run of the cron job.
- A second webhook with the same title gets 422 "This name is already in use." on both.
- Deleting a webhook twice gives 404 on 6.4.0 and 401 on 6.7.17. n8n repeats a 401 once in a lifecycle method too, so that DELETE goes out twice.
- A delivery the node refuses is recorded by Firefly III as `errored: true`, with an attempt of `status_code: 401`.
- Turning `configuration.allow_webhooks` off on 6.7.17 gives the 404 that the hint explains.
- The lint rule `no-hardcoded-secrets` reads test files as well, so the captured messages are in `test/support/webhook-messages.json`. Their secrets belong to webhooks on containers that no longer exist.
- `node:crypto` passes the lint rules and the scanner, so no SHA-3 of the node's own is needed.
- A synchronous `docker exec` of the cron job blocks a listener in the same process; the live helper uses the asynchronous form.

Built differently from this note:

- **Delete on 401.** The webhook counts as gone only when the list no longer has its ID; otherwise the error is thrown. A plain 401 can be a bad token.
- **`checkExists` compares the title too**, so a renamed workflow updates its webhook.
- **A stored entry whose webhook is gone from Firefly III is dropped**, so that its secret is no longer accepted.
- **An n8n that moved to another address.** The old webhook still has the title, and a POST would get 422. The node stops before the request and names the title. It never retargets or deletes the other webhook, which may belong to a copy of the instance that is in use.
- **The title is cut in the middle**, by code points, so that the `(<workflow id>[, test])` at its end survives the limit of 255.
- **Split Out Splits** gives items with `transaction_id`, as the action node does. A deleted transaction gives `{transaction_id, event, messageId}`.
- **An empty list of accounts** gives one item `{event, messageId}`.
- **Receiving.** A missing raw body is an error that shows, not a 401, after `readRawBody()` was tried. The options are read only after the signature matched. A signed body that is not a JSON object gets 400.
- **The description** has a notice, and Payload is `required: true`, which the scanner asked for.
- **The 404 hint** applies to the path `/webhooks` alone.
- **Test support**: `webhook-routes.mjs` (the `/webhooks` routes of the mock server), `trigger.mjs` (the lifecycle and a delivery inside n8n-core) and `fake-trigger.ts` are new files; `n8n-harness.mjs` got one block.

Changed after the two reviews (2026-12-11), each first checked against the servers or against n8n's source:

- **Delete reads the list first** and deletes only the webhook the list has at the address of the workflow. The stored ID alone is not enough: a webhook that was pointed at another address in Firefly III, or the webhook of another server after the credential was changed, was deleted before (seen on both versions by a reviewer). This replaces "Delete on 401" above: no request is made for an ID the list does not have.
- **Delete never throws.** It writes to the log of n8n and returns `false`, and keeps what it knows. n8n 1.85.0 (`active-workflow-manager.ts`, `clearWebhooks` and `remove`) deactivates the workflow after a `delete` that threw, but skips `deleteWorkflowWebhooks`, so its own registration of the address stays, and `live-webhooks.ts` of that version starts a workflow without asking whether it is active. The newest n8n asks. The webhook that stays in Firefly III is found and used again by the next activation.
- **Webhooks turned off.** With the list first, the 404 of webhooks that are off is no longer taken for a webhook that is gone (`DELETE /webhooks/{id}` answers 404 for both).
- **One secret per address.** The entry of the test address is marked `test: true`, and a message is accepted with the secret of the webhook of its own address only: the marked one when the mode is `manual`, the other one otherwise. The modes were read in n8n 1.85.0 and the newest version: `checkExists` and `create` run in `trigger`, and in `manual` for a test listener (`test-webhooks.ts`); `delete` runs in `internal` for both; a message arrives in `webhook` (`live-webhooks.ts`) or `manual` (`test-webhooks.ts`). The address is not compared at the time of a message: in a webhook call `getNodeWebhookUrl` always gives the production address, and a webhook process whose `WEBHOOK_URL` is not that of the main process would refuse every message.
- **One entry of each kind.** A new entry takes the place of the other entries of its kind, so the secret of an address the workflow had before (n8n moved, the workflow was renamed as the error advises) is no longer accepted.
- **No list of messages already seen.** A message that someone read on its way can be sent again within Max Signature Age. Such a list would be written to the static data on every message, by every webhook process at once, and Firefly III's own second attempt carries a new timestamp anyway. The README says to use `https://`, and that `messageId` stays the same for a message that is sent again.
- **The title** cuts the name of the workflow first and keeps the name of the node, which is what tells two triggers of one workflow apart. This replaces "The title is cut in the middle" above.
- **Simplified** leaves out `bill_id`, `budget_id`, `category_id` and `foreign_currency_id` when they are `""`, as a message has them where the API has `null`.
- **Split Out Splits** takes `'true'` and `'false'` as text, as the action node does, and the subtitle of the node takes one event from an expression.
- **The description** of Budget Limit Created or Updated and of The Record says what newer versions send.
- **Test support.** The harness runs `delete` in the mode `internal` and a message in `webhook`. `openTrigger` saves the static data only when a method changed it, and after an activation that failed runs `delete` on what was saved, as n8n does.
