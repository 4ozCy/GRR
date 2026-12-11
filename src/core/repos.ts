// Pure list logic: sort, filter, range-select and human dates. No React, so node --test covers it.
import type { Repo } from '../github/api.ts';

export type SortMode = 'oldest' | 'newest' | 'stale' | 'name' | 'size';
export const SORTS: { value: SortMode; label: string }[] = [
  { value: 'oldest', label: 'Oldest' },
  { value: 'newest', label: 'Newest' },
  { value: 'stale', label: 'Least active' },
  { value: 'name', label: 'A–Z' },
  { value: 'size', label: 'Biggest' },
];

const t = (iso: string | null) => (iso ? Date.parse(iso) : 0);
const byName = (a: Repo, b: Repo) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });

export function sortRepos(repos: Repo[], mode: SortMode): Repo[] {
  const out = [...repos];
  const cmp: Record<SortMode, (a: Repo, b: Repo) => number> = {
    oldest: (a, b) => t(a.createdAt) - t(b.createdAt),
    newest: (a, b) => t(b.createdAt) - t(a.createdAt),
    // A repo never pushed to counts as last active when it was created.
    stale: (a, b) => t(a.pushedAt ?? a.createdAt) - t(b.pushedAt ?? b.createdAt),
    name: () => 0,
    size: (a, b) => b.size - a.size,
  };
  return out.sort((a, b) => cmp[mode](a, b) || byName(a, b));
}

/** Which kinds to show. Public and private are both on by default; a repo shows if its visibility is on. */
export type Filters = { public: boolean; private: boolean; forks: boolean; archived: boolean };
export const ALL: Filters = { public: true, private: true, forks: true, archived: true };

/** `lang` narrows to one language when set. The search matches name, owner, description and topics. */
export function filterRepos(repos: Repo[], f: Filters, query: string, lang: string | null = null): Repo[] {
  const q = query.trim().toLowerCase();
  return repos.filter(
    (r) =>
      (r.private ? f.private : f.public) &&
      (f.forks || !r.fork) &&
      (f.archived || !r.archived) &&
      (!lang || r.language === lang) &&
      (!q || r.fullName.toLowerCase().includes(q) || (r.description ?? '').toLowerCase().includes(q) || r.topics.some((x) => x.includes(q))),
  );
}

/** Ids from the top of the shown list down to `id`, inclusive: "this one and everything above it". */
export function upTo(shown: Repo[], id: number): number[] {
  const i = shown.findIndex((r) => r.id === id);
  return i < 0 ? [] : shown.slice(0, i + 1).map((r) => r.id);
}

export function ago(iso: string | null, now = Date.now()): string {
  if (!iso) return 'never';
  const days = Math.floor((now - Date.parse(iso)) / 86_400_000);
  if (days < 1) return 'today';
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

export const monthYear = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', year: 'numeric' });

export const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

/** Most common languages first, for the language filter. Repos with no detected language are left out. */
export function languages(repos: Repo[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of repos) if (r.language) counts.set(r.language, (counts.get(r.language) ?? 0) + 1);
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

const YEAR = 365 * 86_400_000;
const lastActive = (r: Repo) => t(r.pushedAt ?? r.createdAt);

/** One-tap selections for the usual clean-up targets. */
export const QUICK: { id: string; label: string; test: (r: Repo, now: number) => boolean }[] = [
  { id: 'empty', label: 'Empty', test: (r) => r.size === 0 },
  // A fork's pushed_at starts as the parent's last push, so "never pushed" means no push after the fork was made.
  { id: 'untouched', label: 'Untouched forks', test: (r) => r.fork && lastActive(r) <= t(r.createdAt) + 60_000 },
  { id: 'stale', label: 'No push in 2y', test: (r, now) => now - lastActive(r) > 2 * YEAR },
  { id: 'nodesc', label: 'No description', test: (r) => !r.description?.trim() },
  { id: 'nostars', label: 'No stars', test: (r) => r.stars === 0 },
];

export function insights(repos: Repo[], now = Date.now()) {
  const top = (cmp: (a: Repo, b: Repo) => number) => (repos.length ? [...repos].sort(cmp)[0] : null);
  return {
    count: repos.length,
    private: repos.filter((r) => r.private).length,
    forks: repos.filter((r) => r.fork).length,
    archived: repos.filter((r) => r.archived).length,
    stars: repos.reduce((a, r) => a + r.stars, 0),
    sizeKb: repos.reduce((a, r) => a + r.size, 0),
    empty: repos.filter((r) => r.size === 0).length,
    stale: repos.filter((r) => now - lastActive(r) > 2 * YEAR).length,
    languages: languages(repos),
    oldest: top((a, b) => t(a.createdAt) - t(b.createdAt)),
    newest: top((a, b) => t(b.createdAt) - t(a.createdAt)),
    biggest: top((a, b) => b.size - a.size),
    starred: top((a, b) => b.stars - a.stars),
  };
}

const cell = (v: string | number | boolean | null) => {
  const s = v === null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** A spreadsheet-ready list. Quotes any cell with a comma, quote or line break. */
export function toCsv(repos: Repo[]): string {
  const head = ['name', 'url', 'visibility', 'fork', 'archived', 'language', 'stars', 'size_kb', 'created', 'last_push', 'topics', 'description'];
  const rows = repos.map((r) =>
    [r.fullName, r.url, r.private ? 'private' : 'public', r.fork, r.archived, r.language, r.stars, r.size, r.createdAt, r.pushedAt, r.topics.join(' '), r.description].map(cell).join(','),
  );
  return [head.join(','), ...rows].join('\n');
}

export const formatSize = (kb: number) => (kb >= 1024 * 1024 ? `${(kb / 1024 / 1024).toFixed(1)} GB` : kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`);

/** The quick selects that match at least one repo, with the matching ids. */
export function quickPicks(repos: Repo[], now = Date.now()) {
  return QUICK.map((q) => ({ id: q.id, label: q.label, ids: repos.filter((r) => q.test(r, now)).map((r) => r.id) })).filter((q) => q.ids.length);
}
