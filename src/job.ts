// The delete run. It lives outside any screen, so leaving the review screen or the app doesn't stop it.
// When it finishes while the app is in the background, a notification tells the user.
import * as Notifications from 'expo-notifications';
import { Alert, AppState, Linking, Platform } from 'react-native';
import { deleteAll } from './core/run.ts';
import { plural } from './core/repos.ts';
import { deleteRepo, type Repo } from './github/api.ts';
import { getState, setState, type Job } from './session.ts';
import { isUnrestricted, startKeepAlive, stopKeepAlive, updateKeepAlive } from '../modules/keep-alive/index.ts';

let stopRequested = false;

/**
 * Asks once for unrestricted battery use, the Android setting that stops the OS freezing the app in the background.
 * Resolves right away when it's already on or the platform has no such setting.
 */
export function askBackgroundPermission(): Promise<void> {
  if (Platform.OS !== 'android' || isUnrestricted()) return Promise.resolve();
  return new Promise((resolve) => {
    Alert.alert(
      'Keep deletes running',
      'Android pauses apps in the background to save battery, so deletes stop when you leave GHRR. Allow unrestricted battery use so they keep going.',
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

async function notifyDone(deleted: number, failed: number, stopped: boolean, fatal: string | null) {
  // In the foreground the screen already shows the result, so only notify when the app is away.
  if (AppState.currentState === 'active') return;
  const title = fatal ? 'GHRR stopped' : stopped ? 'GHRR stopped early' : failed ? 'GHRR finished with errors' : 'GHRR finished';
  const body = fatal
    ? fatal
    : `${plural(deleted, 'repo')} deleted${failed ? `, ${plural(failed, 'repo')} failed` : ''}. Open the app to review.`;
  await Notifications.scheduleNotificationAsync({ content: { title, body }, trigger: { channelId: 'deletes' } }).catch(() => {});
}

export async function startJob(list: Repo[]) {
  const token = getState().token;
  if (!token || getState().job?.status === 'running') return;
  stopRequested = false;
  setState({ job: { list, results: [], status: 'running', stopping: false, stopped: false, fatal: null } });

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('deletes', {
      name: 'Delete progress',
      importance: 3, // AndroidImportance.DEFAULT: shows in the shade, no heads-up pop
    }).catch(() => {});
  }
  await Notifications.requestPermissionsAsync().catch(() => {});

  // A foreground service stops Android from freezing the app while the user is elsewhere.
  const n = list.length;
  const title = `Deleting ${plural(n, 'repo')}`;
  try {
    startKeepAlive(title, `0 of ${n} done`, 0, n);
  } catch {
    // Without the service the run still works while the app stays open.
  }

  let res;
  try {
    res = await deleteAll(
      list.map((r) => r.fullName),
      (name) => deleteRepo(token, name),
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

  // Drop deleted repos from the list and the selection; failures stay selected for a retry.
  const gone = new Set(res.results.filter((r) => r.ok).map((r) => r.name));
  const s = getState();
  const left = (s.repos ?? []).filter((r) => !gone.has(r.fullName));
  setState({
    repos: left,
    selected: new Set([...s.selected].filter((id) => left.some((r) => r.id === id))),
    job: s.job && { ...s.job, results: res.results, status: 'done', stopping: false, stopped: res.stopped, fatal: res.fatal },
  });

  const deleted = res.results.filter((r) => r.ok).length;
  await notifyDone(deleted, res.results.length - deleted, res.stopped, res.fatal);
}
