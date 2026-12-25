import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTable, formatJson, formatSummary } from '../src/format.mjs';

function makeItem(overrides = {}) {
  return {
    repo: 'owner/repo',
    number: 42,
    title: 'Add thing',
    url: 'https://github.com/owner/repo/pull/42',
    updatedAt: '2026-01-01T00:00:00Z',
    status: 'READY',
    priority: 8,
    isBlocking: false,
    reason: 'No checks reported and no review is blocking.',
    nextAction: 'Waiting for review',
    checks: { total: 0, passed: 0, failed: 0, authFailed: 0, pending: 0 },
    ...overrides,
  };
}

function makeSummary(items) {
  const byStatus = {
    CHANGES_REQUESTED: 0,
    CONFLICTING: 0,
    CI_FAIL: 0,
    APPROVED: 0,
    CI_PENDING: 0,
    CI_AUTH: 0,
    DRAFT: 0,
    READY: 0,
    MERGED: 0,
    CLOSED: 0,
  };
  let blocking = 0;
  for (const item of items) {
    if (byStatus[item.status] !== undefined) byStatus[item.status] += 1;
    if (item.isBlocking) blocking += 1;
  }
  return { total: items.length, blocking, byStatus };
}

test('formatTable renders aligned table with no color', () => {
  const items = [
    makeItem({ status: 'CI_FAIL', isBlocking: true, nextAction: 'Fix failing: build', checks: { total: 2, passed: 1, failed: 1, authFailed: 0, pending: 0 } }),
    makeItem({ repo: 'owner/other', number: 7, title: 'Small fix', status: 'READY' }),
  ];
  const out = formatTable(items, makeSummary(items), { color: false });

  assert.match(out, /pr-pulse: 2 open PRs \(1 blocking, 1 waiting\)/);
  assert.match(out, /STATUS/);
  assert.match(out, /PR/);
  assert.match(out, /CHECKS/);
  assert.match(out, /NEXT ACTION/);
  assert.match(out, /CI_FAIL/);
  assert.match(out, /owner\/repo#42/);
  assert.match(out, /owner\/other#7/);
  assert.match(out, /1 fail, 1 pass/);
  assert.doesNotMatch(out, /\u001b\[/);
});

test('formatTable includes ANSI codes when color is enabled and NO_COLOR is not set', () => {
  const prev = process.env.NO_COLOR;
  delete process.env.NO_COLOR;
  try {
    const items = [makeItem({ status: 'CI_FAIL', isBlocking: true })];
    const out = formatTable(items, makeSummary(items), { color: true });
    assert.match(out, /\u001b\[/);
    assert.match(out, /CI_FAIL/);
  } finally {
    if (prev === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = prev;
  }
});

test('formatTable respects NO_COLOR env var', () => {
  const prev = process.env.NO_COLOR;
  process.env.NO_COLOR = '1';
  try {
    const items = [makeItem({ status: 'CI_FAIL', isBlocking: true })];
    const out = formatTable(items, makeSummary(items), { color: true });
    assert.doesNotMatch(out, /\u001b\[/);
  } finally {
    if (prev === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = prev;
  }
});

test('formatTable shows empty state', () => {
  const out = formatTable([], { total: 0, blocking: 0, byStatus: {} }, { color: false });
  assert.match(out, /pr-pulse: 0 open PRs/);
  assert.match(out, /No open pull requests found\./);
});

test('formatTable renders URLs under each row when urls is true', () => {
  const items = [
    makeItem({ number: 1, url: 'https://github.com/owner/repo/pull/1' }),
    makeItem({ number: 2, title: 'Other', url: 'https://github.com/owner/repo/pull/2' }),
  ];
  const out = formatTable(items, makeSummary(items), { color: false, urls: true });
  const lines = out.split('\n');
  assert.ok(lines.includes('    https://github.com/owner/repo/pull/1'));
  assert.ok(lines.includes('    https://github.com/owner/repo/pull/2'));
  const rowIndex = lines.findIndex((l) => l.includes('owner/repo#1'));
  const urlIndex = lines.findIndex((l) => l === '    https://github.com/owner/repo/pull/1');
  assert.equal(urlIndex, rowIndex + 1);
});

test('formatSummary returns state-aware summary line', () => {
  const summary = makeSummary([
    makeItem({ status: 'MERGED', isBlocking: false }),
    makeItem({ number: 2, status: 'MERGED', isBlocking: false }),
  ]);
  const merged = formatSummary(summary, { color: false, stateLabel: 'merged' });
  assert.equal(merged, 'pr-pulse: 2 merged PRs (0 blocking)');

  const open = formatSummary({ total: 0, blocking: 0, byStatus: {} }, { color: false, stateLabel: 'open' });
  assert.equal(open, 'pr-pulse: 0 open PRs (0 blocking)');
});

test('formatTable uses state-aware labels and empty messages', () => {
  const mergedOut = formatTable([], { total: 0, blocking: 0, byStatus: {} }, { color: false, stateLabel: 'merged' });
  assert.match(mergedOut, /pr-pulse: 0 merged PRs/);
  assert.match(mergedOut, /No merged pull requests found\./);

  const closedOut = formatTable([], { total: 0, blocking: 0, byStatus: {} }, { color: false, stateLabel: 'closed' });
  assert.match(closedOut, /pr-pulse: 0 closed PRs/);
  assert.match(closedOut, /No closed pull requests found\./);

  const allOut = formatTable([], { total: 0, blocking: 0, byStatus: {} }, { color: false, stateLabel: 'all' });
  assert.match(allOut, /pr-pulse: 0 pull requests/);
  assert.match(allOut, /No matching pull requests found\./);
});

test('formatJson returns pretty-printed JSON with summary and items', () => {
  const items = [makeItem({ status: 'APPROVED', isBlocking: false })];
  const summary = makeSummary(items);
  const out = formatJson(items, summary);
  const parsed = JSON.parse(out);

  assert.deepEqual(Object.keys(parsed).sort(), ['items', 'summary']);
  assert.equal(parsed.summary.total, 1);
  assert.equal(parsed.summary.blocking, 0);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].repo, 'owner/repo');
  assert.equal(parsed.items[0].status, 'APPROVED');
  assert.match(out, /\n\s+"summary"/);
});
