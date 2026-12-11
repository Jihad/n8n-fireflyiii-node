# Changelog

Notable changes to `n8n-nodes-fireflyiii`. Versions follow [Semantic Versioning](https://semver.org/).

## 2.0.2 (2026-12-12)

Nothing changes in what the nodes do. Only the wording of messages and descriptions changes.

### Changed

- **Quotation marks around field names.** A message or a description that names a parameter or a field puts the name in single quotation marks, as n8n's guidelines ask: `'Start Date' must not be after 'End Date'`. A workflow that compares the message of this node with a fixed text has to take the new text.
- **A record picker is named as it is shown.** `Account ID must be a whole number` now reads `The ID in 'Account' must be a whole number`, because the parameter is called Account.

## 2.0.1 (2026-12-12)

Nothing changes in what the nodes do.

### Changed

- **Shorter action names.** The actions in the node list have no article, as n8n's guidelines ask: "Create account" in place of "Create an account".
- **Descriptions that name their record.** Nine operations say which record they are for, for example "Get a transaction link by its ID".
- **A reachable author address.** The package names an email address that receives mail. n8n sends the confirmation for its verification there.

### Added

- **Example workflows** in the README: one to paste into n8n, one that builds a split transaction from a list, and one for the trigger.

## 2.0.0 (2026-12-11)

Version 2 is a rewrite. It is not compatible with version 1: a Firefly III node saved by 1.x stops with a message that says so, and has to be replaced by a new node. [MIGRATION.md](MIGRATION.md) says what changed and where each action of version 1 went. Version 1.1.1 stays on npm for those who are not ready to rebuild their workflows.

Requires n8n 1.93 or later and Firefly III 6.4.0 or later. Tested with n8n 1.85.0 and 3.5.6 and against Firefly III 6.4.0 and 6.7.17. The node runs on n8n 1.85 to 1.92 too, but those versions can no longer install a community node from the interface; the README says how to install it by hand.

### Added

- **Start a workflow from Firefly III.** Firefly III Trigger, a second node. It starts a workflow when a transaction, a budget or a budget limit is created, changed or deleted in Firefly III. It creates and deletes its webhook in Firefly III itself, and checks the signature of every message.
- **Connect with an access token.** Access token credential (`Firefly III API`). A Personal Access Token is now the default way to connect (#11). It takes custom headers for a Firefly III behind a proxy such as Cloudflare Access or Authelia (#5), and has an "Ignore SSL Issues" switch for a self-signed certificate.
- **Self-signed certificates with OAuth2.** "Ignore SSL Issues" on the OAuth2 credential.
- **Create and edit rules.** Rule and Rule Group: Create, Update and Delete, with the triggers and actions as fields or as JSON (#14).
- **Currencies and exchange rates.** Currency and Exchange Rate, two new resources (#16).
- **Link transactions.** Transaction Link, a new resource: link two transactions, and change and delete links.
- **Attachments.** Attachment: Create (attach a file of the workflow to a record), Download, Get, Update and Delete.
- **Summaries and charts.** Report → Get Summary and Get Chart.
- **Flexible split transactions.** Transaction: the splits can be given as JSON, so that a workflow decides how many there are (#15). Delete Split removes one split.
- **Liabilities.** Account: liabilities can be created.
- **Pick records from a list.** Record pickers: choose an account, budget, category and so on from a searchable list, or give its ID.
- **No paging by hand.** `Return All` and `Limit` on lists. The node fetches the pages itself.
- **Cleaner output.** `Output`: Simplified (default), Raw, or Selected Fields.
- **Use it with AI agents.** The node can be used as a tool by an AI agent.

### Changed

- **Requires n8n 1.93 or later.**
- **A simpler menu.** One resource per kind of record, with the same operations on each. A list "of" something is a filter: "Accounts API → Get Transactions" is Transaction → Get Many with Filter By: Account.
- **One item per record.** A list returns one item per record, not one item with the whole reply.
- **Updates change only what you fill in.** An update sends only the fields you add. A field that is added and left empty is cleared.
- **A clear answer to Delete.** Delete returns `{ "deleted": true }`.
- **Continue on error, item by item.** One failing item no longer stops the others when the node is set to continue on error. The failed item goes to the error output with the reason.
- **Clearer errors.** Errors show Firefly III's own message. A validation error names the fields that failed.
- **A login page is not a success.** A reply that is not from the Firefly III API (a login page, a proxy's error page, a redirect) is reported as an error. Version 1 could report success when a proxy redirected a request to its login page.
- **Check your Base URL.** Redirects are never followed. If your Base URL starts with `http://` and the server redirects to `https://`, change the Base URL.
- **Dates just work.** Dates accept `{{ $now }}`, `{{ $today }}` and JavaScript dates, and are read in the workflow's timezone.
- **A forgiving address.** The Base URL may end in `/`, `/api` or `/api/v1`; the node removes it.
- **An easier OAuth2 form.** The OAuth2 credential no longer pre-fills the Authorization URL and Access Token URL with a placeholder host.
- **Cron results.** System → Run Cron Jobs returns the result of each job.
- **A lighter package.** The package has no install scripts and no runtime dependencies.

### Fixed

- **Opening Balance transactions.** A transaction of the type Opening Balance could not be created or updated (422).
- **Tags and IDs with special characters.** An ID or a tag name was put into the request address as it was: a tag named `#vacation` could not be read, and a value such as `../accounts/5` reached another record.
- **Accounts with a balance date.** Account → Get Many with a balance date was refused by the server (422).
- **Category notes.** Renaming a category removed its notes.
- **Recurrences without an end.** A recurrence without an end could not be created (422), and `{{ $now }}` as its first date stopped the node.
- **Choices the server refuses.** Account types and interest periods that the server refuses were offered.
- **Insights that do not exist.** Twelve combinations of Insight that do not exist were offered and answered 404.
- **Paging fields without effect.** Paging fields that were shown and never sent.
- **A Trace ID per item.** The Trace ID of the first item was sent for every item.

### Removed

- **Every action name of version 1.** See [MIGRATION.md](MIGRATION.md).
- **General → Search All API.** Use Transaction → Search or Account → Search.
- **The whole reply of a list** (`meta`, `links`, the page numbers).

## 1.1.1 (2026-12-11)

### Fixed

- Rule Group → Trigger sends its date range and accounts as query parameters. They were sent in the request body, where Firefly III ignores them.

### Removed

- The `preinstall` script.

## 1.1.0

- More account types in the List Accounts type filter.
