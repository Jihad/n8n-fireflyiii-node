# n8n-nodes-fireflyiii

An [n8n](https://n8n.io/) community node for [Firefly III](https://www.firefly-iii.org/), the self-hosted personal finance manager. It reads and writes transactions, accounts, budgets, bills, rules and the other records of Firefly III, and its trigger starts a workflow when something changes in Firefly III.

> **Version 2 is not compatible with version 1.** A Firefly III node saved by version 1 stops with a message that says so, and has to be replaced by a new node. Read the [upgrade guide](MIGRATION.md) before you update. To stay on version 1, install `n8n-nodes-fireflyiii@1.1.1`.

## Installation

Install `n8n-nodes-fireflyiii` as the [n8n documentation for community nodes](https://docs.n8n.io/integrations/community-nodes/installation/) describes.

|             | Version                                          |
| ----------- | ------------------------------------------------ |
| n8n         | 1.93 or later (tested with 1.85.0 and 3.5.6)     |
| Firefly III | 6.4.0 or later (tested against 6.4.0 and 6.7.17) |

The node itself runs on n8n 1.85 and later. But n8n 1.85 to 1.92 can no longer install a community node from the interface: their installer also fetches the newest `n8n-workflow`, which those versions cannot build. There, install it by hand in `~/.n8n/nodes` with `npm install n8n-nodes-fireflyiii --legacy-peer-deps` and restart n8n.

Until n8n has verified this package, n8n 3.0 and later install it only when `N8N_UNVERIFIED_PACKAGES_ENABLED=true` is set in the environment of n8n. Without it, the install is refused as "not vetted for installation".

## Credentials

There are two. Both take the **Base URL** of your Firefly III, for example `https://firefly.example.com`, and both have **Ignore SSL Issues** for a self-signed certificate.

### Firefly III API (access token)

The simpler one, and the default of a new node.

1. In Firefly III, open **Options > Profile > OAuth** and create a **Personal Access Token**.
2. In n8n, create a **Firefly III API** credential and paste the token into **Access Token**.

When a proxy with its own login stands in front of Firefly III, such as Cloudflare Access or Authelia, add what the proxy needs under **Custom Headers** (for Cloudflare Access: `CF-Access-Client-Id` and `CF-Access-Client-Secret`).

### Firefly III OAuth2 API

1. In n8n, create a **Firefly III OAuth2 API** credential and copy its **OAuth Redirect URL**.
2. In Firefly III, open **Options > Profile > OAuth**, create a client and give it that redirect URL.
3. Back in n8n, fill in the **Client ID** and **Client Secret** of the client.
4. **Authorization URL** is the Base URL followed by `/oauth/authorize`. Your browser opens it.
5. **Access Token URL** is the Base URL followed by `/oauth/token`. The n8n server calls it, so inside a Docker network it may need another host than the Authorization URL.

When connecting fails:

- The redirect URL comes from n8n's `WEBHOOK_URL` setting (`N8N_WEBHOOK_URL` on n8n 3). Behind a reverse proxy it must be the public address of n8n.
- For the n8n server in a container, `localhost` in the Access Token URL is the container itself, not the machine Firefly III runs on.
- A proxy with its own login in front of Firefly III, or Firefly III set to `AUTHENTICATION_GUARD=remote_user_guard`, breaks the OAuth2 steps. Use the access token credential there.

## Operations

The **Firefly III** node has nineteen resources:

| Resource             | Operations                                                             |
| -------------------- | ---------------------------------------------------------------------- |
| **Account**          | Create, Delete, Get, Get Many, Search, Update                          |
| **Attachment**       | Create, Delete, Download, Get, Get Many, Update                        |
| **Available Budget** | Get, Get Many                                                          |
| **Bill**             | Create, Delete, Get, Get Many, Update                                  |
| **Budget**           | Create, Delete, Get, Get Many, Update                                  |
| **Budget Limit**     | Create, Delete, Get, Get Many, Update                                  |
| **Category**         | Create, Delete, Get, Get Many, Update                                  |
| **Currency**         | Create, Delete, Get, Get Many, Update                                  |
| **Exchange Rate**    | Create, Delete, Get, Get Many, Set Many, Update                        |
| **Object Group**     | Delete, Get, Get Many, Update                                          |
| **Piggy Bank**       | Create, Delete, Get, Get Events, Get Many, Update                      |
| **Recurrence**       | Create, Delete, Get, Get Many, Trigger, Update                         |
| **Report**           | Export Data, Get Chart, Get Insight, Get Summary                       |
| **Rule**             | Create, Delete, Get, Get Many, Test, Trigger, Update                   |
| **Rule Group**       | Create, Delete, Get, Get Many, Test, Trigger, Update                   |
| **System**           | Get Current User, Get Info, Run Cron Jobs                              |
| **Tag**              | Create, Delete, Get, Get Many, Update                                  |
| **Transaction**      | Create, Delete, Delete Split, Get, Get Links, Get Many, Search, Update |
| **Transaction Link** | Create, Delete, Get, Get Many, Update                                  |

The node runs an operation once for every input item, and can be used as a tool by an AI agent.

- **Choosing a record.** A record is picked from a searchable list or given by its ID. An expression goes into the **By ID** mode of the field.
- **Lists.** **Return All** or **Limit** says how many records come back. The node reads the pages itself and returns one item per record.
- **Output.** On the operations that read: **Simplified** (the default) gives the ID and the fields of a record, without the fields that are `null`, **Raw** gives the record as the API sends it, and **Selected Fields** only the fields you name.
- **Updates** send only the fields you add. A field that is added and left empty is cleared, where Firefly III can clear it.
- **Dates** take `{{ $now }}`, `{{ $today }}` and JavaScript dates, and are read in the timezone of the workflow.
- **Files.** Attachment → Download and Report → Export Data put the file into a binary field of the item. Attachment → Create takes it from one.
- **Errors** show the message of Firefly III. When the node is set to continue on error, one failing item does not stop the others: it goes to the error output with the reason.

## Firefly III Trigger

A second node. It starts a workflow when something changes in Firefly III. Activating the workflow creates a webhook in Firefly III, and deactivating it deletes the webhook: nothing is set up by hand.

- **Events**: Any Event; Transaction Created, Updated or Deleted; Budget Created, Updated or Deleted; Budget Limit Created or Updated.
- **Payload**: The Record (the transaction with its splits, the budget or the budget limit), Accounts of the Transaction, or Nothing.
- **Options**: Output (Simplified or Raw), Split Out Splits (one item per split), Max Signature Age.

Before you use it:

- **Turn webhooks on in Firefly III.** They are off by default. Up to 6.4.x, set `ALLOW_WEBHOOKS=true` in the environment of the server and restart it. In newer versions an administrator turns them on in the settings of the administration. While they are off, activating the workflow fails with "Firefly III has no webhooks (HTTP 404)". n8n 3 reports that a moment after the activation and leaves the workflow marked as active: once webhooks are on, deactivate it and activate it again.
- **Firefly III must be able to reach n8n.** The webhook is created with n8n's own webhook address, so n8n's `WEBHOOK_URL` (`N8N_WEBHOOK_URL` on n8n 3) must be an address the Firefly III server can open. `http://` is fine, a redirect on the way is not. From Firefly III in a container, `localhost` is that container. Newer versions refuse an address whose host does not resolve to an IPv4 address on the Firefly III server.

How it behaves:

- **Every message is checked.** Firefly III signs each message with the secret of the webhook, and the node refuses a message whose signature does not match. This cannot be turned off. A message whose signature is older than Max Signature Age (300 seconds) is refused as well, so the clocks of the two servers must roughly agree; 0 turns the check of the age off. Within that time, a message that someone read on its way could be sent a second time: give n8n an `https://` address. Every item has the `messageId` of its message, which stays the same when a message is sent again.
- **A message normally arrives within a second.** One that was refused or failed is sent again only when something else happens in Firefly III or when its cron job runs, three times in all. Firefly III lists the messages of a webhook, with what went wrong, under Webhooks. With more than five active webhooks on a server, messages wait for the cron job.
- **A deleted transaction** comes without its splits on newer versions of Firefly III.
- **A budget limit.** Firefly III 6.4.0 sends the limit when one is created or changed, and nothing when it is deleted. Newer versions send the budget in place of the limit, and send it when a limit is deleted as well, under the same event.
- **When the address of n8n changes**, the webhook that the old address created stays in Firefly III. The node says so when the workflow is activated; delete that webhook in Firefly III under Webhooks.
- **The node deletes its own webhook only.** One that was changed in Firefly III to send to another address is left alone. When Firefly III cannot be reached while the workflow is deactivated, or webhooks are turned off there, the webhook stays as well, and the log of n8n says so. The next activation uses it again; if there is none, delete it in Firefly III under Webhooks.

## Example workflows

### Record an expense

A Firefly III node that creates a withdrawal dated now. Copy the JSON and paste it onto the canvas of n8n, choose your credential in the Firefly III node, and put two accounts of your own in place of the names.

```json
{
  "nodes": [
    {
      "parameters": {},
      "name": "Start",
      "type": "n8n-nodes-base.manualTrigger",
      "typeVersion": 1,
      "position": [0, 0]
    },
    {
      "parameters": {
        "resource": "transaction",
        "operation": "create",
        "type": "withdrawal",
        "date": "={{ $now }}",
        "amount": "12.50",
        "description": "Groceries",
        "source": { "__rl": true, "mode": "name", "value": "Checking Account" },
        "destination": { "__rl": true, "mode": "name", "value": "Supermarket" },
        "additionalFields": {
          "category": { "__rl": true, "mode": "name", "value": "Food" }
        }
      },
      "name": "Create a withdrawal",
      "type": "n8n-nodes-fireflyiii.fireflyiii",
      "typeVersion": 2,
      "position": [220, 0]
    }
  ],
  "connections": {
    "Start": { "main": [[{ "node": "Create a withdrawal", "type": "main", "index": 0 }]] }
  }
}
```

The item that comes out is the new transaction: `{{ $json.id }}` is its ID, and `{{ $json.transactions[0].amount }}` the amount of its first split.

### One split per line of a receipt

Transaction → Create with **Input Mode** set to **JSON** takes the splits from an expression, so the input decides how many there are. With an item such as `{ "store": "Market", "date": "2026-01-31", "items": [{ "name": "Bread", "price": 2.5 }, { "name": "Milk", "price": 1.2 }] }`, set **Group Title** to `{{ $json.store }}` and **Splits (JSON)** to:

```
{{ $json.items.map((item) => ({
  type: 'withdrawal',
  date: $json.date,
  amount: item.price,
  description: item.name,
  source_id: '1',
  destination_name: $json.store,
})) }}
```

The splits are in the field names of the Firefly III API; `source_id` is the ID of the account that pays.

### Start a workflow when a transaction is created

Add **Firefly III Trigger**, set **Events** to **Transaction Created**, and connect the nodes that should run, for example one that sends a message. Each item is the new transaction: `{{ $json.transactions[0].description }}` is the description of its first split and `{{ $json.transactions[0].amount }}` its amount. With **Split Out Splits** in the options, each split is an item of its own, and the same fields are `{{ $json.description }}` and `{{ $json.amount }}`. What Firefly III needs for this is under "Before you use it" above.

## Upgrading from version 1

Nothing is converted: each Firefly III node of a workflow has to be replaced by a new one, and the output has another shape. [MIGRATION.md](MIGRATION.md) lists where each of the 89 actions of version 1 went.

## Development

```bash
pnpm install
pnpm build        # compile to dist/
pnpm dev          # n8n with this node linked
pnpm lint && pnpm typecheck && pnpm test
pnpm test:live    # runs the node against Firefly III 6.4.0 and the latest version in Docker
```

Changes are listed in the [changelog](CHANGELOG.md).

## License

[MIT](LICENSE.md)
