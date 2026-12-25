# pr-pulse

Fast, zero-dependency GitHub PR triage CLI powered by `gh`.

`pr-pulse` fetches your pull requests, classifies what is actually blocking each one, and prints a priority-sorted table (or JSON) so you know what to do next.

## What it solves

- **Review requested / changes requested** → address feedback first
- **Merge conflicts** → rebase
- **Real CI failures** → inspect the named failing checks
- **Approved** → ready to merge
- **Pending CI** → wait
- **Fork deploy/auth noise** (e.g. Vercel / Cloudflare Pages "Authorization required") → ignore, not a real blocker
- **Draft / ready** → finish or wait for review
- **Merged / closed** (with `--state`) → quick audit of recent outcomes

Zero runtime dependencies. Zero dev dependencies. Pure Node.js ESM. Uses your existing `gh` authentication.

## Requirements

- **Node.js >= 20**
- **GitHub CLI (`gh`)** installed and authenticated

```bash
gh auth login
```

## Install / run

Distributed directly from GitHub (no `npmjs.org` install required):

```bash
# Run directly without installing
npx github:musaaak/pr-pulse

# Run a pinned release
npx github:musaaak/pr-pulse#v0.2.0

# Install globally from GitHub
npm install -g github:musaaak/pr-pulse
pr-pulse
```

From source:

```bash
git clone https://github.com/musaaak/pr-pulse.git
cd pr-pulse
node bin/pr-pulse.mjs
# or link it locally:
npm link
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

When CI fails, `NEXT ACTION` names the failing checks (for example: `Fix failing: test (ubuntu), lint (+1 more)`).

## CLI options

| Option | Description |
|---|---|
| `-u, --user <login>` | GitHub user/login to inspect (default: authenticated `gh` viewer) |
| `-r, --repo <text>` | Filter by repository substring (case-insensitive), e.g. `sentinel-lint` or `owner/repo` |
| `-s, --state <state>` | PR state: `open`, `closed`, `merged`, `all` (default: `open`) |
| `--only <filter>` | Show only: `blocking`, `changes`, `conflicts`, `ci`, `approved`, `ready`, `draft`, `pending`, `auth`, `merged`, `closed` |
| `-l, --limit <n>` | Max PRs to fetch (default: `100`, max: `500`) |
| `--json` | Output JSON (`{ "summary": ..., "items": [...] }`) |
| `--summary-only` | Print only the summary line (great for quick checks / status bars) |
| `--urls` | Show each PR URL under its row |
| `--no-color` | Disable ANSI colors (also respected: `NO_COLOR` env var) |
| `-h, --help` | Show help |
| `-v, --version` | Show version |

## Status priority

`pr-pulse` sorts by urgency (top = act first):

| Priority | Status | Meaning | Next action |
|---:|---|---|---|
| 1 | `CHANGES_REQUESTED` | Review requested changes | Address review feedback and push |
| 2 | `CONFLICTING` | Merge conflict with base branch | Rebase onto base branch |
| 3 | `CI_FAIL` | Real CI failure(s) | Fix the named failing check(s) |
| 4 | `APPROVED` | Approved, no blocking checks | Ready — waiting for merge |
| 5 | `CI_PENDING` | Checks still running | Wait for CI checks |
| 6 | `CI_AUTH` | Only fork/deploy auth noise failed (e.g. Vercel/Cloudflare auth) | Ignore fork deploy auth notice |
| 7 | `DRAFT` | Draft PR | Finish draft and mark ready |
| 8 | `READY` | Green/no checks, no review block | Waiting for review |
| 9 | `MERGED` | PR merged (`--state merged/all`) | Merged |
| 10 | `CLOSED` | PR closed without merge (`--state closed/all`) | Closed without merge |

`blocking` filter/count includes: `CHANGES_REQUESTED`, `CONFLICTING`, `CI_FAIL`.

## JSON output

```bash
pr-pulse --json
pr-pulse --user octocat --only blocking --json
pr-pulse --state merged --summary-only
```

Returns pretty-printed JSON:

```json
{
  "summary": {
    "total": 1,
    "blocking": 1,
    "byStatus": { "CI_FAIL": 1, "...": 0 }
  },
  "items": [
    {
      "repo": "owner/repo",
      "number": 123,
      "status": "CI_FAIL",
      "isBlocking": true,
      "nextAction": "Fix failing: test (ubuntu), lint (+1 more)",
      "checks": {
        "total": 5,
        "passed": 3,
        "failed": 2,
        "authFailed": 0,
        "pending": 0,
        "failedNames": ["test (ubuntu)", "lint", "typecheck"],
        "authNames": []
      }
    }
  ]
}
```

## Testing

```bash
npm test
npm run smoke:pack
```

- `npm test` uses the built-in Node test runner (`node --test`) with zero dev dependencies.
- `npm run smoke:pack` packs the tarball, installs it into a clean temp project, and verifies the installed CLI (`--version`, `--help`).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).

## License

MIT
