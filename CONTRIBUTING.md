# Contributing to pr-pulse

Thanks for helping improve `pr-pulse`.

## Requirements

- Node.js **20+**
- GitHub CLI (`gh`) installed and authenticated for manual CLI checks (`gh auth login`)

## Development

```bash
npm test
npm run smoke:pack
```

- `npm test` runs the built-in Node test runner (`node --test`).
- `npm run smoke:pack` packs the tarball, installs it into a clean temp consumer project, and verifies the installed `pr-pulse --version` and `--help`.

## Code conventions

- **Zero runtime dependencies, zero dev dependencies.**
- Pure Node.js **ESM** (`.mjs`).
- Keep files **UTF-8, no BOM, LF line endings**.
- Prefer small, focused modules and clear error messages.
- Preserve backward-compatible CLI flags and JSON fields when possible.

## Pull request tips

- Keep the change scoped and explain the user-facing impact.
- Add or update tests for behavior changes.
- Run `npm test` and `npm run smoke:pack` before opening a PR.
- Do not commit generated tarballs or temp files.

## Manual checks

```bash
node bin/pr-pulse.mjs --version
node bin/pr-pulse.mjs --help
node bin/pr-pulse.mjs --state open --summary-only
```
