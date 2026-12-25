import { execFileSync } from 'node:child_process';

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const PAGE_SIZE = 50;

const PULL_REQUEST_FIELDS = `
  number
  title
  url
  updatedAt
  isDraft
  mergeable
  reviewDecision
  repository {
    nameWithOwner
  }
  statusCheckRollup {
    contexts(last: 50) {
      nodes {
        __typename
        ... on CheckRun {
          name
          status
          conclusion
          detailsUrl
        }
        ... on StatusContext {
          context
          state
          description
          targetUrl
        }
      }
    }
  }
`;

const VIEWER_QUERY = `
query($first: Int!, $after: String) {
  viewer {
    login
    pullRequests(states: OPEN, first: $first, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
${PULL_REQUEST_FIELDS}
      }
    }
  }
}
`;

const USER_QUERY = `
query($login: String!, $first: Int!, $after: String) {
  user(login: $login) {
    login
    pullRequests(states: OPEN, first: $first, after: $after, orderBy: {field: UPDATED_AT, direction: DESC}) {
      pageInfo {
        hasNextPage
        endCursor
      }
      nodes {
${PULL_REQUEST_FIELDS}
      }
    }
  }
}
`;

function clampLimit(value) {
  if (value == null) return DEFAULT_LIMIT;
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) {
    throw new Error(`Invalid limit: ${value}. Expected an integer between 1 and ${MAX_LIMIT}.`);
  }
  if (n > MAX_LIMIT) return MAX_LIMIT;
  return n;
}

function isAuthError(message) {
  const text = String(message ?? '').toLowerCase();
  return (
    text.includes('gh auth login') ||
    text.includes('not logged') ||
    text.includes('authentication') ||
    text.includes('http 401') ||
    text.includes('http 403') ||
    text.includes('credentials')
  );
}

function formatGhError(error) {
  if (error?.code === 'ENOENT') {
    return new Error(
      'GitHub CLI (`gh`) was not found. Install it from https://cli.github.com/ and run `gh auth login`.',
    );
  }

  const stderr = String(error?.stderr ?? '').trim();
  const stdout = String(error?.stdout ?? '').trim();
  const message = stderr || stdout || String(error?.message ?? 'Unknown error');

  if (isAuthError(message)) {
    return new Error(
      `GitHub CLI is not authenticated or lacks access. Run \`gh auth login\` and try again.\n${message}`,
    );
  }

  return new Error(`Failed to fetch pull requests via gh: ${message}`);
}

function runGhGraphql(query, variables, runGh) {
  const args = ['api', 'graphql', '-f', `query=${query}`];
  for (const [key, value] of Object.entries(variables)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'number' || typeof value === 'boolean') {
      args.push('-F', `${key}=${String(value)}`);
    } else {
      args.push('-f', `${key}=${String(value)}`);
    }
  }

  let output;
  try {
    output = runGh(args);
  } catch (error) {
    throw formatGhError(error);
  }

  let payload;
  try {
    payload = JSON.parse(output);
  } catch (error) {
    throw new Error(`Failed to parse GraphQL response from gh: ${error.message}`);
  }

  if (payload?.errors?.length) {
    const message = payload.errors.map((e) => e.message || String(e)).join('; ');
    if (isAuthError(message)) {
      throw new Error(
        `GitHub CLI is not authenticated or lacks access. Run \`gh auth login\` and try again.\n${message}`,
      );
    }
    throw new Error(`GitHub GraphQL error: ${message}`);
  }

  return payload?.data;
}

function defaultRunGh(args) {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
}

export function fetchOpenPullRequests({ user, limit = DEFAULT_LIMIT, runGh = defaultRunGh } = {}) {
  const maxItems = clampLimit(limit);
  const normalizedUser = typeof user === 'string' && user.trim() ? user.trim() : null;
  const query = normalizedUser ? USER_QUERY : VIEWER_QUERY;

  const items = [];
  let cursor = null;
  let pageCount = 0;

  while (items.length < maxItems) {
    pageCount += 1;
    if (pageCount > 20) {
      throw new Error('Pagination limit exceeded while fetching pull requests.');
    }

    const remaining = maxItems - items.length;
    const first = Math.min(PAGE_SIZE, remaining);
    const variables = normalizedUser
      ? { login: normalizedUser, first, after: cursor }
      : { first, after: cursor };

    const data = runGhGraphql(query, variables, runGh);
    const container = normalizedUser ? data?.user : data?.viewer;

    if (!container) {
      if (normalizedUser) {
        throw new Error(`GitHub user not found: ${normalizedUser}`);
      }
      throw new Error('Unable to resolve the authenticated GitHub user. Run `gh auth login`.');
    }

    const connection = container.pullRequests;
    const nodes = Array.isArray(connection?.nodes) ? connection.nodes : [];
    for (const node of nodes) {
      if (node) items.push(node);
      if (items.length >= maxItems) break;
    }

    const pageInfo = connection?.pageInfo;
    if (!pageInfo?.hasNextPage || !pageInfo?.endCursor) break;
    cursor = pageInfo.endCursor;
  }

  return items.slice(0, maxItems);
}
