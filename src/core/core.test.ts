/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Repo } from '../github/api.ts';
import { ACTIONS, actionById, actionsFor, cleanTopic, plan } from './actions.ts';
import { ALL, QUICK, ago, filterRepos, insights, languages, sortRepos, toCsv, upTo } from './repos.ts';
import { runAll } from './run.ts';
import { diff, draftOf, nameProblem, parseTopics } from './edit.ts';
import { fromBase64, parseInputs, pathProblem, refProblem, toBase64 } from './git.ts';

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
  topics: [],
  url: `https://github.com/me/${name}`,
  hasIssues: true,
  hasWiki: true,
  hasProjects: true,
  homepage: null,
  defaultBranch: 'main',
  isTemplate: false,
  forks: 0,
  openIssues: 0,
  owner: 'me',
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
  const res = await runAll(['a', 'b', 'c'], async (n) => void seen.push(n), { wait: noWait, onProgress: (r) => progress.push(r.length) });
  assert.deepEqual(seen, ['a', 'b', 'c']);
  assert.deepEqual(progress, [1, 2, 3]);
  assert.equal(res.results.every((r) => r.ok), true);
  assert.equal(res.stopped, false);
});

test('keeps going past a failed repo', async () => {
  const res = await runAll(['a', 'b'], async (n) => {
    if (n === 'a') throw { status: 404, message: 'Not found.' };
  }, { wait: noWait });
  assert.deepEqual(res.results, [{ name: 'a', ok: false, error: 'Not found.' }, { name: 'b', ok: true }]);
});

test('waits out a rate limit and retries', async () => {
  let calls = 0;
  const waits: number[] = [];
  const res = await runAll(['a'], async () => {
    if (++calls === 1) throw { status: 403, retryAfter: 5, message: 'limited' };
  }, { wait: async (ms) => void waits.push(ms), gapMs: 0 });
  assert.equal(calls, 2);
  assert.deepEqual(waits, [5000]);
  assert.equal(res.results[0].ok, true);
});

test('gives up after repeated rate limits', async () => {
  let calls = 0;
  const res = await runAll(['a'], async () => {
    calls++;
    throw { status: 429, retryAfter: 1, message: 'limited' };
  }, { wait: noWait });
  assert.equal(calls, 3);
  assert.equal(res.results[0].ok, false);
});

test('stops everything on a rejected token', async () => {
  const seen: string[] = [];
  const res = await runAll(['a', 'b', 'c'], async (n) => {
    seen.push(n);
    throw { status: 401, message: 'bad token' };
  }, { wait: noWait });
  assert.deepEqual(seen, ['a']);
  assert.equal(res.fatal, 'bad token');
});

test('stop request ends the run between repos', async () => {
  let stop = false;
  const seen: string[] = [];
  const res = await runAll(['a', 'b', 'c'], async (n) => {
    seen.push(n);
    if (n === 'a') stop = true;
  }, { wait: noWait, shouldStop: () => stop });
  assert.deepEqual(seen, ['a']);
  assert.equal(res.stopped, true);
});

const act = (id: string) => actionById(id)!;

test('every action belongs to one list and the menus cover all of them', () => {
  const total = actionsFor('owned').length + actionsFor('starred').length + actionsFor('watching').length;
  assert.equal(total, ACTIONS.length);
  assert.deepEqual(actionsFor('starred').map((a) => a.id), ['unstar']);
});

test('archive skips archived repos; other edits skip them as read-only', () => {
  const { todo, skipped } = plan(act('archive'), R);
  assert.deepEqual(todo.map((r) => r.id), [1, 2, 3]);
  assert.equal(skipped[0].reason, 'Already archived.');
  assert.match(plan(act('private'), R).skipped.find((x) => x.repo.id === 4)!.reason, /read-only/);
  assert.deepEqual(plan(act('unarchive'), R).todo.map((r) => r.id), [4]);
});

test('visibility actions skip repos already there', () => {
  assert.deepEqual(plan(act('private'), R).todo.map((r) => r.id), [1, 3]);
  assert.deepEqual(plan(act('public'), R).todo.map((r) => r.id), [2]);
});

test('topic actions build the full topic list', () => {
  const tagged = { ...R[0], topics: ['old'] };
  assert.deepEqual(act('addTopic').change(R[0], 'old'), { kind: 'topics', names: ['old'] });
  assert.equal(act('addTopic').skip(tagged, 'old'), 'Already has this topic.');
  assert.deepEqual(act('removeTopic').change(tagged, 'old'), { kind: 'topics', names: [] });
  assert.deepEqual(act('removeTopic').after(tagged, 'old').topics, []);
  assert.equal(act('removeTopic').skip(R[0], 'old'), 'Doesn’t have this topic.');
});

test('cleanTopic follows GitHub topic rules', () => {
  assert.equal(cleanTopic(' Old Projects '), 'old-projects');
  assert.equal(cleanTopic('-bad'), null);
  assert.equal(cleanTopic(''), null);
  assert.equal(cleanTopic('x'.repeat(51)), null);
});

test('language filter and counts', () => {
  const L = [repo(1, 'a', '2020-01-01T00:00:00Z', { language: 'Go' }), repo(2, 'b', '2020-01-01T00:00:00Z', { language: 'TS' }), repo(3, 'c', '2020-01-01T00:00:00Z', { language: 'TS' }), repo(4, 'd', '2020-01-01T00:00:00Z')];
  assert.deepEqual(languages(L), [{ name: 'TS', count: 2 }, { name: 'Go', count: 1 }]);
  assert.deepEqual(filterRepos(L, ALL, '', 'TS').map((r) => r.id), [2, 3]);
});

test('search also matches topics and owner', () => {
  const T = [repo(1, 'a', '2020-01-01T00:00:00Z', { topics: ['school'] }), repo(2, 'b', '2020-01-01T00:00:00Z', { fullName: 'other/b' })];
  assert.deepEqual(filterRepos(T, ALL, 'school').map((r) => r.id), [1]);
  assert.deepEqual(filterRepos(T, ALL, 'other/').map((r) => r.id), [2]);
});

test('quick selects', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  const Q = [
    repo(1, 'empty', '2025-01-01T00:00:00Z', { size: 0 }),
    repo(2, 'fork', '2025-01-01T00:00:00Z', { fork: true, pushedAt: '2024-06-01T00:00:00Z' }),
    repo(3, 'used-fork', '2025-01-01T00:00:00Z', { fork: true, pushedAt: '2025-03-01T00:00:00Z' }),
    repo(4, 'stale', '2020-01-01T00:00:00Z', { description: 'x', stars: 2 }),
  ];
  const pick = (id: string) => Q.filter((r) => QUICK.find((q) => q.id === id)!.test(r, now)).map((r) => r.id);
  assert.deepEqual(pick('empty'), [1]);
  assert.deepEqual(pick('untouched'), [2]);
  assert.deepEqual(pick('stale'), [4]);
  assert.deepEqual(pick('nodesc'), [1, 2, 3]);
  assert.deepEqual(pick('nostars'), [1, 2, 3]);
});

test('insights totals and standouts', () => {
  const i = insights(R, Date.parse('2026-01-01T00:00:00Z'));
  assert.equal(i.count, 4);
  assert.equal(i.private, 1);
  assert.equal(i.forks, 1);
  assert.equal(i.archived, 1);
  assert.equal(i.sizeKb, 10);
  assert.equal(i.oldest?.id, 2);
  assert.equal(i.newest?.id, 3);
  assert.equal(i.biggest?.id, 4);
  assert.equal(insights([]).oldest, null);
});

test('csv quotes cells with commas, quotes and line breaks', () => {
  const csv = toCsv([repo(1, 'a', '2020-01-01T00:00:00Z', { description: 'Hi, "you"\nthere', topics: ['x', 'y'] })]);
  const [head, row] = csv.split('\n');
  assert.ok(head.startsWith('name,url,visibility'));
  assert.ok(row.startsWith('me/a,https://github.com/me/a,public,false,false,,0,1,'));
  assert.ok(csv.endsWith(',x y,"Hi, ""you""\nthere"'));
});

test('nameProblem accepts GitHub names and rejects the rest', () => {
  assert.equal(nameProblem('my-repo_2.0'), null);
  assert.ok(nameProblem(''));
  assert.ok(nameProblem('..'));
  assert.ok(nameProblem('has space'));
  assert.ok(nameProblem('x'.repeat(101)));
});

test('parseTopics splits, cleans, dedupes and reports bad ones', () => {
  const { topics, bad } = parseTopics('React, react native  CLI ,,!!!');
  assert.deepEqual(topics, ['react', 'native', 'cli']);
  assert.deepEqual(bad, ['!!!']);
});

test('diff sends only changed fields', () => {
  const r = R[0];
  assert.deepEqual(diff(r, draftOf(r)), { body: {}, topics: null });
  const d = { ...draftOf(r), name: ' beta2 ', private: true, topics: 'tools' };
  assert.deepEqual(diff(r, d), { body: { name: 'beta2', private: true }, topics: ['tools'] });
});

test('base64 round-trips UTF-8 and spots binary', () => {
  for (const s of ['', 'a', 'ab', 'abc', 'héllo wörld ✓ 🎉\nline 2']) assert.equal(fromBase64(toBase64(s)), s);
  assert.equal(toBase64('hi'), 'aGk=');
  assert.equal(fromBase64('aGVs\nbG8=\n'), 'hello');
  assert.equal(fromBase64('/w=='), null);
});

test('refProblem and pathProblem catch bad names', () => {
  assert.equal(refProblem('v1.2.0'), null);
  assert.equal(refProblem('release/2026'), null);
  for (const bad of ['', 'v 1', 'a..b', 'x.lock', '-v', 'a/', 'a:b']) assert.ok(refProblem(bad), bad);
  assert.equal(pathProblem('src/app.ts'), null);
  for (const bad of ['', '/a', 'a//b', '../x', 'a/./b']) assert.ok(pathProblem(bad), bad);
});

test('parseInputs reads key=value lines', () => {
  assert.deepEqual(parseInputs('env = prod\n\nnote=a=b\noops'), { inputs: { env: 'prod', note: 'a=b' }, bad: ['oops'] });
});
