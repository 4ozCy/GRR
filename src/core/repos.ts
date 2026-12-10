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

export function filterRepos(repos: Repo[], f: Filters, query: string): Repo[] {
  const q = query.trim().toLowerCase();
  return repos.filter(
    (r) =>
      (r.private ? f.private : f.public) &&
      (f.forks || !r.fork) &&
      (f.archived || !r.archived) &&
      (!q || r.name.toLowerCase().includes(q) || (r.description ?? '').toLowerCase().includes(q)),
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
