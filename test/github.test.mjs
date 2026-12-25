import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchPullRequests, fetchOpenPullRequests } from '../src/github.mjs';

function makePrNode(number, overrides = {}) {
  return {
    number,
    title: `PR ${number}`,
    url: `https://github.com/o/r/pull/${number}`,
    updatedAt: '2026-01-01T00:00:00Z',
    isDraft: false,
    mergeable: 'MERGEABLE',
    reviewDecision: null,
    state: 'OPEN',
    repository: { nameWithOwner: 'o/r' },
    statusCheckRollup: { contexts: { nodes: [] } },
    ...overrides,
  };
}

function makePage(nodes, { hasNextPage = false, endCursor = null } = {}) {
  return { nodes, pageInfo: { hasNextPage, endCursor } };
}

function graphqlPayloadFor(variables, page) {
  if (variables.login) {
    return { data: { user: { login: variables.login, pullRequests: page } } };
  }
  return { data: { viewer: { login: 'me', pullRequests: page } } };
}

function parseArgs(args) {
  const out = { query: '', vars: {} };
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    const value = args[i + 1];
    if (flag === '-f' && typeof value === 'string') {
      if (value.startsWith('query=')) out.query = value.slice('query='.length);
      else {
        const idx = value.indexOf('=');
        if (idx > -1) out.vars[value.slice(0, idx)] = value.slice(idx + 1);
      }
      i += 1;
    } else if (flag === '-F' && typeof value === 'string') {
      const idx = value.indexOf('=');
      if (idx > -1) {
        const k = value.slice(0, idx);
        const raw = value.slice(idx + 1);
        out.vars[k] = /^[0-9]+$/.test(raw) ? Number(raw) : raw;
      }
      i += 1;
    }
  }
  return out;
}

async function expectRejectsMessage(promiseOrFn, patterns) {
  let err;
  try {
    await (typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn);
  } catch (e) {
    err = e;
  }
  assert(err instanceof Error, 'Expected function to throw/reject an Error');
  for (const pattern of patterns) {
    assert.match(err.message, pattern);
  }
  return err;
}

test('fetchPullRequests paginates and passes cursor/first variables', async () => {
  const calls = [];
  const runGh = (args) => {
    const parsed = parseArgs(args);
    calls.push(parsed);
    if (calls.length === 1) {
      assert.equal(parsed.vars.after, undefined);
      return JSON.stringify(graphqlPayloadFor(parsed.vars, makePage([makePrNode(1), makePrNode(2)], { hasNextPage: true, endCursor: 'CURSOR1' })));
    }
    assert.equal(parsed.vars.after, 'CURSOR1');
    return JSON.stringify(graphqlPayloadFor(parsed.vars, makePage([makePrNode(3)], { hasNextPage: false, endCursor: null })));
  };

  const items = await fetchPullRequests({ limit: 10, runGh });
  assert.deepEqual(items.map((p) => p.number), [1, 2, 3]);
  assert.equal(calls.length, 2);
});

test('fetchPullRequests respects limit across pages', async () => {
  let callCount = 0;
  const runGh = (args) => {
    callCount += 1;
    const parsed = parseArgs(args);
    if (callCount === 1) {
      assert.equal(parsed.vars.first, 2);
      return JSON.stringify(graphqlPayloadFor(parsed.vars, makePage([makePrNode(1), makePrNode(2)], { hasNextPage: true, endCursor: 'C1' })));
    }
    throw new Error('should not fetch extra page when limit already satisfied');
  };

  const items = await fetchPullRequests({ limit: 2, runGh });
  assert.deepEqual(items.map((p) => p.number), [1, 2]);
  assert.equal(callCount, 1);
});

test('fetchPullRequests maps state to GraphQL states', async () => {
  const queries = [];
  const runGh = (args) => {
    const parsed = parseArgs(args);
    queries.push(parsed.query);
    return JSON.stringify(graphqlPayloadFor(parsed.vars, makePage([], { hasNextPage: false, endCursor: null })));
  };

  await fetchPullRequests({ state: 'open', runGh });
  await fetchPullRequests({ state: 'merged', runGh });
  await fetchPullRequests({ state: 'closed', runGh });
  await fetchPullRequests({ state: 'all', runGh });

  assert.match(queries[0], /states:\s*\[OPEN\]/);
  assert.match(queries[1], /states:\s*\[MERGED\]/);
  assert.match(queries[2], /states:\s*\[CLOSED\]/);
  assert.match(queries[3], /states:\s*\[OPEN, CLOSED, MERGED\]/);
  for (const q of queries) {
    assert.match(q, /\bstate\b/);
  }
});

test('fetchPullRequests supports user-scoped query', async () => {
  const runGh = (args) => {
    const parsed = parseArgs(args);
    assert.equal(parsed.vars.login, 'octocat');
    assert.match(parsed.query, /user\(login: \$login\)/);
    return JSON.stringify(graphqlPayloadFor(parsed.vars, makePage([makePrNode(7)], { hasNextPage: false, endCursor: null })));
  };

  const items = await fetchPullRequests({ user: 'octocat', runGh });
  assert.equal(items.length, 1);
  assert.equal(items[0].number, 7);
});

test('fetchPullRequests throws friendly ENOENT error when gh is missing', async () => {
  await expectRejectsMessage(
    () => fetchPullRequests({ runGh: () => { const e = new Error('spawn gh ENOENT'); e.code = 'ENOENT'; throw e; } }),
    [/GitHub CLI .* was not found/, /gh auth login/],
  );
});

test('fetchPullRequests throws friendly auth/permission error', async () => {
  await expectRejectsMessage(
    () => fetchPullRequests({ runGh: () => { throw new Error('HTTP 401: Bad credentials'); } }),
    [/not authenticated or lacks permission/i, /gh auth login/],
  );
});

test('fetchPullRequests throws friendly rate limit error', async () => {
  await expectRejectsMessage(
    () => fetchPullRequests({ runGh: () => { throw new Error('GraphQL: API rate limit exceeded for user'); } }),
    [/rate limit/i, /try again/i],
  );
});

test('fetchPullRequests surfaces GraphQL auth errors nicely', async () => {
  const runGh = () => JSON.stringify({ errors: [{ message: 'Resource not accessible by integration' }] });
  await expectRejectsMessage(
    () => fetchPullRequests({ runGh }),
    [/not authenticated or lacks permission/i],
  );
});

test('fetchPullRequests surfaces GraphQL rate limit errors nicely', async () => {
  const runGh = () => JSON.stringify({ errors: [{ message: 'API rate limit exceeded' }] });
  await expectRejectsMessage(
    () => fetchPullRequests({ runGh }),
    [/rate limit/i],
  );
});

test('fetchPullRequests validates limit', async () => {
  await expectRejectsMessage(
    () => fetchPullRequests({ limit: 0, runGh: () => { throw new Error('should not run'); } }),
    [/Invalid limit/],
  );
});

test('fetchOpenPullRequests remains as backward-compatible wrapper', async () => {
  const calls = [];
  const runGh = (args) => {
    const parsed = parseArgs(args);
    calls.push(parsed);
    return JSON.stringify(graphqlPayloadFor(parsed.vars, makePage([makePrNode(1)], { hasNextPage: false, endCursor: null })));
  };

  const items = await fetchOpenPullRequests({ limit: 5, runGh });
  assert.equal(items.length, 1);
  assert.equal(calls.length, 1);
  assert.match(calls[0].query, /states:\s*\[OPEN\]/);
});
