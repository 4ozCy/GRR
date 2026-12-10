import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Linking, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmSheet } from '../components/confirm-sheet.tsx';
import { Button, Field, Icon, Message, ProgressBar, Stat, StatusPanel, footer, text } from '../components/ui.tsx';
import { Stage } from '../components/vfx.tsx';
import { plural, sortRepos } from '../core/repos.ts';
import { askBackgroundPermission, clearJob, startJob, stopJob } from '../job.ts';
import { RESTORE_URL } from '../github/api.ts';
import { enterFade, enterUp } from '../motion.ts';
import { missingDeleteScope, useSession } from '../session.ts';
import { colors, radius, space, type } from '../theme.ts';

export default function Review() {
  const insets = useSafeAreaInsets();
  const token = useSession((s) => s.token);
  const user = useSession((s) => s.user);
  const scopes = useSession((s) => s.scopes);
  const repos = useSession((s) => s.repos);
  const selected = useSession((s) => s.selected);
  const job = useSession((s) => s.job);
  const [typed, setTyped] = useState('');
  const [asking, setAsking] = useState(false);

  // Before a run: the selection, sorted. During or after a run: the list the run was started with.
  const picked = useMemo(() => sortRepos((repos ?? []).filter((r) => selected.has(r.id)), 'oldest'), [repos, selected]);
  const list = job?.list ?? picked;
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
  if (!list.length) return <Message icon="checklist" title="Nothing selected" body="Go back and pick the repos to delete." action={<Button label="Back" onPress={() => router.back()} />} />;

  const n = list.length;
  const confirmed = typed.trim().toLowerCase() === user.login.toLowerCase();
  const noScope = missingDeleteScope(scopes);
  const statusOf = (name: string) => (phase.kind === 'review' ? undefined : phase.results.find((r) => r.name === name));

  const results = phase.kind === 'review' ? [] : phase.results;
  const deleted = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  const tone = phase.kind === 'working' ? 'busy' : phase.kind === 'done' ? (failed.length || phase.fatal || phase.stopped ? (deleted ? 'warning' : 'error') : 'success') : null;

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={list}
        keyExtractor={(r) => String(r.id)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: (phase.kind === 'review' ? 230 : space.xl) + insets.bottom }}
        ListHeaderComponent={
          <View style={{ padding: space.lg, gap: space.lg }}>
            {phase.kind === 'review' ? (
              <View style={{ gap: space.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <Icon name="fact-check" size={16} color={colors.danger} />
                  <Text style={[type.status, { color: colors.danger }]}>REVIEW · NOTHING DELETED YET</Text>
                </View>
                <Text style={type.display}>{plural(n, 'repo')}</Text>
                <View style={s.stats}>
                  <Stat value={list.filter((r) => r.private).length} label="private" />
                  <Stat value={list.filter((r) => r.fork).length} label="forks" />
                  <Stat value={list.reduce((a, r) => a + r.stars, 0)} label="stars lost" />
                </View>
                {noScope ? (
                  <View style={s.notice}>
                    <Icon name="lock-outline" size={18} color={colors.warn} />
                    <Text style={{ color: colors.warn, fontSize: 14, lineHeight: 20, flex: 1 }}>
                      This token is missing the delete_repo scope, so every delete will fail. Sign out and make a new token with it ticked.
                    </Text>
                  </View>
                ) : null}
              </View>
            ) : (
              <View style={{ gap: space.xl }}>
                <Stage tone={tone!} progress={n ? results.length / n : 0} seed="delete" word="Deleted" />
                <Animated.View entering={enterFade} key={phase.kind} style={{ gap: space.sm }}>
                  {phase.kind === 'working' ? (
                    <StatusPanel tone="busy" title={stopping ? 'Stopping after this one…' : 'Deleting repos…'}>
                      <ProgressBar value={results.length / n} />
                      <Text style={text.body}>
                        {results.length} of {n} done. You can leave the app; we’ll notify you when it’s done.
                      </Text>
                      <Button label="Stop" icon="stop" kind="secondary" disabled={stopping} onPress={stopJob} />
                    </StatusPanel>
                  ) : (
                    <>
                      <StatusPanel tone={tone as 'success' | 'warning' | 'error'} title={deleted ? `Deleted ${plural(deleted, 'repo')}` : 'Nothing deleted'}>
                        <Text style={text.body} selectable>
                          {phase.fatal
                            ? `Stopped: ${phase.fatal}`
                            : phase.stopped
                              ? `You stopped the run. ${plural(n - results.length, 'repo')} weren’t touched.`
                              : failed.length
                                ? `${plural(failed.length, 'repo')} couldn’t be deleted. The reasons are below; they stay selected so you can try again.`
                                : 'GitHub confirmed every delete.'}
                        </Text>
                      </StatusPanel>
                      {deleted ? (
                        <Text style={text.small}>Changed your mind? GitHub keeps most deleted repos for 90 days. Forks usually can’t come back.</Text>
                      ) : null}
                      {deleted ? <Button label="Restore on GitHub" icon="restore" kind="secondary" onPress={() => Linking.openURL(RESTORE_URL)} /> : null}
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
            <Text style={text.label}>{phase.kind === 'review' ? 'Will be deleted, oldest first' : 'Progress'}</Text>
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
                  <Icon name="delete-outline" size={20} color={colors.textFaint} />
                )}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[type.rowTitle, st?.ok && { color: colors.textFaint, textDecorationLine: 'line-through' }]} numberOfLines={1}>
                  {item.name}
                </Text>
                {st && !st.ok ? (
                  <Text style={[type.meta, { color: colors.danger }]} selectable>
                    {st.error}
                  </Text>
                ) : (
                  <Text style={type.meta} numberOfLines={1}>
                    {item.private ? 'Private' : 'Public'}
                    {item.fork ? ' · Fork' : ''}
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
          <Text style={text.small}>
            Type <Text style={{ color: colors.text, fontWeight: '700' }}>{user.login}</Text> to confirm
          </Text>
          <Field value={typed} onChangeText={setTyped} placeholder={user.login} icon="keyboard" />
          <Button icon="delete-forever" kind="danger" label={`Delete ${plural(n, 'repo')}`} disabled={!confirmed} onPress={() => setAsking(true)} />
        </View>
      ) : null}
      <ConfirmSheet
        visible={asking}
        icon="delete-forever"
        title={`Delete ${plural(n, 'repo')}?`}
        points={[
          { icon: 'inventory-2', text: 'Each repo is deleted from GitHub with its issues, pull requests, wiki, releases and stars.' },
          { icon: 'restore', text: 'GitHub keeps most deleted repos for 90 days under Settings › Repositories. Forks usually can’t be restored.' },
          { icon: 'pan-tool', text: 'Repos go one at a time, oldest first. You can stop part-way.' },
          { icon: 'notifications', text: 'Keeps going if you leave the app, and sends a notification when it’s done.' },
        ]}
        confirmLabel="Delete"
        onCancel={() => setAsking(false)}
        onConfirm={async () => {
          setAsking(false);
          await askBackgroundPermission();
          startJob(list);
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  stats: { flexDirection: 'row', gap: space.lg, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  notice: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: radius.sm, backgroundColor: colors.warnSoft },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
