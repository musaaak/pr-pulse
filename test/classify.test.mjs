import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyPullRequest,
  triagePullRequests,
  summarize,
  isAuthOnlyFailure,
  STATUS_ORDER,
  BLOCKING_STATUSES,
} from '../src/classify.mjs';

function makePr(overrides = {}) {
  return {
    number: 1,
    title: 'Test PR',
    url: 'https://github.com/owner/repo/pull/1',
    updatedAt: '2026-01-01T00:00:00Z',
    isDraft: false,
    mergeable: 'MERGEABLE',
    reviewDecision: null,
    repository: { nameWithOwner: 'owner/repo' },
    statusCheckRollup: { contexts: { nodes: [] } },
    ...overrides,
  };
}

function checkRun({ name, status = 'COMPLETED', conclusion = 'SUCCESS', detailsUrl = null }) {
  return { __typename: 'CheckRun', name, status, conclusion, detailsUrl };
}

function statusContext({ context, state = 'SUCCESS', description = '', targetUrl = null }) {
  return { __typename: 'StatusContext', context, state, description, targetUrl };
}

test('STATUS_ORDER has the expected priority sequence', () => {
  assert.deepEqual(STATUS_ORDER, [
    'CHANGES_REQUESTED',
    'CONFLICTING',
    'CI_FAIL',
    'APPROVED',
    'CI_PENDING',
    'CI_AUTH',
    'DRAFT',
    'READY',
  ]);
});

test('BLOCKING_STATUSES contains only blocking statuses', () => {
  assert.deepEqual([...BLOCKING_STATUSES].sort(), ['CHANGES_REQUESTED', 'CI_FAIL', 'CONFLICTING'].sort());
});

test('isAuthOnlyFailure detects Vercel auth notice', () => {
  assert.equal(
    isAuthOnlyFailure({ kind: 'failure', name: 'Vercel', description: 'Authorization required to deploy.' }),
    true,
  );
  assert.equal(
    isAuthOnlyFailure({ kind: 'failure', name: 'Vercel – my-app', description: '' }),
    false,
  );
  assert.equal(
    isAuthOnlyFailure({ kind: 'failure', name: 'Vercel Preview', description: 'AuthorizAtion required to deploy this project' }),
    true,
  );
});

test('isAuthOnlyFailure detects netlify auth noise and ignores real failures', () => {
  assert.equal(
    isAuthOnlyFailure({ kind: 'failure', name: 'netlify deploy', description: 'Authorization required' }),
    true,
  );
  assert.equal(
    isAuthOnlyFailure({ kind: 'failure', name: 'build', description: 'Unit tests failed' }),
    false,
  );
  assert.equal(isAuthOnlyFailure({ kind: 'passed', name: 'Vercel', description: 'Authorization required to deploy' }), false);
  assert.equal(isAuthOnlyFailure(null), false);
});

test('classifies CHANGES_REQUESTED', () => {
  const item = classifyPullRequest(makePr({ reviewDecision: 'CHANGES_REQUESTED' }));
  assert.equal(item.status, 'CHANGES_REQUESTED');
  assert.equal(item.priority, 1);
  assert.equal(item.isBlocking, true);
  assert.match(item.nextAction, /Address review feedback/);
});

test('classifies CONFLICTING', () => {
  const item = classifyPullRequest(makePr({ mergeable: 'CONFLICTING' }));
  assert.equal(item.status, 'CONFLICTING');
  assert.equal(item.priority, 2);
  assert.equal(item.isBlocking, true);
  assert.match(item.nextAction, /Rebase/);
});

test('classifies CI_FAIL for real CheckRun failure', () => {
  const item = classifyPullRequest(makePr({
    statusCheckRollup: {
      contexts: {
        nodes: [
          checkRun({ name: 'build', conclusion: 'FAILURE' }),
          checkRun({ name: 'lint', conclusion: 'SUCCESS' }),
        ],
      },
    },
  }));
  assert.equal(item.status, 'CI_FAIL');
  assert.equal(item.priority, 3);
  assert.equal(item.isBlocking, true);
  assert.equal(item.checks.failed, 1);
  assert.equal(item.checks.passed, 1);
  assert.match(item.reason, /build/);
});

test('classifies APPROVED', () => {
  const item = classifyPullRequest(makePr({
    reviewDecision: 'APPROVED',
    statusCheckRollup: { contexts: { nodes: [checkRun({ name: 'test', conclusion: 'SUCCESS' })] } },
  }));
  assert.equal(item.status, 'APPROVED');
  assert.equal(item.priority, 4);
  assert.equal(item.isBlocking, false);
  assert.match(item.nextAction, /Ready/);
});

test('classifies CI_PENDING for in-progress CheckRun', () => {
  const item = classifyPullRequest(makePr({
    statusCheckRollup: {
      contexts: { nodes: [checkRun({ name: 'test', status: 'IN_PROGRESS', conclusion: null })] },
    },
  }));
  assert.equal(item.status, 'CI_PENDING');
  assert.equal(item.priority, 5);
  assert.equal(item.isBlocking, false);
  assert.equal(item.checks.pending, 1);
});

test('classifies CI_PENDING for StatusContext pending', () => {
  const item = classifyPullRequest(makePr({
    statusCheckRollup: {
      contexts: { nodes: [statusContext({ context: 'ci/circleci', state: 'PENDING', description: 'Running' })] },
    },
  }));
  assert.equal(item.status, 'CI_PENDING');
  assert.equal(item.checks.pending, 1);
});

test('classifies CI_AUTH when only fork deploy auth noise fails', () => {
  const item = classifyPullRequest(makePr({
    statusCheckRollup: {
      contexts: {
        nodes: [
          statusContext({ context: 'Vercel', state: 'FAILURE', description: 'Authorization required to deploy.' }),
          checkRun({ name: 'build', conclusion: 'SUCCESS' }),
        ],
      },
    },
  }));
  assert.equal(item.status, 'CI_AUTH');
  assert.equal(item.priority, 6);
  assert.equal(item.isBlocking, false);
  assert.equal(item.checks.failed, 1);
  assert.equal(item.checks.authFailed, 1);
  assert.equal(item.checks.passed, 1);
  assert.match(item.nextAction, /Ignore fork deploy auth notice/);
});

test('classifies mixed auth + real failure as CI_FAIL (real failure wins)', () => {
  const item = classifyPullRequest(makePr({
    statusCheckRollup: {
      contexts: {
        nodes: [
          statusContext({ context: 'Vercel', state: 'ERROR', description: 'Authorization required to deploy' }),
          checkRun({ name: 'unit-tests', status: 'COMPLETED', conclusion: 'FAILURE' }),
        ],
      },
    },
  }));
  assert.equal(item.status, 'CI_FAIL');
  assert.equal(item.isBlocking, true);
  assert.equal(item.checks.failed, 2);
  assert.equal(item.checks.authFailed, 1);
  assert.match(item.reason, /unit-tests/);
  assert.doesNotMatch(item.reason, /Vercel/);
});

test('classifies DRAFT', () => {
  const item = classifyPullRequest(makePr({ isDraft: true }));
  assert.equal(item.status, 'DRAFT');
  assert.equal(item.priority, 7);
  assert.equal(item.isBlocking, false);
});

test('classifies READY when green/no checks and no blockers', () => {
  const green = classifyPullRequest(makePr({
    statusCheckRollup: { contexts: { nodes: [checkRun({ name: 'ci', conclusion: 'SUCCESS' })] } },
  }));
  assert.equal(green.status, 'READY');
  assert.equal(green.priority, 8);
  assert.equal(green.isBlocking, false);
  assert.match(green.nextAction, /Waiting for review/);

  const noChecks = classifyPullRequest(makePr({ statusCheckRollup: null }));
  assert.equal(noChecks.status, 'READY');
  assert.equal(noChecks.checks.total, 0);
});

test('handles StatusContext and CheckRun rollup together', () => {
  const item = classifyPullRequest(makePr({
    statusCheckRollup: {
      contexts: {
        nodes: [
          checkRun({ name: 'build', status: 'COMPLETED', conclusion: 'SUCCESS' }),
          statusContext({ context: 'ci/lint', state: 'SUCCESS', description: 'ok' }),
          statusContext({ context: 'ci/e2e', state: 'PENDING', description: 'running' }),
        ],
      },
    },
  }));
  // pending takes precedence over "ready" but not over approved/conflict/fail/changes requested
  assert.equal(item.status, 'CI_PENDING');
  assert.deepEqual(item.checks, { total: 3, passed: 2, failed: 0, authFailed: 0, pending: 1 });
});

test('triagePullRequests sorts by priority then updatedAt desc', () => {
  const prs = [
    makePr({ number: 1, title: 'ready-old', updatedAt: '2026-01-01T00:00:00Z' }),
    makePr({ number: 2, title: 'ready-new', updatedAt: '2026-02-01T00:00:00Z' }),
    makePr({ number: 3, title: 'conflict', mergeable: 'CONFLICTING', updatedAt: '2025-01-01T00:00:00Z' }),
    makePr({ number: 4, title: 'changes', reviewDecision: 'CHANGES_REQUESTED', updatedAt: '2024-01-01T00:00:00Z' }),
    makePr({
      number: 5,
      title: 'ci-fail',
      updatedAt: '2023-01-01T00:00:00Z',
      statusCheckRollup: { contexts: { nodes: [checkRun({ name: 'build', conclusion: 'FAILURE' })] } },
    }),
  ];

  const triaged = triagePullRequests(prs);
  assert.deepEqual(triaged.map((p) => p.number), [4, 3, 5, 2, 1]);
});

test('summarize returns counts by status plus total and blocking', () => {
  const items = triagePullRequests([
    makePr({ number: 1, reviewDecision: 'CHANGES_REQUESTED' }),
    makePr({ number: 2, mergeable: 'CONFLICTING' }),
    makePr({ number: 3, statusCheckRollup: { contexts: { nodes: [checkRun({ name: 'x', conclusion: 'FAILURE' })] } } }),
    makePr({ number: 4, reviewDecision: 'APPROVED' }),
    makePr({ number: 5 }),
  ]);

  const summary = summarize(items);
  assert.equal(summary.total, 5);
  assert.equal(summary.blocking, 3);
  assert.equal(summary.byStatus.CHANGES_REQUESTED, 1);
  assert.equal(summary.byStatus.CONFLICTING, 1);
  assert.equal(summary.byStatus.CI_FAIL, 1);
  assert.equal(summary.byStatus.APPROVED, 1);
  assert.equal(summary.byStatus.READY, 1);
  assert.equal(summary.byStatus.DRAFT, 0);
});

test('summarize handles empty/non-array input', () => {
  assert.deepEqual(summarize([]), {
    total: 0,
    blocking: 0,
    byStatus: {
      CHANGES_REQUESTED: 0,
      CONFLICTING: 0,
      CI_FAIL: 0,
      APPROVED: 0,
      CI_PENDING: 0,
      CI_AUTH: 0,
      DRAFT: 0,
      READY: 0,
    },
  });
  assert.equal(summarize(null).total, 0);
});
