import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, filterItems, runCli } from '../src/cli.mjs';

function makeItem(overrides = {}) {
  return {
    repo: 'owner/repo',
    number: 1,
    title: 'Test',
    url: 'https://github.com/owner/repo/pull/1',
    updatedAt: '2026-01-01T00:00:00Z',
    status: 'READY',
    priority: 8,
    isBlocking: false,
    reason: '',
    nextAction: 'Waiting for review',
    checks: { total: 0, passed: 0, failed: 0, authFailed: 0, pending: 0 },
    ...overrides,
  };
}

test('parseArgs parses supported options', () => {
  const opts = parseArgs(['--user', 'octocat', '--repo', 'sentinel', '--only', 'blocking', '--limit', '50', '--json', '--no-color']);
  assert.deepEqual(opts, {
    user: 'octocat',
    repo: 'sentinel',
    only: 'blocking',
    state: 'open',
    limit: 50,
    json: true,
    color: false,
    summaryOnly: false,
    urls: false,
    help: false,
    version: false,
  });
});

test('parseArgs supports new flags and short/equals forms', () => {
  const opts = parseArgs(['-u=alice', '-r=foo', '-l=10', '--only=ci', '--state=merged', '--summary-only', '--urls']);
  assert.equal(opts.user, 'alice');
  assert.equal(opts.repo, 'foo');
  assert.equal(opts.limit, 10);
  assert.equal(opts.only, 'ci');
  assert.equal(opts.state, 'merged');
  assert.equal(opts.summaryOnly, true);
  assert.equal(opts.urls, true);
});

test('parseArgs supports -s for --state', () => {
  const opts = parseArgs(['-s', 'all']);
  assert.equal(opts.state, 'all');
});

test('parseArgs rejects unknown flags with exitCode 2', () => {
  assert.throws(
    () => parseArgs(['--nope']),
    (err) => err instanceof Error && err.exitCode === 2 && /Unknown option/.test(err.message),
  );
});

test('parseArgs rejects invalid --limit and --only', () => {
  assert.throws(
    () => parseArgs(['--limit', '0']),
    (err) => err.exitCode === 2 && /--limit/.test(err.message),
  );
  assert.throws(
    () => parseArgs(['--limit', 'abc']),
    (err) => err.exitCode === 2 && /--limit/.test(err.message),
  );
  assert.throws(
    () => parseArgs(['--only', 'wat']),
    (err) => err.exitCode === 2 && /--only/.test(err.message),
  );
});

test('parseArgs rejects invalid --state with exitCode 2', () => {
  assert.throws(
    () => parseArgs(['--state', 'banana']),
    (err) => err instanceof Error && err.exitCode === 2 && /--state/.test(err.message) && /banana/.test(err.message),
  );
});

test('filterItems filters by repo substring case-insensitively', () => {
  const items = [
    makeItem({ repo: 'Owner/Sentinel-Lint', number: 1 }),
    makeItem({ repo: 'owner/other', number: 2 }),
  ];
  const filtered = filterItems(items, { repo: 'sentinel' });
  assert.deepEqual(filtered.map((i) => i.number), [1]);
});

test('filterItems supports --only filters', () => {
  const items = [
    makeItem({ number: 1, status: 'CHANGES_REQUESTED', isBlocking: true }),
    makeItem({ number: 2, status: 'CONFLICTING', isBlocking: true }),
    makeItem({ number: 3, status: 'CI_FAIL', isBlocking: true }),
    makeItem({ number: 4, status: 'CI_PENDING', isBlocking: false }),
    makeItem({ number: 5, status: 'CI_AUTH', isBlocking: false }),
    makeItem({ number: 6, status: 'APPROVED', isBlocking: false }),
    makeItem({ number: 7, status: 'READY', isBlocking: false }),
    makeItem({ number: 8, status: 'DRAFT', isBlocking: false }),
    makeItem({ number: 9, status: 'MERGED', isBlocking: false }),
    makeItem({ number: 10, status: 'CLOSED', isBlocking: false }),
  ];

  assert.deepEqual(filterItems(items, { only: 'blocking' }).map((i) => i.number), [1, 2, 3]);
  assert.deepEqual(filterItems(items, { only: 'changes' }).map((i) => i.number), [1]);
  assert.deepEqual(filterItems(items, { only: 'conflicts' }).map((i) => i.number), [2]);
  assert.deepEqual(filterItems(items, { only: 'ci' }).map((i) => i.number), [3, 4, 5]);
  assert.deepEqual(filterItems(items, { only: 'pending' }).map((i) => i.number), [4]);
  assert.deepEqual(filterItems(items, { only: 'auth' }).map((i) => i.number), [5]);
  assert.deepEqual(filterItems(items, { only: 'approved' }).map((i) => i.number), [6]);
  assert.deepEqual(filterItems(items, { only: 'ready' }).map((i) => i.number), [7]);
  assert.deepEqual(filterItems(items, { only: 'draft' }).map((i) => i.number), [8]);
  assert.deepEqual(filterItems(items, { only: 'merged' }).map((i) => i.number), [9]);
  assert.deepEqual(filterItems(items, { only: 'closed' }).map((i) => i.number), [10]);
});

function captureStream() {
  let out = '';
  return {
    stream: { write(chunk) { out += String(chunk); return true; } },
    read() { return out; },
  };
}

test('runCli prints help and version', async () => {
  const out1 = captureStream();
  const err1 = captureStream();
  const helpResult = await runCli(['--help'], { stdout: out1.stream, stderr: err1.stream });
  assert.equal(helpResult.exitCode, 0);
  const help = out1.read();
  assert.match(help, /pr-pulse - Fast/);
  assert.match(help, /--only <filter>/);
  assert.match(help, /--state <state>/);
  assert.match(help, /--summary-only/);
  assert.match(help, /--urls/);

  const out2 = captureStream();
  const err2 = captureStream();
  const verResult = await runCli(['--version'], { stdout: out2.stream, stderr: err2.stream, version: '0.2.0' });
  assert.equal(verResult.exitCode, 0);
  assert.equal(out2.read().trim(), '0.2.0');
});

test('runCli returns exit code 2 for invalid flags', async () => {
  const out = captureStream();
  const err = captureStream();
  const result = await runCli(['--bogus'], { stdout: out.stream, stderr: err.stream });
  assert.equal(result.exitCode, 2);
  assert.match(err.read(), /Unknown option/);
});

test('runCli returns exit code 2 for invalid --state', async () => {
  const out = captureStream();
  const err = captureStream();
  const result = await runCli(['--state', 'banana'], { stdout: out.stream, stderr: err.stream });
  assert.equal(result.exitCode, 2);
  assert.match(err.read(), /Invalid value for --state/);
});

test('runCli end-to-end with injected fetchPullRequests (json)', async () => {
  const out = captureStream();
  const err = captureStream();
  const calls = [];
  const mockFetch = async (opts) => {
    calls.push(opts);
    return [
      {
        number: 10,
        title: 'Needs rebase',
        url: 'https://github.com/acme/app/pull/10',
        updatedAt: '2026-01-02T00:00:00Z',
        isDraft: false,
        mergeable: 'CONFLICTING',
        reviewDecision: null,
        repository: { nameWithOwner: 'acme/app' },
        statusCheckRollup: { contexts: { nodes: [] } },
      },
      {
        number: 11,
        title: 'All good',
        url: 'https://github.com/acme/app/pull/11',
        updatedAt: '2026-01-03T00:00:00Z',
        isDraft: false,
        mergeable: 'MERGEABLE',
        reviewDecision: null,
        repository: { nameWithOwner: 'acme/app' },
        statusCheckRollup: { contexts: { nodes: [] } },
      },
      {
        number: 5,
        title: 'Other repo',
        url: 'https://github.com/acme/other/pull/5',
        updatedAt: '2026-01-04T00:00:00Z',
        isDraft: false,
        mergeable: 'MERGEABLE',
        reviewDecision: 'APPROVED',
        repository: { nameWithOwner: 'acme/other' },
        statusCheckRollup: { contexts: { nodes: [] } },
      },
    ];
  };

  const result = await runCli(['--repo', 'acme/app', '--only', 'blocking', '--json', '--limit', '50'], {
    stdout: out.stream,
    stderr: err.stream,
    fetchPullRequests: mockFetch,
  });

  assert.equal(result.exitCode, 0);
  assert.deepEqual(calls, [{ user: null, limit: 50, state: 'open' }]);

  const payload = JSON.parse(out.read());
  assert.equal(payload.summary.total, 1);
  assert.equal(payload.summary.blocking, 1);
  assert.equal(payload.items.length, 1);
  assert.equal(payload.items[0].number, 10);
  assert.equal(payload.items[0].status, 'CONFLICTING');
  assert.equal(err.read(), '');
});

test('runCli end-to-end table output with no-color', async () => {
  const out = captureStream();
  const err = captureStream();
  const mockFetch = async () => [
    {
      number: 1,
      title: 'Fix bug',
      url: 'https://github.com/o/r/pull/1',
      updatedAt: '2026-01-01T00:00:00Z',
      isDraft: false,
      mergeable: 'MERGEABLE',
      reviewDecision: 'CHANGES_REQUESTED',
      repository: { nameWithOwner: 'o/r' },
      statusCheckRollup: { contexts: { nodes: [] } },
    },
  ];

  const result = await runCli(['--no-color'], {
    stdout: out.stream,
    stderr: err.stream,
    fetchPullRequests: mockFetch,
  });

  assert.equal(result.exitCode, 0);
  const text = out.read();
  assert.match(text, /CHANGES_REQUESTED/);
  assert.match(text, /o\/r#1/);
  assert.doesNotMatch(text, /\u001b\[/);
});

test('runCli --summary-only prints only the summary line', async () => {
  const out = captureStream();
  const err = captureStream();
  const mockFetch = async () => [
    {
      number: 1,
      title: 'Fix bug',
      url: 'https://github.com/o/r/pull/1',
      updatedAt: '2026-01-01T00:00:00Z',
      isDraft: false,
      mergeable: 'MERGEABLE',
      reviewDecision: 'CHANGES_REQUESTED',
      repository: { nameWithOwner: 'o/r' },
      statusCheckRollup: { contexts: { nodes: [] } },
    },
  ];

  const result = await runCli(['--summary-only', '--no-color'], {
    stdout: out.stream,
    stderr: err.stream,
    fetchPullRequests: mockFetch,
  });

  assert.equal(result.exitCode, 0);
  const text = out.read();
  assert.match(text, /^pr-pulse: 1 open PR/);
  assert.doesNotMatch(text, /NEXT ACTION/);
  assert.doesNotMatch(text, /o\/r#1/);
});

test('runCli --urls includes PR URLs in table output', async () => {
  const out = captureStream();
  const err = captureStream();
  const mockFetch = async () => [
    {
      number: 2,
      title: 'Add thing',
      url: 'https://github.com/o/r/pull/2',
      updatedAt: '2026-01-01T00:00:00Z',
      isDraft: false,
      mergeable: 'MERGEABLE',
      reviewDecision: null,
      repository: { nameWithOwner: 'o/r' },
      statusCheckRollup: { contexts: { nodes: [] } },
    },
  ];

  const result = await runCli(['--urls', '--no-color'], {
    stdout: out.stream,
    stderr: err.stream,
    fetchPullRequests: mockFetch,
  });

  assert.equal(result.exitCode, 0);
  const text = out.read();
  assert.match(text, /o\/r#2/);
  assert.match(text, /\n\s+https:\/\/github\.com\/o\/r\/pull\/2/);
});

test('runCli supports --state merged end-to-end', async () => {
  const out = captureStream();
  const err = captureStream();
  const calls = [];
  const mockFetch = async (opts) => {
    calls.push(opts);
    return [
      {
        number: 9,
        title: 'Shipped',
        url: 'https://github.com/o/r/pull/9',
        updatedAt: '2026-01-01T00:00:00Z',
        isDraft: false,
        mergeable: 'UNKNOWN',
        reviewDecision: null,
        state: 'MERGED',
        repository: { nameWithOwner: 'o/r' },
        statusCheckRollup: { contexts: { nodes: [] } },
      },
    ];
  };

  const result = await runCli(['--state', 'merged', '--json'], {
    stdout: out.stream,
    stderr: err.stream,
    fetchPullRequests: mockFetch,
  });

  assert.equal(result.exitCode, 0);
  assert.deepEqual(calls, [{ user: null, limit: 100, state: 'merged' }]);
  const payload = JSON.parse(out.read());
  assert.equal(payload.items[0].status, 'MERGED');
  assert.equal(payload.summary.byStatus.MERGED, 1);
});
