// App-wide state: the token, who it belongs to, the repo lists and the selection.
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import type { ActionId, Source } from './core/actions.ts';
import type { Outcome } from './core/run.ts';
import { listRepos, type Repo, type User } from './github/api.ts';

type State = {
  token: string | null;
  user: User | null;
  /** Classic token scopes; null for fine-grained tokens, which don't report them. */
  scopes: string[] | null;
  /** Which list the repo screen shows. */
  source: Source;
  /** Loaded lists, one per source. Missing until first loaded. */
  lists: Partial<Record<Source, Repo[]>>;
  /** Selected repo ids in the current list. Cleared when the source changes. */
  selected: Set<number>;
  loading: boolean;
  loadError: string | null;
  /** The bulk run. Lives here, not in a screen, so it keeps going when the user leaves the screen. */
  job: Job | null;
};

export type Job = {
  action: ActionId;
  topic: string;
  source: Source;
  list: Repo[];
  results: Outcome[];
  status: 'running' | 'done';
  stopping: boolean;
  stopped: boolean;
  fatal: string | null;
};

const EMPTY = { token: null, user: null, scopes: null, source: 'owned', lists: {}, selected: new Set<number>(), loading: false, loadError: null, job: null } satisfies State;
let state: State = EMPTY;
const listeners = new Set<() => void>();

export function setState(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export const getState = () => state;
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const useSession = <T>(select: (s: State) => T) => useSyncExternalStore(subscribe, () => select(state));

/** The list for the current source, or null while it hasn't loaded. */
export const currentRepos = (s: State) => s.lists[s.source] ?? null;

/** Replaces one source's list and keeps the selection only for repos still in it. */
export function setList(source: Source, list: Repo[]) {
  const patch: Partial<State> = { lists: { ...state.lists, [source]: list } };
  if (source === state.source) {
    const ids = new Set(list.map((r) => r.id));
    patch.selected = new Set([...state.selected].filter((id) => ids.has(id)));
  }
  setState(patch);
}

/** Puts a fresh copy of a repo into every list that has it. */
export function replaceRepo(repo: Repo) {
  const lists: State['lists'] = {};
  for (const [k, list] of Object.entries(state.lists) as [Source, Repo[]][]) lists[k] = list.map((r) => (r.id === repo.id ? repo : r));
  setState({ lists });
}

/** Adds a repo to a list that has loaded. */
export function addRepo(source: Source, repo: Repo) {
  const list = state.lists[source];
  if (list && !list.some((r) => r.id === repo.id)) setState({ lists: { ...state.lists, [source]: [...list, repo] } });
}

export function removeRepo(id: number) {
  const lists: State['lists'] = {};
  for (const [k, list] of Object.entries(state.lists) as [Source, Repo[]][]) lists[k] = list.filter((r) => r.id !== id);
  setState({ lists, selected: new Set([...state.selected].filter((x) => x !== id)) });
}

// The token lives in the Android Keystore-backed SecureStore, never in plain storage.
const KEY = 'gh_token';
export const loadToken = () => SecureStore.getItemAsync(KEY);
export const saveToken = (t: string) => SecureStore.setItemAsync(KEY, t);

export async function signOut() {
  await SecureStore.deleteItemAsync(KEY);
  setState(EMPTY);
}

/** A classic token without delete_repo can list repos but every delete fails. */
export const missingDeleteScope = (scopes: string[] | null) => scopes !== null && !scopes.includes('delete_repo');

export function switchSource(source: Source) {
  if (source === state.source) return;
  setState({ source, selected: new Set(), loadError: null });
  if (!state.lists[source]) refreshRepos();
}

/** Reloads the current list. */
export async function refreshRepos() {
  const { token: t, source } = state;
  if (!t || state.loading) return;
  setState({ loading: true, loadError: null });
  try {
    setList(source, await listRepos(t, source));
  } catch (e) {
    setState({ loadError: e instanceof Error ? e.message : 'Couldn’t load repos.' });
  } finally {
    setState({ loading: false });
  }
}
