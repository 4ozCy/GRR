import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Linking, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmSheet } from '../components/confirm-sheet.tsx';
import { Button, Field, Icon, Message, ProgressBar, Stat, StatusPanel, footer, text, type IconName } from '../components/ui.tsx';
import { Stage } from '../components/vfx.tsx';
import { actionById, plan, type Action } from '../core/actions.ts';
import { plural, sortRepos } from '../core/repos.ts';
import { RESTORE_URL } from '../github/api.ts';
import { askBackgroundPermission, clearJob, startJob, stopJob } from '../job.ts';
import { enterFade, enterUp } from '../motion.ts';
import { missingDeleteScope, useSession } from '../session.ts';
import { colors, radius, space, type } from '../theme.ts';

/** What the confirm sheet spells out before a run. */
function pointsFor(a: Action): { icon: IconName; text: string }[] {
  const first: { icon: IconName; text: string }[] =
    a.id === 'delete'
      ? [
          { icon: 'inventory-2', text: 'GitHub deletes each repo with its issues, pull requests, wiki, releases and stars.' },
          { icon: 'restore', text: 'GitHub keeps most deleted repos for 90 days under Settings › Repositories. Forks usually can’t come back.' },
        ]
      : a.id === 'public'
        ? [
            { icon: 'public', text: 'Anyone on the internet can read the code, history and issues.' },
            { icon: 'key', text: 'Secrets you ever committed go public too. Rotate those keys first.' },
          ]
        : [{ icon: a.icon, text: a.hint }];
  return [
    ...first,
    { icon: 'pan-tool', text: 'GHRMT works through them one at a time, oldest first. You can stop part-way.' },
    { icon: 'notifications', text: 'You can leave the app. It keeps going and sends a notification at the end.' },
  ];
}

export default function Review() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ action?: string; topic?: string }>();
  const token = useSession((s) => s.token);
  const user = useSession((s) => s.user);
  const scopes = useSession((s) => s.scopes);
  const lists = useSession((s) => s.lists);
  const selected = useSession((s) => s.selected);
  const job = useSession((s) => s.job);
  const [typed, setTyped] = useState('');
  const [asking, setAsking] = useState(false);

  // A running or finished job wins over the URL, so reopening the screen shows the live run.
  const action = actionById(job?.action ?? params.action);
  const topic = job?.topic ?? params.topic ?? '';
  const repos = action ? lists[action.source] : undefined;

  const { todo, skipped } = useMemo(() => {
    if (!action) return { todo: [], skipped: [] };
    return plan(action, sortRepos((repos ?? []).filter((r) => selected.has(r.id)), 'oldest'), topic);
  }, [action, repos, selected, topic]);
  const list = job?.list ?? todo;
  const phase = job
    ? job.status === 'running'
      ? { kind: 'working' as const, results: job.results }
      : { kind: 'done' as const, results: job.results, stopped: job.stopped, fatal: job.fatal }
    : { kind: 'review' as const };
  const stopping = job?.stopping ?? false;

  const jobStatus = job?.status;
  const jobFailed = job?.results.some((r) => !r.ok) || !!job?.fatal;
  useEffect(() => {
    if (jobStatus !== 'done') return;
    Haptics.notificationAsync(jobFailed ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success);
  }, [jobStatus, jobFailed]);

  if (!token || !user) return <Message icon="lock-outline" title="Signed out" body="Go back and sign in again." />;
  if (!action) return <Message icon="bolt" title="No action" body="Go back, select repos and pick an action." action={<Button label="Back" onPress={() => router.back()} />} />;
  if (!list.length)
    return (
      <Message
        icon="checklist"
        title={skipped.length ? 'Nothing to change' : 'Nothing selected'}
        body={skipped.length ? `GHRMT would skip all ${plural(skipped.length, 'repo')}: ${skipped[0].reason}` : 'Go back and pick some repos.'}
        action={<Button label="Back" onPress={() => router.back()} />}
      />
    );

  const n = list.length;
  const confirmed = !action.danger || typed.trim().toLowerCase() === user.login.toLowerCase();
  const results = phase.kind === 'review' ? [] : phase.results;
  const okCount = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  const tone = phase.kind === 'working' ? 'busy' : phase.kind === 'done' ? (failed.length || phase.fatal || phase.stopped ? (okCount ? 'warning' : 'error') : 'success') : null;
  const statusOf = (name: string) => results.find((r) => r.name === name);
  const tint = action.danger ? colors.danger : colors.text;
  const what = `${action.label}${topic ? ` “${topic}”` : ''}`;

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={list}
        keyExtractor={(r) => String(r.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: (phase.kind === 'review' ? (action.danger ? 230 : 130) : space.xl) + insets.bottom }}
        ListHeaderComponent={
          <View style={{ padding: space.lg, gap: space.lg }}>
            {phase.kind === 'review' ? (
              <View style={{ gap: space.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <Icon name={action.icon} size={16} color={tint} />
                  <Text style={[type.status, { color: tint, flex: 1 }]} numberOfLines={1}>
                    {what.toUpperCase()} · NOTHING CHANGED YET
                  </Text>
                </View>
                <Text style={type.display}>{plural(n, 'repo')}</Text>
                <View style={s.stats}>
                  {action.id === 'delete' ? (
                    <>
                      <Stat value={list.filter((r) => r.private).length} label="private" />
                      <Stat value={list.filter((r) => r.fork).length} label="forks" />
                      <Stat value={list.reduce((a, r) => a + r.stars, 0)} label="stars lost" />
                    </>
                  ) : (
                    <>
                      <Stat value={n} label="will change" />
                      <Stat value={skipped.length} label="skipped" />
                      <Stat value={list.filter((r) => r.private).length} label="private" />
                    </>
                  )}
                </View>
                {action.id === 'delete' && missingDeleteScope(scopes) ? (
                  <Notice icon="lock-outline" text="This token is missing the delete_repo scope, so every delete will fail. Sign out and make a new token with it ticked." />
                ) : null}
                {action.id === 'public' ? <Notice icon="key" text="Public means the whole history. If you ever committed a password or API key, rotate it before you go on." /> : null}
                {skipped.length ? (
                  <View style={{ gap: space.xs }}>
                    <Text style={text.label}>Skipping {plural(skipped.length, 'repo')}</Text>
                    {skipped.slice(0, 8).map(({ repo, reason }) => (
                      <Text key={repo.id} style={type.meta} numberOfLines={1}>
                        {repo.name}: {reason}
                      </Text>
                    ))}
                    {skipped.length > 8 ? <Text style={type.meta}>and {skipped.length - 8} more</Text> : null}
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={{ gap: space.xl }}>
                <Stage tone={tone!} progress={n ? results.length / n : 0} seed={action.danger ? 'delete' : action.id} word={action.stamp} />
                <Animated.View entering={enterFade} key={phase.kind} style={{ gap: space.sm }}>
                  {phase.kind === 'working' ? (
                    <StatusPanel tone="busy" title={stopping ? 'Stopping after this one…' : `${action.doing} repos…`}>
                      <ProgressBar value={results.length / n} />
                      <Text style={text.body}>
                        {results.length} of {n} done. You can leave the app; GHRMT sends a notification when it finishes.
                      </Text>
                      <Button label="Stop" icon="stop" kind="secondary" disabled={stopping} onPress={stopJob} />
                    </StatusPanel>
                  ) : (
                    <>
                      <StatusPanel tone={tone as 'success' | 'warning' | 'error'} title={okCount ? `${plural(okCount, 'repo')} ${action.done}` : 'Nothing changed'}>
                        <Text style={text.body} selectable>
                          {phase.fatal
                            ? `Stopped: ${phase.fatal}`
                            : phase.stopped
                              ? `You stopped the run. GHRMT left ${plural(n - results.length, 'repo')} untouched.`
                              : failed.length
                                ? `${plural(failed.length, 'repo')} failed. The reasons are below, and those repos stay selected so you can retry.`
                                : 'GitHub confirmed every change.'}
                        </Text>
                      </StatusPanel>
                      {action.id === 'delete' && okCount ? (
                        <>
                          <Text style={text.small}>Changed your mind? GitHub keeps most deleted repos for 90 days. Forks usually can’t come back.</Text>
                          <Button label="Restore on GitHub" icon="restore" kind="secondary" onPress={() => Linking.openURL(RESTORE_URL)} />
                        </>
                      ) : null}
                      <Button
                        label="Done"
                        onPress={() => {
                          clearJob();
                          router.back();
                        }}
                      />
                    </>
                  )}
                </Animated.View>
              </View>
            )}
            <Text style={text.label}>{phase.kind === 'review' ? 'Will change, oldest first' : 'Progress'}</Text>
          </View>
        }
        renderItem={({ item, index }) => {
          const st = statusOf(item.fullName);
          const active = phase.kind === 'working' && !st && index === results.length;
          return (
            <Animated.View entering={index < 12 ? enterUp(index * 30) : undefined} style={s.row}>
              <View style={{ width: 24, alignItems: 'center' }}>
                {st ? (
                  <Icon name={st.ok ? 'check' : 'error-outline'} size={20} color={st.ok ? colors.success : colors.danger} />
                ) : active ? (
                  <Icon name="more-horiz" size={20} color={colors.text} />
                ) : (
                  <Icon name={action.icon} size={20} color={colors.textFaint} />
                )}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[type.rowTitle, st?.ok && action.removes && { color: colors.textFaint, textDecorationLine: 'line-through' }]} numberOfLines={1}>
                  {action.source === 'owned' ? item.name : item.fullName}
                </Text>
                {st && !st.ok ? (
                  <Text style={[type.meta, { color: colors.danger }]} selectable>
                    {st.error}
                  </Text>
                ) : (
                  <Text style={type.meta} numberOfLines={1}>
                    {item.private ? 'Private' : 'Public'}
                    {item.fork ? ' · Fork' : ''}
                    {item.archived ? ' · Archived' : ''}
                    {item.stars ? ` · ★ ${item.stars}` : ''}
                  </Text>
                )}
              </View>
            </Animated.View>
          );
        }}
      />
      {phase.kind === 'review' ? (
        <View style={[footer, { paddingBottom: space.lg + insets.bottom }]}>
          {action.danger ? (
            <>
              <Text style={text.small}>
                Type <Text style={{ color: colors.text, fontWeight: '700' }}>{user.login}</Text> to confirm
              </Text>
              <Field value={typed} onChangeText={setTyped} placeholder={user.login} icon="keyboard" />
            </>
          ) : null}
          <Button icon={action.icon} kind={action.danger ? 'danger' : 'primary'} label={`${action.label} ${plural(n, 'repo')}`} disabled={!confirmed} onPress={() => setAsking(true)} />
        </View>
      ) : null}
      <ConfirmSheet
        visible={asking}
        danger={action.danger}
        icon={action.icon}
        title={`${what} on ${plural(n, 'repo')}?`}
        points={pointsFor(action)}
        confirmLabel={action.label}
        onCancel={() => setAsking(false)}
        onConfirm={async () => {
          setAsking(false);
          await askBackgroundPermission();
          startJob(action, list, topic);
        }}
      />
    </View>
  );
}

function Notice({ icon, text: body }: { icon: IconName; text: string }) {
  return (
    <View style={s.notice}>
      <Icon name={icon} size={18} color={colors.warn} />
      <Text style={{ color: colors.warn, fontSize: 14, lineHeight: 20, flex: 1 }}>{body}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  stats: { flexDirection: 'row', gap: space.lg, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  notice: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.sm, backgroundColor: colors.warnSoft },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
