import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Icon, Message, Stat, text, type IconName } from '../components/ui.tsx';
import { SOURCES } from '../core/actions.ts';
import { formatSize, insights, monthYear, plural, quickPicks } from '../core/repos.ts';
import type { Repo } from '../github/api.ts';
import { CSS_EASE_OUT, enterUp } from '../motion.ts';
import { currentRepos, setState, useSession } from '../session.ts';
import { colors, space, type } from '../theme.ts';

export default function Insights() {
  const insets = useSafeAreaInsets();
  const repos = useSession(currentRepos);
  const source = useSession((s) => s.source);
  const data = useMemo(() => (repos ? insights(repos) : null), [repos]);

  if (!repos || !data) return <Message loading title="Loading repos" />;
  if (!data.count) return <Message icon="inventory-2" title="No repos" body="This list is empty, so there’s nothing to count." action={<Button label="Back" onPress={() => router.back()} />} />;

  const top = data.languages.slice(0, 8);
  const max = top[0]?.count ?? 1;
  const cleanup = quickPicks(repos);
  const selectThese = (ids: number[]) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setState({ selected: new Set(ids) });
    router.back();
  };

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: space.lg, paddingTop: insets.top + 56, paddingBottom: insets.bottom + space.xl, gap: space.xl }}>
      <Text style={text.label}>{SOURCES.find((s) => s.value === source)?.label} · {plural(data.count, 'repo')}</Text>

      <Animated.View entering={enterUp(0)} style={s.grid}>
        {(
          [
            [data.count, 'repos'],
            [data.private, 'private'],
            [data.forks, 'forks'],
            [data.archived, 'archived'],
            [data.stars, 'stars'],
            [formatSize(data.sizeKb), 'on disk'],
          ] as const
        ).map(([value, label]) => (
          <View key={label} style={{ width: '30%' }}>
            <Stat value={value} label={label} />
          </View>
        ))}
      </Animated.View>

      {top.length ? (
        <Animated.View entering={enterUp(80)} style={{ gap: space.sm }}>
          <Text style={text.h2}>Languages</Text>
          {top.map((l) => (
            <View key={l.name} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={type.rowTitle}>{l.name}</Text>
                <Text style={[type.meta, { fontVariant: ['tabular-nums'] }]}>{l.count}</Text>
              </View>
              <View style={s.track}>
                <Animated.View
                  style={[s.fill, { width: `${(l.count / max) * 100}%`, transitionProperty: 'width', transitionDuration: '400ms', transitionTimingFunction: CSS_EASE_OUT }]}
                />
              </View>
            </View>
          ))}
        </Animated.View>
      ) : null}

      {cleanup.length ? (
        <Animated.View entering={enterUp(160)} style={{ gap: space.sm }}>
          <Text style={text.h2}>Clean-up candidates</Text>
          {cleanup.map((q) => (
            <Row key={q.id} icon="checklist" title={q.label} meta={plural(q.ids.length, 'repo')} action="Select" onPress={() => selectThese(q.ids)} />
          ))}
        </Animated.View>
      ) : null}

      <Animated.View entering={enterUp(240)} style={{ gap: space.sm }}>
        <Text style={text.h2}>Standouts</Text>
        <Standout icon="history" label="Oldest" repo={data.oldest} meta={(r) => `created ${monthYear(r.createdAt)}`} />
        <Standout icon="fiber-new" label="Newest" repo={data.newest} meta={(r) => `created ${monthYear(r.createdAt)}`} />
        <Standout icon="storage" label="Biggest" repo={data.biggest} meta={(r) => formatSize(r.size)} />
        <Standout icon="star" label="Most starred" repo={data.starred} meta={(r) => `★ ${r.stars}`} />
      </Animated.View>
    </ScrollView>
  );
}

function Standout({ icon, label, repo, meta }: { icon: IconName; label: string; repo: Repo | null; meta: (r: Repo) => string }) {
  if (!repo) return null;
  return <Row icon={icon} title={repo.name} meta={`${label} · ${meta(repo)}`} action="Open" onPress={() => Linking.openURL(repo.url)} />;
}

function Row({ icon, title, meta, action, onPress }: { icon: IconName; title: string; meta: string; action: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${action} ${title}`} onPress={onPress}>
      {({ pressed }) => (
        <View style={[s.row, pressed && { backgroundColor: colors.surfaceStrong }]}>
          <Icon name={icon} size={20} color={colors.textDim} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={type.rowTitle} numberOfLines={1}>
              {title}
            </Text>
            <Text style={type.meta} numberOfLines={1}>
              {meta}
            </Text>
          </View>
          <Text style={[text.label, { color: colors.text }]}>{action}</Text>
        </View>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.lg, columnGap: '5%', paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  track: { height: 6, borderRadius: 2, backgroundColor: colors.surfaceStrong, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 60, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
