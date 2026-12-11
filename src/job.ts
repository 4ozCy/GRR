// The bulk run. It lives outside any screen, so leaving the review screen or the app doesn't stop it.
// A foreground service keeps Android from freezing the app, and a notification reports the result.
import * as Notifications from 'expo-notifications';
import { Alert, AppState, Linking, Platform } from 'react-native';
import { isUnrestricted, startKeepAlive, stopKeepAlive, updateKeepAlive } from '../modules/keep-alive/index.ts';
import type { Action } from './core/actions.ts';
import { plural } from './core/repos.ts';
import { runAll } from './core/run.ts';
import { applyChange, type Repo } from './github/api.ts';
import { getState, setList, setState, type Job } from './session.ts';

let stopRequested = false;

/**
 * Asks for unrestricted battery use, the Android setting that stops the OS freezing the app in the background.
 * Resolves right away when it's already on or the platform has no such setting.
 */
export function askBackgroundPermission(): Promise<void> {
  if (Platform.OS !== 'android' || isUnrestricted()) return Promise.resolve();
  return new Promise((resolve) => {
    Alert.alert(
      'Keep it running',
      'Android pauses apps in the background to save battery, so a bulk run stops when you leave GHRMT. Allow unrestricted battery use and it keeps going.',
      [
        { text: 'Not now', style: 'cancel', onPress: () => resolve() },
        {
          text: 'Allow',
          onPress: () => {
            Linking.sendIntent('android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', [{ key: 'package', value: 'com.ghrr.app' }]).catch(() => {});
            resolve();
          },
        },
      ],
      { cancelable: false },
    );
  });
}

const patchJob = (patch: Partial<Job>) => {
  const job = getState().job;
  if (job) setState({ job: { ...job, ...patch } });
};

export function stopJob() {
  stopRequested = true;
  patchJob({ stopping: true });
}

/** Clears a finished run so the next one starts clean. */
export function clearJob() {
  setState({ job: null });
}

async function notifyDone(action: Action, ok: number, failed: number, stopped: boolean, fatal: string | null) {
  // In the foreground the screen already shows the result, so only notify when the app is away.
  if (AppState.currentState === 'active') return;
  const title = fatal ? 'GHRMT stopped' : stopped ? 'GHRMT stopped early' : failed ? 'GHRMT finished with errors' : 'GHRMT finished';
  const body = fatal ? fatal : `${plural(ok, 'repo')} ${action.done}${failed ? `, ${plural(failed, 'repo')} failed` : ''}. Open the app to review.`;
  await Notifications.scheduleNotificationAsync({ content: { title, body }, trigger: { channelId: 'runs' } }).catch(() => {});
}

/** Runs `action` on `list` (already filtered by plan()), one repo at a time. */
export async function startJob(action: Action, list: Repo[], topic = '') {
  const token = getState().token;
  if (!token || getState().job?.status === 'running') return;
  stopRequested = false;
  setState({ job: { action: action.id, topic, source: action.source, list, results: [], status: 'running', stopping: false, stopped: false, fatal: null } });

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('runs', { name: 'Finished runs', importance: 3 /* DEFAULT: shade only, no pop-up */ }).catch(() => {});
  }
  await Notifications.requestPermissionsAsync().catch(() => {});

  const n = list.length;
  const title = `${action.doing} ${plural(n, 'repo')}`;
  try {
    startKeepAlive(title, `0 of ${n} done`, 0, n);
  } catch {
    // Without the service the run still works while the app stays open.
  }

  const byName = new Map(list.map((r) => [r.fullName, r]));
  let res;
  try {
    res = await runAll(
      list.map((r) => r.fullName),
      (name) => applyChange(token, name, action.change(byName.get(name)!, topic)),
      {
        onProgress: (results) => {
          patchJob({ results });
          try {
            updateKeepAlive(title, `${results.length} of ${n} done`, results.length, n);
          } catch {}
        },
        shouldStop: () => stopRequested,
      },
    );
  } finally {
    try {
      stopKeepAlive();
    } catch {}
  }

  // Update the list in place: removed repos go, changed repos take their new state. Failures stay selected.
  const worked = new Set(res.results.filter((r) => r.ok).map((r) => r.name));
  const current = getState().lists[action.source] ?? [];
  const next = action.removes
    ? current.filter((r) => !worked.has(r.fullName))
    : current.map((r) => (worked.has(r.fullName) ? action.after(r, topic) : r));
  setList(action.source, next);
  if (getState().source === action.source) {
    const done = new Set(list.filter((r) => worked.has(r.fullName)).map((r) => r.id));
    setState({ selected: new Set([...getState().selected].filter((id) => !done.has(id))) });
  }
  patchJob({ results: res.results, status: 'done', stopping: false, stopped: res.stopped, fatal: res.fatal });

  const ok = worked.size;
  await notifyDone(action, ok, res.results.length - ok, res.stopped, res.fatal);
}
