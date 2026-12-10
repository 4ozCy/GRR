/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Repo } from '../github/api.ts';
import { ALL, ago, filterRepos, sortRepos, upTo } from './repos.ts';
import { deleteAll } from './run.ts';

const repo = (id: number, name: string, created: string, extra: Partial<Repo> = {}): Repo => ({
  id,
  name,
  fullName: `me/${name}`,
  private: false,
  fork: false,
  archived: false,
  createdAt: created,
  pushedAt: created,
  size: id,
  stars: 0,
  description: null,
  language: null,
  ...extra,
});

const R = [
  repo(1, 'beta', '2021-05-01T00:00:00Z', { pushedAt: '2024-01-01T00:00:00Z' }),
  repo(2, 'alpha', '2019-01-01T00:00:00Z', { private: true, pushedAt: '2025-06-01T00:00:00Z' }),
  repo(3, 'gamma', '2023-03-01T00:00:00Z', { fork: true, pushedAt: null }),
  repo(4, 'delta', '2020-07-01T00:00:00Z', { archived: true, description: 'Old Thing' }),
];

test('sorts by creation date both ways', () => {
  assert.deepEqual(sortRepos(R, 'oldest').map((r) => r.id), [2, 4, 1, 3]);
  assert.deepEqual(sortRepos(R, 'newest').map((r) => r.id), [3, 1, 4, 2]);
});

test('least active uses last push, falling back to creation', () => {
  assert.deepEqual(sortRepos(R, 'stale').map((r) => r.id), [4, 3, 1, 2]);
});

test('name and size sorts', () => {
  assert.deepEqual(sortRepos(R, 'name').map((r) => r.name), ['alpha', 'beta', 'delta', 'gamma']);
  assert.deepEqual(sortRepos(R, 'size').map((r) => r.id), [4, 3, 2, 1]);
});

test('sort does not mutate input', () => {
  const before = R.map((r) => r.id);
  sortRepos(R, 'newest');
  assert.deepEqual(R.map((r) => r.id), before);
});

test('filters by kind and search', () => {
  assert.equal(filterRepos(R, ALL, '').length, 4);
  assert.deepEqual(filterRepos(R, { ...ALL, private: false }, '').map((r) => r.id), [1, 3, 4]);
  assert.deepEqual(filterRepos(R, { ...ALL, forks: false, archived: false }, '').map((r) => r.id), [1, 2]);
  assert.deepEqual(filterRepos(R, ALL, 'old thing').map((r) => r.id), [4]);
  assert.deepEqual(filterRepos(R, ALL, ' ALP ').map((r) => r.id), [2]);
});

test('upTo selects this row and everything above it', () => {
  const shown = sortRepos(R, 'oldest');
  assert.deepEqual(upTo(shown, 1), [2, 4, 1]);
  assert.deepEqual(upTo(shown, 2), [2]);
  assert.deepEqual(upTo(shown, 99), []);
});

test('ago', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  assert.equal(ago(null, now), 'never');
  assert.equal(ago('2025-12-31T12:00:00Z', now), 'today');
  assert.equal(ago('2025-12-20T00:00:00Z', now), '12d ago');
  assert.equal(ago('2025-09-01T00:00:00Z', now), '4mo ago');
  assert.equal(ago('2022-01-01T00:00:00Z', now), '4y ago');
});

const noWait = async () => {};

test('deletes in order and reports progress', async () => {
  const seen: string[] = [];
  const progress: number[] = [];
  const res = await deleteAll(['a', 'b', 'c'], async (n) => void seen.push(n), { wait: noWait, onProgress: (r) => progress.push(r.length) });
  assert.deepEqual(seen, ['a', 'b', 'c']);
  assert.deepEqual(progress, [1, 2, 3]);
  assert.equal(res.results.every((r) => r.ok), true);
  assert.equal(res.stopped, false);
});

test('keeps going past a failed repo', async () => {
  const res = await deleteAll(['a', 'b'], async (n) => {
    if (n === 'a') throw { status: 404, message: 'Not found.' };
  }, { wait: noWait });
  assert.deepEqual(res.results, [{ name: 'a', ok: false, error: 'Not found.' }, { name: 'b', ok: true }]);
});

test('waits out a rate limit and retries', async () => {
  let calls = 0;
  const waits: number[] = [];
  const res = await deleteAll(['a'], async () => {
    if (++calls === 1) throw { status: 403, retryAfter: 5, message: 'limited' };
  }, { wait: async (ms) => void waits.push(ms), gapMs: 0 });
  assert.equal(calls, 2);
  assert.deepEqual(waits, [5000]);
  assert.equal(res.results[0].ok, true);
});

test('gives up after repeated rate limits', async () => {
  let calls = 0;
  const res = await deleteAll(['a'], async () => {
    calls++;
    throw { status: 429, retryAfter: 1, message: 'limited' };
  }, { wait: noWait });
  assert.equal(calls, 3);
  assert.equal(res.results[0].ok, false);
});

test('stops everything on a rejected token', async () => {
  const seen: string[] = [];
  const res = await deleteAll(['a', 'b', 'c'], async (n) => {
    seen.push(n);
    throw { status: 401, message: 'bad token' };
  }, { wait: noWait });
  assert.deepEqual(seen, ['a']);
  assert.equal(res.fatal, 'bad token');
});

test('stop request ends the run between repos', async () => {
  let stop = false;
  const seen: string[] = [];
  const res = await deleteAll(['a', 'b', 'c'], async (n) => {
    seen.push(n);
    if (n === 'a') stop = true;
  }, { wait: noWait, shouldStop: () => stop });
  assert.deepEqual(seen, ['a']);
  assert.equal(res.stopped, true);
});
