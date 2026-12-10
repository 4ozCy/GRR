// App-wide state: the token, who it belongs to, the repo list and the selection.
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { listRepos, type Repo, type User } from './github/api.ts';
import type { Outcome } from './core/run.ts';

type State = {
  token: string | null;
  user: User | null;
  /** Classic token scopes; null for fine-grained tokens, which don't report them. */
  scopes: string[] | null;
  repos: Repo[] | null;
  selected: Set<number>;
  loading: boolean;
  loadError: string | null;
  /** The delete run. Lives here, not in a screen, so it keeps going when the user leaves the screen. */
  job: Job | null;
};

export type Job = {
  list: Repo[];
  results: Outcome[];
  status: 'running' | 'done';
  stopping: boolean;
  stopped: boolean;
  fatal: string | null;
};

let state: State = { token: null, user: null, scopes: null, repos: null, selected: new Set(), loading: false, loadError: null, job: null };
const listeners = new Set<() => void>();

export function setState(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export const getState = () => state;
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const useSession = <T>(select: (s: State) => T) => useSyncExternalStore(subscribe, () => select(state));

// The token lives in the Android Keystore-backed SecureStore, never in plain storage.
const KEY = 'gh_token';
export const loadToken = () => SecureStore.getItemAsync(KEY);
export const saveToken = (t: string) => SecureStore.setItemAsync(KEY, t);

export async function signOut() {
  await SecureStore.deleteItemAsync(KEY);
  setState({ token: null, user: null, scopes: null, repos: null, selected: new Set(), job: null });
}

/** A classic token without delete_repo can list repos but every delete fails. */
export const missingDeleteScope = (scopes: string[] | null) => scopes !== null && !scopes.includes('delete_repo');

/** Reloads the repo list. Keeps the selection only for repos that still exist. */
export async function refreshRepos() {
  const t = state.token;
  if (!t || state.loading) return;
  setState({ loading: true, loadError: null });
  try {
    const list = await listRepos(t);
    const ids = new Set(list.map((r) => r.id));
    setState({ repos: list, selected: new Set([...state.selected].filter((id) => ids.has(id))) });
  } catch (e) {
    setState({ loadError: e instanceof Error ? e.message : 'Couldn’t load repos.' });
  } finally {
    setState({ loading: false });
  }
}
