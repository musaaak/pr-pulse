# pr-pulse

Fast, zero-dependency GitHub PR triage CLI powered by `gh`.

`pr-pulse` fetches your open pull requests, classifies what is actually blocking each one, and prints a priority-sorted table (or JSON) so you know what to do next.

## What it solves

- **Review requested / changes requested** → address feedback first
- **Merge conflicts** → rebase
- **Real CI failures** → inspect failing checks
- **Approved** → ready to merge
- **Pending CI** → wait
- **Fork deploy/auth noise** (e.g. Vercel "Authorization required to deploy") → ignore, not a real blocker
- **Draft / ready** → finish or wait for review

Zero runtime dependencies. Pure Node.js ESM. Uses your existing `gh` authentication.

## Requirements

- **Node.js >= 20**
- **GitHub CLI (`gh`)** installed and authenticated

```bash
gh auth login
```

## Quick start

Run directly from the repo:

```bash
node bin/pr-pulse.mjs
```

Or link it locally:

```bash
npm link
pr-pulse
```

## Example output

```text
pr-pulse: 4 open PRs (2 blocking, 1 approved, 1 waiting)
STATUS             PR                                      CHECKS            NEXT ACTION
-----------------  --------------------------------------  ----------------  --------------------------------------------
CHANGES_REQUESTED  acme/api#128 Fix token refresh          3 pass            Address review feedback and push
CONFLICTING        acme/web#77  Update nav layout          2 pass            Rebase onto base branch
APPROVED           acme/api#130 Bump deps                  4 pass            Ready — waiting for merge
READY              acme/docs#12 Clarify setup               no checks         Waiting for review
```

## CLI options

| Option | Description |
|---|---|
| `-u, --user <login>` | GitHub user/login to inspect (default: authenticated `gh` viewer) |
| `-r, --repo <text>` | Filter by repository substring (case-insensitive), e.g. `sentinel-lint` or `owner/repo` |
| `--only <filter>` | Show only: `blocking`, `changes`, `conflicts`, `ci`, `approved`, `ready`, `draft`, `pending`, `auth` |
| `-l, --limit <n>` | Max open PRs to fetch (default: `100`, max: `500`) |
| `--json` | Output JSON (`{ "summary": ..., "items": [...] }`) |
| `--no-color` | Disable ANSI colors (also respected: `NO_COLOR` env var) |
| `-h, --help` | Show help |
| `-v, --version` | Show version |

## Status priority

`pr-pulse` sorts by urgency (top = act first):

| Priority | Status | Meaning | Next action |
|---:|---|---|---|
| 1 | `CHANGES_REQUESTED` | Review requested changes | Address review feedback and push |
| 2 | `CONFLICTING` | Merge conflict with base branch | Rebase onto base branch |
| 3 | `CI_FAIL` | Real CI failure(s) | Inspect failing CI check(s) |
| 4 | `APPROVED` | Approved, no blocking checks | Ready — waiting for merge |
| 5 | `CI_PENDING` | Checks still running | Wait for CI checks |
| 6 | `CI_AUTH` | Only fork/deploy auth noise failed (e.g. Vercel auth) | Ignore fork deploy auth notice |
| 7 | `DRAFT` | Draft PR | Finish draft and mark ready |
| 8 | `READY` | Green/no checks, no review block | Waiting for review |

`blocking` filter/count includes: `CHANGES_REQUESTED`, `CONFLICTING`, `CI_FAIL`.

## JSON output

```bash
pr-pulse --json
pr-pulse --user octocat --only blocking --json
```

Returns pretty-printed JSON:

```json
{
  "summary": {
    "total": 1,
    "blocking": 1,
    "byStatus": { "CHANGES_REQUESTED": 1, "...": 0 }
  },
  "items": [
    {
      "repo": "owner/repo",
      "number": 123,
      "status": "CHANGES_REQUESTED",
      "isBlocking": true,
      "nextAction": "Address review feedback and push",
      "checks": { "total": 2, "passed": 2, "failed": 0, "authFailed": 0, "pending": 0 }
    }
  ]
}
```

## Testing

```bash
npm test
```

Uses the built-in Node test runner (`node --test`) with zero dev dependencies.

## License

MIT
