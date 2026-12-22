import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { check, statement } from './cla.mjs';

const owner = { databaseId: 12090689 };
const dependabot = { databaseId: 49699333 };
const alice = { databaseId: 11 };
const bob = { databaseId: 12 };
const pr = (author, ...users) => ({
  author,
  commits: { totalCount: 1, nodes: [{ commit: { authors: {
    totalCount: users.length, nodes: users.map(user => ({ user })),
  } } }] },
});
const signature = (user, overrides) => ({
  author: user, body: statement, url: 'https://github.com/example#' + user.databaseId,
  lastEditedAt: null, ...overrides,
});

test('accepts only an exact, original, versioned comment by the contributor', () => {
  const pull = pr(alice, alice);
  for (const comments of [
    [], [signature(bob)], [signature(alice, { lastEditedAt: '2026-10-01' })],
    [signature(alice, { body: 'I disagree. ' + statement })],
    [signature(alice, { body: statement.replace('v1.0', 'v0.9') })],
  ]) assert.deepEqual(check(pull, comments).missing, [11]);
  assert.deepEqual(check(pull, [signature(alice)]).missing, []);
});

test('checks the submitter and every co-author once and records each signature', () => {
  const pull = pr(alice, owner, bob, bob);
  assert.deepEqual(check(pull, [signature(alice)]).missing, [12]);
  assert.deepEqual(check(pull, [signature(bob)]).missing, [11]);
  const result = check(pull, [signature(alice), signature(bob)]);
  assert.deepEqual(result.missing, []);
  assert.equal(result.signed.length, 2);
  assert.equal(result.signed[0].url, signature(alice).url);
});

test('owner and Dependabot exemptions never cover another author', () => {
  for (const account of [owner, dependabot]) {
    assert.deepEqual(check(pr(account, account), []).missing, []);
    assert.deepEqual(check(pr(account, account, alice), []).missing, [11]);
  }
});

test('unknown people and truncated author lists need manual review', () => {
  const truncated = pr(owner, owner);
  truncated.commits.totalCount++;
  const incomplete = pr(owner, owner);
  incomplete.commits.nodes[0].commit.authors.totalCount++;
  for (const pull of [pr(null, owner), pr(owner, null), pr(owner), truncated, incomplete]) {
    assert.throws(() => check(pull, []), /author|identity|commit/i);
  }
});

test('the signature in the agreement and template matches the check', () => {
  for (const path of ['../../CLA.md', '../pull_request_template.md']) {
    assert.ok(readFileSync(new URL(path, import.meta.url), 'utf8').includes(statement));
  }
});
