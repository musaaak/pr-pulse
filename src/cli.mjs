import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { fetchOpenPullRequests as defaultFetchOpenPullRequests } from './github.mjs';
import { triagePullRequests, summarize } from './classify.mjs';
import { formatTable, formatJson } from './format.mjs';

const ONLY_FILTERS = new Set([
  'blocking',
  'changes',
  'conflicts',
  'ci',
  'approved',
  'ready',
  'draft',
  'pending',
  'auth',
]);

function getVersion() {
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    const pkgPath = join(here, '..', 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

export function parseArgs(argv) {
  const args = Array.isArray(argv) ? [...argv] : [];
  const opts = {
    user: null,
    repo: null,
    only: null,
    limit: 100,
    json: false,
    color: true,
    help: false,
    version: false,
  };

  const takeValue = (i, flag) => {
    if (i + 1 >= args.length) {
      throw Object.assign(new Error(`Missing value for ${flag}.`), { exitCode: 2 });
    }
    return args[i + 1];
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if (arg === '--') break;

    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--version' || arg === '-v') {
      opts.version = true;
      continue;
    }
    if (arg === '--json') {
      opts.json = true;
      continue;
    }
    if (arg === '--no-color') {
      opts.color = false;
      continue;
    }

    if (arg === '--user' || arg === '-u') {
      const value = takeValue(i, arg);
      if (!value || value.startsWith('-')) {
        throw Object.assign(new Error(`Missing value for ${arg}.`), { exitCode: 2 });
      }
      opts.user = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('--user=')) {
      const value = arg.slice('--user='.length);
      if (!value) throw Object.assign(new Error('Missing value for --user.'), { exitCode: 2 });
      opts.user = value;
      continue;
    }
    if (arg.startsWith('-u=')) {
      const value = arg.slice('-u='.length);
      if (!value) throw Object.assign(new Error('Missing value for -u.'), { exitCode: 2 });
      opts.user = value;
      continue;
    }

    if (arg === '--repo' || arg === '-r') {
      const value = takeValue(i, arg);
      if (!value || value.startsWith('-')) {
        throw Object.assign(new Error(`Missing value for ${arg}.`), { exitCode: 2 });
      }
      opts.repo = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('--repo=')) {
      const value = arg.slice('--repo='.length);
      if (!value) throw Object.assign(new Error('Missing value for --repo.'), { exitCode: 2 });
      opts.repo = value;
      continue;
    }
    if (arg.startsWith('-r=')) {
      const value = arg.slice('-r='.length);
      if (!value) throw Object.assign(new Error('Missing value for -r.'), { exitCode: 2 });
      opts.repo = value;
      continue;
    }

    if (arg === '--only') {
      const value = takeValue(i, arg);
      if (!value || value.startsWith('-')) {
        throw Object.assign(new Error('Missing value for --only.'), { exitCode: 2 });
      }
      opts.only = normalizeOnly(value);
      i += 1;
      continue;
    }
    if (arg.startsWith('--only=')) {
      const value = arg.slice('--only='.length);
      if (!value) throw Object.assign(new Error('Missing value for --only.'), { exitCode: 2 });
      opts.only = normalizeOnly(value);
      continue;
    }

    if (arg === '--limit' || arg === '-l') {
      const value = takeValue(i, arg);
      opts.limit = parseLimit(value);
      i += 1;
      continue;
    }
    if (arg.startsWith('--limit=')) {
      const value = arg.slice('--limit='.length);
      opts.limit = parseLimit(value);
      continue;
    }
    if (arg.startsWith('-l=')) {
      const value = arg.slice('-l='.length);
      opts.limit = parseLimit(value);
      continue;
    }

    if (arg.startsWith('-')) {
      throw Object.assign(new Error(`Unknown option: ${arg}`), { exitCode: 2 });
    }

    throw Object.assign(new Error(`Unexpected argument: ${arg}`), { exitCode: 2 });
  }

  return opts;
}

function normalizeOnly(value) {
  const normalized = String(value).trim().toLowerCase();
  if (!ONLY_FILTERS.has(normalized)) {
    const allowed = [...ONLY_FILTERS].join(', ');
    throw Object.assign(
      new Error(`Invalid value for --only: ${value}. Allowed: ${allowed}.`),
      { exitCode: 2 },
    );
  }
  return normalized;
}

function parseLimit(value) {
  if (value == null || value === '' || /^-/.test(String(value))) {
    throw Object.assign(new Error(`Invalid value for --limit: ${value}`), { exitCode: 2 });
  }
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    throw Object.assign(
      new Error(`Invalid value for --limit: ${value}. Expected a positive integer.`),
      { exitCode: 2 },
    );
  }
  return n;
}

export function filterItems(items, opts = {}) {
  const list = Array.isArray(items) ? items : [];
  const repoFilter = typeof opts.repo === 'string' && opts.repo.trim()
    ? opts.repo.trim().toLowerCase()
    : null;
  const only = opts.only || null;

  return list.filter((item) => {
    if (repoFilter) {
      const repo = String(item.repo ?? '').toLowerCase();
      if (!repo.includes(repoFilter)) return false;
    }

    if (!only) return true;

    switch (only) {
      case 'blocking':
        return Boolean(item.isBlocking);
      case 'changes':
        return item.status === 'CHANGES_REQUESTED';
      case 'conflicts':
        return item.status === 'CONFLICTING';
      case 'ci':
        return item.status === 'CI_FAIL' || item.status === 'CI_PENDING' || item.status === 'CI_AUTH';
      case 'approved':
        return item.status === 'APPROVED';
      case 'ready':
        return item.status === 'READY';
      case 'draft':
        return item.status === 'DRAFT';
      case 'pending':
        return item.status === 'CI_PENDING';
      case 'auth':
        return item.status === 'CI_AUTH';
      default:
        return true;
    }
  });
}

function formatHelp() {
  return `pr-pulse - Fast, zero-dependency GitHub PR triage CLI

Usage:
  pr-pulse [options]

Options:
  -u, --user <login>   GitHub user/login to inspect (default: authenticated viewer)
  -r, --repo <text>    Filter by repository substring (case-insensitive)
  --only <filter>      Filter: blocking, changes, conflicts, ci, approved, ready, draft, pending, auth
  -l, --limit <n>      Max open PRs to fetch (default: 100, max: 500)
  --json               Output JSON ({ summary, items })
  --no-color           Disable ANSI colors (also respected: NO_COLOR)
  -h, --help           Show this help
  -v, --version        Show version

Examples:
  pr-pulse
  pr-pulse --user octocat --only blocking
  pr-pulse --repo my-repo --json`;
}

export async function runCli(argv = process.argv.slice(2), deps = {}) {
  const stdout = deps.stdout ?? process.stdout;
  const stderr = deps.stderr ?? process.stderr;
  const fetchOpenPullRequests = deps.fetchOpenPullRequests ?? defaultFetchOpenPullRequests;
  const nowVersion = deps.version ?? getVersion();

  let opts;
  try {
    opts = parseArgs(argv);
  } catch (error) {
    const message = error?.message || String(error);
    stderr.write(`${message}\n`);
    stderr.write('Run `pr-pulse --help` for usage.\n');
    return { exitCode: error?.exitCode ?? 2 };
  }

  if (opts.help) {
    stdout.write(`${formatHelp()}\n`);
    return { exitCode: 0 };
  }

  if (opts.version) {
    stdout.write(`${nowVersion}\n`);
    return { exitCode: 0 };
  }

  let prs;
  try {
    prs = await fetchOpenPullRequests({ user: opts.user, limit: opts.limit });
  } catch (error) {
    const message = error?.message || String(error);
    stderr.write(`Error: ${message}\n`);
    return { exitCode: 1 };
  }

  const triaged = triagePullRequests(prs);
  const filtered = filterItems(triaged, { repo: opts.repo, only: opts.only });
  const resultSummary = summarize(filtered);

  if (opts.json) {
    stdout.write(`${formatJson(filtered, resultSummary)}\n`);
  } else {
    stdout.write(`${formatTable(filtered, resultSummary, { color: opts.color })}\n`);
  }

  return { exitCode: 0, items: filtered, summary: resultSummary };
}
