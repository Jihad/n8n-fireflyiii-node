# Upgrading from version 1 to version 2

Version 2 of `n8n-nodes-fireflyiii` is a rewrite. It is not compatible with version 1, and nothing is converted for you: every Firefly III node in a workflow has to be replaced by a new one. This guide says what changed and where each action of version 1 went.

## Before you update

- **A node saved by version 1 stops working.** After the update it fails with "This node was created with n8n-nodes-fireflyiii 1.x and cannot run on version 2", before anything is sent to Firefly III. When the node is set to continue on error, each item goes to the error output with that message.
- **You can stay on version 1.** 1.1.1 is the last release of version 1 and stays on npm. It gets no further changes. To go back, install `n8n-nodes-fireflyiii@1.1.1`.
- **Version 2 needs n8n 1.93 or later and Firefly III 6.4.0 or later.** It runs on n8n 1.85 to 1.92 as well, but those versions can no longer install a community node from the interface, version 1.1.1 included; the README says how to install one by hand.
- **Your OAuth2 credential keeps working.** It has the same name as before. Version 2 also has a second credential, Firefly III API, for a Personal Access Token. It is the simpler of the two and the default for a new node.

## How to move a workflow

1. Note what each Firefly III node of the workflow does: its resource, its operation and the fields that are filled in.
2. Update the package, and reload the editor. If it still shows the old node, restart n8n: older versions (seen in 1.93.0) keep the old node loaded until then.
3. Add a new Firefly III node next to each old one. Look up its action in the tables below, choose the credential, and fill in the fields.
4. Change the expressions of the nodes that follow: the output has another shape now (see below).
5. Delete the old node.

## What changed everywhere

### Resources and operations

Version 1 followed the sections of the API, with operations such as "Get Transactions" under Accounts, Bills, Budgets, Categories and Tags. Version 2 has one resource per kind of record and the same operations on each: Create, Delete, Get, Get Many, Update. A list "of" something is now a filter. "Accounts API → Get Transactions" is **Transaction → Get Many** with **Filter By: Account**.

### Choosing a record

A record is chosen from a searchable list, or by its ID. An expression goes into the **By ID** mode of the field. A tag is chosen by name or ID, a currency by its code. Where Firefly III accepts a name in place of an ID (the accounts and the category of a transaction, for example), the field has a **By Name** mode as well.

### Output

|               | Version 1                                                                | Version 2                                                                                                                                                                                                                                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A list        | One item that holds the reply of the API: `{ data: [...], meta, links }` | One item per record. **Return All** or **Limit** says how many; the node reads the pages itself.                                                                                                                                                                                                                                                                            |
| A record      | The reply of the API: `{ data: { type, id, attributes, links } }`        | **Output: Simplified** (the default): `id` and the attributes at the top level, without `links` and without fields that are `null`. **Raw** gives the record as the API sends it. **Selected Fields** gives the fields you name. Output is a setting of the operations that read (Get, Get Many, Search, Download). Create and Update return the record as Simplified does. |
| A transaction | The reply of the API                                                     | One item per transaction with its splits in `transactions`. With **Split Out Splits**, one item per split.                                                                                                                                                                                                                                                                  |
| Delete        | The empty reply of the API                                               | `{ "deleted": true }`                                                                                                                                                                                                                                                                                                                                                       |

So in a node that follows, `{{ $json.data[0].attributes.name }}` after a list and `{{ $json.data.attributes.name }}` after one record both become `{{ $json.name }}`, once per record. If a workflow depends on the old form of a record, set Output to Raw where the operation has it: the record is then `{{ $json.attributes.name }}`, still one item per record.

### Fields

- **An update sends only the fields you add.** A field that is added and left empty is cleared, where Firefly III can clear it; where it cannot, the node refuses and says so. Version 1 sent some fields empty when they were left blank, so that renaming a category removed its notes.
- **Dates** take `{{ $now }}`, `{{ $today }}` and JavaScript dates, and are read in the timezone of the workflow.
- **Amounts** are checked before the request: `12,50` is refused and not sent as something else.
- **The Base URL** of the credential may end in `/`, `/api` or `/api/v1`.

### Errors

- One failing item no longer stops the others when the node is set to continue on error. The failed item goes to the error output with the reason.
- An error shows the message of Firefly III. A validation error names the fields that were refused.
- A reply that does not come from the API, such as the login page of a proxy, is an error. Redirects are not followed: if the Base URL starts with `http://` and the server redirects to `https://`, change the Base URL.

## Where each action went

"With" is the setting that selects what the old action did.

### General

| Version 1      | Version 2                               | With                                                 |
| -------------- | --------------------------------------- | ---------------------------------------------------- |
| Search All API | Transaction → Search / Account → Search | Transactions and accounts each have their own Search |
| Insights       | Report → Get Insight                    |                                                      |
| Export Data    | Report → Export Data                    |                                                      |

### About API

| Version 1                           | Version 2                 | With |
| ----------------------------------- | ------------------------- | ---- |
| Get General System Info             | System → Get Info         |      |
| Get Current Authenticated User Info | System → Get Current User |      |
| Cron Jobs Endpoint                  | System → Run Cron Jobs    |      |

### Accounts API

| Version 1        | Version 2              | With                 |
| ---------------- | ---------------------- | -------------------- |
| Get Transactions | Transaction → Get Many | Filter By: Account   |
| Get Attachments  | Attachment → Get Many  | Attached To: Account |
| Get Piggy Banks  | Piggy Bank → Get Many  | Filter By: Account   |
| List Accounts    | Account → Get Many     |                      |
| Create Account   | Account → Create       |                      |
| Get Account      | Account → Get          |                      |
| Update Account   | Account → Update       |                      |
| Delete Account   | Account → Delete       |                      |

### Available Budgets API

| Version 1              | Version 2                   | With |
| ---------------------- | --------------------------- | ---- |
| Get Available Budget   | Available Budget → Get      |      |
| List Available Budgets | Available Budget → Get Many |      |

### Bills API

| Version 1        | Version 2              | With              |
| ---------------- | ---------------------- | ----------------- |
| List Bills       | Bill → Get Many        |                   |
| Get Bill         | Bill → Get             |                   |
| Create Bill      | Bill → Create          |                   |
| Update Bill      | Bill → Update          |                   |
| Delete Bill      | Bill → Delete          |                   |
| Get Attachments  | Attachment → Get Many  | Attached To: Bill |
| Get Rules        | Rule → Get Many        | Filter By: Bill   |
| Get Transactions | Transaction → Get Many | Filter By: Bill   |

### Budgets API

| Version 1                       | Version 2               | With                      |
| ------------------------------- | ----------------------- | ------------------------- |
| List Budgets                    | Budget → Get Many       |                           |
| Get Budget                      | Budget → Get            |                           |
| Create Budget                   | Budget → Create         |                           |
| Update Budget                   | Budget → Update         |                           |
| Delete Budget                   | Budget → Delete         |                           |
| List Budget Limits              | Budget Limit → Get Many | Filter By: Budget         |
| Create Budget Limit             | Budget Limit → Create   |                           |
| Get Budget Limit                | Budget Limit → Get      |                           |
| Update Budget Limit             | Budget Limit → Update   |                           |
| Delete Budget Limit             | Budget Limit → Delete   |                           |
| Get Transactions                | Transaction → Get Many  | Filter By: Budget         |
| Get Attachments                 | Attachment → Get Many   | Attached To: Budget       |
| Get Limit Transactions          | Transaction → Get Many  | Filter By: Budget Limit   |
| List All Budget Limits          | Budget Limit → Get Many |                           |
| Get Transactions Without Budget | Transaction → Get Many  | Filter By: Without Budget |

### Transactions API

| Version 1                            | Version 2                  | With                     |
| ------------------------------------ | -------------------------- | ------------------------ |
| List Transactions                    | Transaction → Get Many     |                          |
| Get Transaction                      | Transaction → Get          |                          |
| Create Transaction                   | Transaction → Create       |                          |
| Update Transaction                   | Transaction → Update       |                          |
| Delete Transaction                   | Transaction → Delete       |                          |
| Get Attachments                      | Attachment → Get Many      | Attached To: Transaction |
| Get Piggy Bank Events                | Piggy Bank → Get Events    | Events Of: Transaction   |
| List Transaction Links for a Journal | Transaction → Get Links    |                          |
| Get Transaction Journal              | Transaction → Get          | Look Up By: Split ID     |
| Delete Split From Transaction        | Transaction → Delete Split |                          |

### Categories API

| Version 1                    | Version 2              | With                |
| ---------------------------- | ---------------------- | ------------------- |
| List Categories              | Category → Get Many    |                     |
| Get Category                 | Category → Get         |                     |
| Create Category              | Category → Create      |                     |
| Update Category              | Category → Update      |                     |
| Delete Category              | Category → Delete      |                     |
| Get Transactions by Category | Transaction → Get Many | Filter By: Category |

### Tags API

| Version 1               | Version 2              | With           |
| ----------------------- | ---------------------- | -------------- |
| List Tags               | Tag → Get Many         |                |
| Get Tag                 | Tag → Get              |                |
| Create Tag              | Tag → Create           |                |
| Update Tag              | Tag → Update           |                |
| Delete Tag              | Tag → Delete           |                |
| Get Transactions by Tag | Transaction → Get Many | Filter By: Tag |

### Rules & Groups API

| Version 1           | Version 2             | With                  |
| ------------------- | --------------------- | --------------------- |
| List Rule Groups    | Rule Group → Get Many |                       |
| Get Rule Group      | Rule Group → Get      |                       |
| List Rules in Group | Rule → Get Many       | Filter By: Rule Group |
| Test Rule Group     | Rule Group → Test     |                       |
| Trigger Rule Group  | Rule Group → Trigger  |                       |
| List Rules          | Rule → Get Many       |                       |
| Get Rule            | Rule → Get            |                       |
| Test Rule           | Rule → Test           |                       |
| Trigger Rule        | Rule → Trigger        |                       |

### Piggy Banks API

| Version 1         | Version 2               | With                    |
| ----------------- | ----------------------- | ----------------------- |
| List Piggy Banks  | Piggy Bank → Get Many   |                         |
| Get Piggy Bank    | Piggy Bank → Get        |                         |
| Create Piggy Bank | Piggy Bank → Create     |                         |
| Update Piggy Bank | Piggy Bank → Update     |                         |
| Delete Piggy Bank | Piggy Bank → Delete     |                         |
| Get Events        | Piggy Bank → Get Events | Events Of: Piggy Bank   |
| Get Attachments   | Attachment → Get Many   | Attached To: Piggy Bank |

### Object Groups API

| Version 1           | Version 2               | With                    |
| ------------------- | ----------------------- | ----------------------- |
| Delete Object Group | Object Group → Delete   |                         |
| Get Bills           | Bill → Get Many         | Filter By: Object Group |
| Get Object Group    | Object Group → Get      |                         |
| Get Piggy Banks     | Piggy Bank → Get Many   | Filter By: Object Group |
| List Object Groups  | Object Group → Get Many |                         |
| Update Object Group | Object Group → Update   |                         |

### Recurrences API

| Version 1          | Version 2             | With |
| ------------------ | --------------------- | ---- |
| List Recurrences   | Recurrence → Get Many |      |
| Get Recurrence     | Recurrence → Get      |      |
| Create Recurrence  | Recurrence → Create   |      |
| Update Recurrence  | Recurrence → Update   |      |
| Delete Recurrence  | Recurrence → Delete   |      |
| Trigger Recurrence | Recurrence → Trigger  |      |

## New in version 2

- **Attachment**: attach a file of the workflow to a record, download the file of an attachment, change and delete attachments. Version 1 could only list them.
- **Currency** and **Exchange Rate**: create, change and delete currencies, and store rates one by one or many at once.
- **Report → Get Summary** and **Get Chart**: the figures and the charts of the Firefly III dashboard for a range of days.
- **Rule** and **Rule Group**: create, update and delete, with the triggers and actions as fields or as JSON.
- **Transaction Link**: link two transactions, a refund to its purchase for example, and change and delete links. Version 1 could only list the links of a split.
- A credential for a Personal Access Token, with custom headers for a Firefly III behind a proxy such as Cloudflare Access or Authelia.
- The node can be used as a tool by an AI agent.

## What is gone

- **General → Search All API** searched transactions or accounts depending on a field. Use Transaction → Search or Account → Search.
- **The whole reply of a list** (`meta`, `links`, the page numbers) is not returned. Return All and Limit take the place of the paging fields.
- **The export of piggy banks.** Firefly III answers HTTP 500 to it as soon as a piggy bank exists, so Report → Export Data does not offer it. Piggy Bank → Get Many returns them.
- **Twelve of the 36 combinations of General → Insights** never existed in Firefly III and answered 404. Report → Get Insight offers the 24 that do.
