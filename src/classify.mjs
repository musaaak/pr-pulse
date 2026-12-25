export const STATUS_ORDER = [
  'CHANGES_REQUESTED',
  'CONFLICTING',
  'CI_FAIL',
  'APPROVED',
  'CI_PENDING',
  'CI_AUTH',
  'DRAFT',
  'READY',
  'MERGED',
  'CLOSED',
];

export const BLOCKING_STATUSES = new Set([
  'CHANGES_REQUESTED',
  'CONFLICTING',
  'CI_FAIL',
]);

const PRIORITY_BY_STATUS = Object.fromEntries(
  STATUS_ORDER.map((status, index) => [status, index + 1]),
);

const FAILURE_CONCLUSIONS = new Set([
  'FAILURE',
  'CANCELLED',
  'TIMED_OUT',
  'ACTION_REQUIRED',
  'STARTUP_FAILURE',
]);

const PENDING_CHECK_STATUSES = new Set([
  'QUEUED',
  'IN_PROGRESS',
  'WAITING',
  'PENDING',
  'REQUESTED',
]);

function normalizeText(value) {
  return String(value ?? '').trim().toLowerCase();
}

function includesAuthNoise(text) {
  if (!text) return false;
  if (text.includes('authorization required to deploy')) return true;
  if (text.includes('vercel') && text.includes('authoriz')) return true;
  if (text.includes('netlify') && text.includes('authoriz')) return true;
  if (text.includes('cloudflare') && (text.includes('authoriz') || text.includes('approval required'))) return true;
  return false;
}

export function isAuthOnlyFailure(check) {
  if (!check || check.kind !== 'failure') return false;
  const haystack = [check.name, check.description, check.context]
    .map(normalizeText)
    .filter(Boolean)
    .join(' ');
  return includesAuthNoise(haystack);
}

function normalizeCheck(node) {
  if (!node || typeof node !== 'object') return null;
  const type = node.__typename;

  if (type === 'CheckRun') {
    const status = String(node.status ?? '').toUpperCase();
    const conclusion = node.conclusion == null ? null : String(node.conclusion).toUpperCase();
    const name = node.name ?? '';
    const base = {
      type: 'CheckRun',
      name,
      description: '',
      context: name,
      url: node.detailsUrl ?? null,
      status,
      conclusion,
    };

    if (status && status !== 'COMPLETED') {
      return { ...base, kind: 'pending' };
    }
    if (PENDING_CHECK_STATUSES.has(status)) {
      return { ...base, kind: 'pending' };
    }
    if (conclusion && FAILURE_CONCLUSIONS.has(conclusion)) {
      return { ...base, kind: 'failure' };
    }
    // SUCCESS, NEUTRAL, SKIPPED, STALE, or unknown completed conclusions count as passed/non-blocking.
    return { ...base, kind: 'passed' };
  }

  if (type === 'StatusContext') {
    const state = String(node.state ?? '').toUpperCase();
    const context = node.context ?? '';
    const description = node.description ?? '';
    const base = {
      type: 'StatusContext',
      name: context,
      description,
      context,
      url: node.targetUrl ?? null,
      status: state,
      conclusion: state,
    };

    if (state === 'PENDING') return { ...base, kind: 'pending' };
    if (state === 'FAILURE' || state === 'ERROR') return { ...base, kind: 'failure' };
    // SUCCESS, EXPECTED, or unknown states are treated as passed/non-blocking.
    return { ...base, kind: 'passed' };
  }

  return null;
}

function getCheckName(check) {
  return check.name || check.context || 'unnamed check';
}

function summarizeChecks(rollup) {
  const nodes = rollup?.contexts?.nodes;
  const list = Array.isArray(nodes) ? nodes : [];
  const checks = { total: 0, passed: 0, failed: 0, authFailed: 0, pending: 0 };
  const failedChecks = [];
  const authFailedChecks = [];

  for (const node of list) {
    const normalized = normalizeCheck(node);
    if (!normalized) continue;
    checks.total += 1;

    if (normalized.kind === 'pending') {
      checks.pending += 1;
      continue;
    }
    if (normalized.kind === 'failure') {
      checks.failed += 1;
      if (isAuthOnlyFailure(normalized)) {
        checks.authFailed += 1;
        authFailedChecks.push(getCheckName(normalized));
      } else {
        failedChecks.push(getCheckName(normalized));
      }
      continue;
    }
    checks.passed += 1;
  }

  return { checks, failedChecks, authFailedChecks };
}

function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function formatNameList(names, limit = 2) {
  if (!Array.isArray(names) || names.length === 0) return '';
  const shown = names.slice(0, limit);
  const rest = names.length - shown.length;
  const base = shown.join(', ');
  return rest > 0 ? `${base} (+${rest} more)` : base;
}

export function classifyPullRequest(pr) {
  if (!pr || typeof pr !== 'object') {
    throw new TypeError('classifyPullRequest: pr must be an object');
  }

  const repo = pr.repository?.nameWithOwner ?? '';
  const number = pr.number;
  const title = pr.title ?? '';
  const url = pr.url ?? '';
  const updatedAt = pr.updatedAt ?? null;
  const isDraft = Boolean(pr.isDraft);
  const mergeable = pr.mergeable ?? 'UNKNOWN';
  const reviewDecision = pr.reviewDecision ?? null;
  const state = String(pr.state ?? '').toUpperCase();

  const { checks, failedChecks, authFailedChecks } = summarizeChecks(pr.statusCheckRollup);
  const realFailures = failedChecks.length;
  const authFailures = authFailedChecks.length;

  let status;
  let reason;
  let nextAction;

  if (state === 'MERGED') {
    status = 'MERGED';
    reason = 'Pull request was merged.';
    nextAction = 'Merged';
  } else if (state === 'CLOSED') {
    status = 'CLOSED';
    reason = 'Pull request was closed without merge.';
    nextAction = 'Closed without merge';
  } else if (reviewDecision === 'CHANGES_REQUESTED') {
    status = 'CHANGES_REQUESTED';
    reason = 'Review requested changes.';
    nextAction = 'Address review feedback and push';
  } else if (mergeable === 'CONFLICTING') {
    status = 'CONFLICTING';
    reason = 'Merge conflicts with the base branch.';
    nextAction = 'Rebase onto base branch';
  } else if (realFailures > 0) {
    status = 'CI_FAIL';
    const names = formatNameList(failedChecks, 2);
    reason = names
      ? `${pluralize(realFailures, 'failing check')}: ${names}.`
      : `${pluralize(realFailures, 'failing check')}.`;
    nextAction = names
      ? `Fix failing: ${names}`
      : 'Inspect failing CI check(s)';
  } else if (reviewDecision === 'APPROVED') {
    status = 'APPROVED';
    reason = 'Approved and no blocking checks detected.';
    nextAction = 'Ready — waiting for merge';
  } else if (checks.pending > 0) {
    status = 'CI_PENDING';
    reason = `${pluralize(checks.pending, 'check')} pending.`;
    nextAction = 'Wait for CI checks';
  } else if (authFailures > 0 && realFailures === 0) {
    status = 'CI_AUTH';
    reason = `${pluralize(authFailures, 'check')} failed with fork/deploy auth noise only.`;
    nextAction = 'Ignore fork deploy auth notice';
  } else if (isDraft) {
    status = 'DRAFT';
    reason = 'Draft pull request.';
    nextAction = 'Finish draft and mark ready';
  } else {
    status = 'READY';
    reason = checks.total > 0
      ? 'Checks are green and no review is blocking.'
      : 'No checks reported and no review is blocking.';
    nextAction = 'Waiting for review';
  }

  const priority = PRIORITY_BY_STATUS[status];

  return {
    repo,
    number,
    title,
    url,
    updatedAt,
    state: state || 'OPEN',
    status,
    priority,
    isBlocking: BLOCKING_STATUSES.has(status),
    reason,
    nextAction,
    checks: {
      ...checks,
      failedNames: [...failedChecks],
      authNames: [...authFailedChecks],
    },
  };
}

export function triagePullRequests(prs) {
  if (!Array.isArray(prs)) {
    throw new TypeError('triagePullRequests: prs must be an array');
  }

  return prs
    .map((pr) => classifyPullRequest(pr))
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      const aTime = a.updatedAt ? Date.parse(a.updatedAt) : 0;
      const bTime = b.updatedAt ? Date.parse(b.updatedAt) : 0;
      if (bTime !== aTime) return bTime - aTime;
      if (a.repo !== b.repo) return a.repo.localeCompare(b.repo);
      return (a.number ?? 0) - (b.number ?? 0);
    });
}

export function summarize(items) {
  const summary = {
    total: 0,
    blocking: 0,
    byStatus: Object.fromEntries(STATUS_ORDER.map((status) => [status, 0])),
  };

  if (!Array.isArray(items)) return summary;

  for (const item of items) {
    summary.total += 1;
    const status = item?.status;
    if (status && Object.hasOwn(summary.byStatus, status)) {
      summary.byStatus[status] += 1;
    }
    if (item?.isBlocking) summary.blocking += 1;
  }

  return summary;
}
