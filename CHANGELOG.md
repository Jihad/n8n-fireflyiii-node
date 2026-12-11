# Changelog

Notable changes to `n8n-nodes-fireflyiii`. Versions follow [Semantic Versioning](https://semver.org/).

## 2.0.0 (in development)

Version 2 is a rewrite. It is not compatible with version 1: a Firefly III node saved by 1.x stops with a message that says so, and has to be replaced by a new node. Stay on 1.x until you are ready to rebuild your workflows.

Pre-releases are published under the npm dist-tag `next`. Only the System resource exists so far; the other resources follow in the next pre-releases.

### Added

- **Access token credential** (`Firefly III API`). A Personal Access Token is now the default way to connect. It takes custom headers for instances behind a proxy such as Cloudflare Access or Authelia, and has an "Ignore SSL Issues" switch for self-signed certificates.
- "Ignore SSL Issues" on the OAuth2 credential.
- The node can be used as a tool by an AI agent.
- Record pickers: choose an account, budget, category and so on from a searchable list, or give its ID.
- `Return All` and `Limit` on lists. The node fetches the pages itself.
- `Output`: Simplified (default), Raw, or Selected Fields.
- System → Get Current User.

### Changed

- **Requires n8n 1.85 or later.**
- One failing item no longer stops the others when the node is set to continue on error. The failed item goes to the error output with the reason.
- Errors show Firefly III's own message. A validation error names the fields that failed.
- A reply that is not from the Firefly III API (a login page, a proxy's error page, a redirect) is reported as an error. Version 1 could report success when a proxy redirected a request to its login page.
- Redirects are never followed. If your Base URL starts with `http://` and the server redirects to `https://`, change the Base URL.
- Dates accept `{{ $now }}`, `{{ $today }}` and JavaScript dates, and are read in the workflow's timezone.
- The Base URL may end in `/`, `/api` or `/api/v1`; the node removes it.
- The OAuth2 credential no longer pre-fills the Authorization URL and Access Token URL with a placeholder host.
- System → Run Cron Jobs returns the result of each job.
- The package has no install scripts and no runtime dependencies. The published package is about a third of its former size.

### Removed

- Every action name of version 1. `MIGRATION.md` will list the new name of each one.

## 1.1.1 (not yet published)

### Fixed

- Rule Group → Trigger sends its date range and accounts as query parameters. They were sent in the request body, where Firefly III ignores them.

### Removed

- The `preinstall` script.

## 1.1.0

- More account types in the List Accounts type filter.
