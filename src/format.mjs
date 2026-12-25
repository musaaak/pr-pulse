const STATUS_COLORS = {
  CHANGES_REQUESTED: '\u001b[31m', // red
  CONFLICTING: '\u001b[31m', // red
  CI_FAIL: '\u001b[31m', // red
  APPROVED: '\u001b[32m', // green
  CI_PENDING: '\u001b[33m', // yellow
  CI_AUTH: '\u001b[36m', // cyan
  DRAFT: '\u001b[90m', // gray
  READY: '\u001b[34m', // blue
  MERGED: '\u001b[35m', // magenta
  CLOSED: '\u001b[90m', // gray
};

const RESET = '\u001b[0m';
const BOLD = '\u001b[1m';
const DIM = '\u001b[2m';

function useColor(optionColor) {
  if (optionColor === false) return false;
  if (Object.hasOwn(process.env, 'NO_COLOR') && process.env.NO_COLOR !== '') return false;
  return Boolean(optionColor);
}

function paint(text, code, enabled) {
  if (!enabled || !code) return text;
  return `${code}${text}${RESET}`;
}

function padEnd(text, width) {
  const s = String(text ?? '');
  if (s.length >= width) return s;
  return s + ' '.repeat(width - s.length);
}

function truncate(text, maxLength) {
  const s = String(text ?? '');
  if (maxLength <= 0) return '';
  if (s.length <= maxLength) return s;
  if (maxLength <= 1) return s.slice(0, maxLength);
  return `${s.slice(0, maxLength - 1)}…`;
}

function formatPrCell(item, maxWidth) {
  const ref = `${item.repo || '?'}#${item.number ?? '?'}`;
  const title = item.title ? String(item.title).trim() : '';
  const full = title ? `${ref} ${title}` : ref;
  return truncate(full, maxWidth);
}

function formatChecksCell(checks) {
  if (!checks || checks.total === 0) return 'no checks';
  const parts = [];
  if (checks.failed > 0) {
    const real = checks.failed - (checks.authFailed || 0);
    if (real > 0) parts.push(`${real} fail`);
    if (checks.authFailed > 0) parts.push(`${checks.authFailed} auth`);
  }
  if (checks.pending > 0) parts.push(`${checks.pending} pending`);
  if (checks.passed > 0) parts.push(`${checks.passed} pass`);
  if (parts.length === 0) return `${checks.total} total`;
  return parts.join(', ');
}

function pluralize(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function normalizeStateLabel(stateLabel) {
  const value = String(stateLabel ?? 'open').trim().toLowerCase();
  if (value === 'merged' || value === 'closed' || value === 'all' || value === 'open') return value;
  return 'open';
}

function subjectLabel(stateLabel, total) {
  switch (normalizeStateLabel(stateLabel)) {
    case 'merged':
      return pluralize(total, 'merged PR');
    case 'closed':
      return pluralize(total, 'closed PR');
    case 'all':
      return pluralize(total, 'pull request');
    case 'open':
    default:
      return pluralize(total, 'open PR');
  }
}

function emptyStateMessage(stateLabel) {
  switch (normalizeStateLabel(stateLabel)) {
    case 'merged':
      return 'No merged pull requests found.';
    case 'closed':
      return 'No closed pull requests found.';
    case 'all':
      return 'No matching pull requests found.';
    case 'open':
    default:
      return 'No open pull requests found.';
  }
}

function formatSummaryLine(summary, colorEnabled, stateLabel = 'open') {
  const total = summary?.total ?? 0;
  const byStatus = summary?.byStatus ?? {};
  const blocking = summary?.blocking ?? 0;
  const approved = byStatus.APPROVED ?? 0;
  const ready = byStatus.READY ?? 0;
  const draft = byStatus.DRAFT ?? 0;
  const pending = byStatus.CI_PENDING ?? 0;
  const auth = byStatus.CI_AUTH ?? 0;
  const merged = byStatus.MERGED ?? 0;
  const closed = byStatus.CLOSED ?? 0;
  const normalizedState = normalizeStateLabel(stateLabel);

  const parts = [];
  parts.push(`${blocking} blocking`);
  if (approved > 0) parts.push(`${approved} approved`);
  if (pending > 0) parts.push(`${pending} pending`);
  if (auth > 0) parts.push(`${auth} auth-only`);
  if (draft > 0) parts.push(`${draft} draft`);
  if (ready > 0) parts.push(`${ready} waiting`);
  if (merged > 0 && normalizedState !== 'merged') parts.push(`${merged} merged`);
  if (closed > 0 && normalizedState !== 'closed') parts.push(`${closed} closed`);

  const headline = `pr-pulse: ${subjectLabel(normalizedState, total)}`;
  const detail = parts.length > 0 ? ` (${parts.join(', ')})` : '';
  return paint(headline + detail, BOLD, colorEnabled);
}

export function formatSummary(summary, { color = true, stateLabel = 'open' } = {}) {
  const colorEnabled = useColor(color);
  return formatSummaryLine(summary ?? { total: 0, blocking: 0, byStatus: {} }, colorEnabled, stateLabel);
}

export function formatTable(items, summary, { color = true, urls = false, stateLabel = 'open' } = {}) {
  const colorEnabled = useColor(color);
  const list = Array.isArray(items) ? items : [];
  const safeSummary = summary ?? { total: list.length, blocking: 0, byStatus: {} };

  const lines = [];
  lines.push(formatSummaryLine(safeSummary, colorEnabled, stateLabel));

  if (list.length === 0) {
    lines.push(emptyStateMessage(stateLabel));
    return lines.join('\n');
  }

  const headers = {
    status: 'STATUS',
    pr: 'PR',
    checks: 'CHECKS',
    nextAction: 'NEXT ACTION',
  };

  const rows = list.map((item) => ({
    status: item.status || 'UNKNOWN',
    pr: formatPrCell(item, 72),
    checks: formatChecksCell(item.checks),
    nextAction: truncate(item.nextAction || '', 44),
    url: item.url || '',
    raw: item,
  }));

  const widths = {
    status: Math.max(headers.status.length, ...rows.map((r) => r.status.length)),
    pr: Math.max(headers.pr.length, ...rows.map((r) => r.pr.length)),
    checks: Math.max(headers.checks.length, ...rows.map((r) => r.checks.length)),
    nextAction: Math.max(headers.nextAction.length, ...rows.map((r) => r.nextAction.length)),
  };

  // Cap PR column to keep table readable, but never break content mid-cell (we already truncated).
  widths.pr = Math.min(widths.pr, 72);
  widths.nextAction = Math.min(widths.nextAction, 44);

  const headerLine = [
    padEnd(headers.status, widths.status),
    padEnd(headers.pr, widths.pr),
    padEnd(headers.checks, widths.checks),
    padEnd(headers.nextAction, widths.nextAction),
  ].join('  ');

  const divider = [
    '-'.repeat(widths.status),
    '-'.repeat(widths.pr),
    '-'.repeat(widths.checks),
    '-'.repeat(widths.nextAction),
  ].join('  ');

  lines.push(paint(headerLine, DIM, colorEnabled));
  lines.push(paint(divider, DIM, colorEnabled));

  for (const row of rows) {
    const statusText = padEnd(row.status, widths.status);
    const statusColored = paint(statusText, STATUS_COLORS[row.status], colorEnabled);
    const line = [
      statusColored,
      padEnd(row.pr, widths.pr),
      padEnd(row.checks, widths.checks),
      padEnd(row.nextAction, widths.nextAction),
    ].join('  ');
    lines.push(line);
    if (urls && row.url) {
      lines.push(`    ${row.url}`);
    }
  }

  return lines.join('\n');
}

export function formatJson(items, summary) {
  return JSON.stringify({ summary, items }, null, 2);
}
