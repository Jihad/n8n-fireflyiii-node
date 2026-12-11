# Changelog

Notable changes to `n8n-nodes-fireflyiii`. Versions follow [Semantic Versioning](https://semver.org/).

## 2.0.0 (2026-12-11)

Version 2 is a rewrite. It is not compatible with version 1: a Firefly III node saved by 1.x stops with a message that says so, and has to be replaced by a new node. [MIGRATION.md](MIGRATION.md) says what changed and where each action of version 1 went. Version 1.1.1 stays on npm for those who are not ready to rebuild their workflows.

Requires n8n 1.93 or later and Firefly III 6.4.0 or later. Tested with n8n 1.85.0 and 3.5.6 and against Firefly III 6.4.0 and 6.7.17. The node runs on n8n 1.85 to 1.92 too, but those versions can no longer install a community node from the interface; the README says how to install it by hand.

### Added

- **Firefly III Trigger**, a second node. It starts a workflow when a transaction, a budget or a budget limit is created, changed or deleted in Firefly III. It creates and deletes its webhook in Firefly III itself, and checks the signature of every message.
- **Access token credential** (`Firefly III API`). A Personal Access Token is now the default way to connect (#11). It takes custom headers for a Firefly III behind a proxy such as Cloudflare Access or Authelia (#5), and has an "Ignore SSL Issues" switch for a self-signed certificate.
- "Ignore SSL Issues" on the OAuth2 credential.
- **Rule** and **Rule Group**: Create, Update and Delete, with the triggers and actions as fields or as JSON (#14).
- **Currency** and **Exchange Rate**, two new resources (#16).
- **Transaction Link**, a new resource: link two transactions, and change and delete links.
- **Attachment**: Create (attach a file of the workflow to a record), Download, Get, Update and Delete.
- **Report → Get Summary** and **Get Chart**.
- **Transaction**: the splits can be given as JSON, so that a workflow decides how many there are (#15). Delete Split removes one split.
- **Account**: liabilities can be created.
- Record pickers: choose an account, budget, category and so on from a searchable list, or give its ID.
- `Return All` and `Limit` on lists. The node fetches the pages itself.
- `Output`: Simplified (default), Raw, or Selected Fields.
- The node can be used as a tool by an AI agent.

### Changed

- **Requires n8n 1.93 or later.**
- One resource per kind of record, with the same operations on each. A list "of" something is a filter: "Accounts API → Get Transactions" is Transaction → Get Many with Filter By: Account.
- A list returns one item per record, not one item with the whole reply.
- An update sends only the fields you add. A field that is added and left empty is cleared.
- Delete returns `{ "deleted": true }`.
- One failing item no longer stops the others when the node is set to continue on error. The failed item goes to the error output with the reason.
- Errors show Firefly III's own message. A validation error names the fields that failed.
- A reply that is not from the Firefly III API (a login page, a proxy's error page, a redirect) is reported as an error. Version 1 could report success when a proxy redirected a request to its login page.
- Redirects are never followed. If your Base URL starts with `http://` and the server redirects to `https://`, change the Base URL.
- Dates accept `{{ $now }}`, `{{ $today }}` and JavaScript dates, and are read in the workflow's timezone.
- The Base URL may end in `/`, `/api` or `/api/v1`; the node removes it.
- The OAuth2 credential no longer pre-fills the Authorization URL and Access Token URL with a placeholder host.
- System → Run Cron Jobs returns the result of each job.
- The package has no install scripts and no runtime dependencies.

### Fixed

- A transaction of the type Opening Balance could not be created or updated (422).
- An ID or a tag name was put into the request address as it was: a tag named `#vacation` could not be read, and a value such as `../accounts/5` reached another record.
- Account → Get Many with a balance date was refused by the server (422).
- Renaming a category removed its notes.
- A recurrence without an end could not be created (422), and `{{ $now }}` as its first date stopped the node.
- Account types and interest periods that the server refuses were offered.
- Twelve combinations of Insight that do not exist were offered and answered 404.
- Paging fields that were shown and never sent.
- The Trace ID of the first item was sent for every item.

### Removed

- Every action name of version 1. See [MIGRATION.md](MIGRATION.md).
- General → Search All API. Use Transaction → Search or Account → Search.
- The whole reply of a list (`meta`, `links`, the page numbers).

## 1.1.1 (2026-12-11)

### Fixed

- Rule Group → Trigger sends its date range and accounts as query parameters. They were sent in the request body, where Firefly III ignores them.

### Removed

- The `preinstall` script.

## 1.1.0

- More account types in the List Accounts type filter.
