import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, Image, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionSheet } from '../components/action-sheet.tsx';
import { Button, Field, Icon, Message, RollingNumber, Segmented, Skeleton, footer, text, type IconName } from '../components/ui.tsx';
import { SOURCES, type Source } from '../core/actions.ts';
import type { Repo } from '../github/api.ts';
import { ALL, SORTS, ago, filterRepos, formatSize, languages, monthYear, plural, quickPicks, sortRepos, toCsv, upTo, type Filters, type SortMode } from '../core/repos.ts';
import { CSS_EASE_OUT, enterFade, enterUp } from '../motion.ts';
import { currentRepos, getState, refreshRepos, setState, signOut, switchSource, useSession } from '../session.ts';
import { colors, fonts, radius, space, type } from '../theme.ts';

const ROW = 84;

export default function Repos() {
  const insets = useSafeAreaInsets();
  const { token, user, selected, loading, loadError: error, source } = useSession((s) => s);
  const repos = useSession(currentRepos);
  const [sort, setSort] = useState<SortMode>('oldest');
  const [filters, setFilters] = useState<Filters>(ALL);
  const [query, setQuery] = useState('');
  const [lang, setLang] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!token) router.replace('/');
    else if (!repos && !loading && !error) refreshRepos();
  }, [token, repos, loading, error]);
  const refresh = refreshRepos;

  const shown = useMemo(() => sortRepos(filterRepos(repos ?? [], filters, query, lang), sort), [repos, filters, query, lang, sort]);
  const langs = useMemo(() => languages(repos ?? []).slice(0, 12), [repos]);
  const quick = useMemo(() => quickPicks(shown), [shown]);
  const select = (ids: number[], on: boolean) => {
    const next = new Set(getState().selected);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    setState({ selected: next });
  };
  const toggle = (r: Repo) => {
    Haptics.selectionAsync();
    select([r.id], !selected.has(r.id));
  };
  const range = (r: Repo) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    select(upTo(shown, r.id), true);
  };
  const allShown = shown.length > 0 && shown.every((r) => selected.has(r.id));
  const changeSource = (v: Source) => {
    setLang(null);
    switchSource(v);
  };
  const exportCsv = () => Share.share({ title: 'GHRMT repos', message: toCsv(shown) }).catch(() => {});

  function askSignOut() {
    Alert.alert('Sign out?', 'The token is removed from this phone. Revoke it on GitHub too if you won’t use it again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => signOut().then(() => router.replace('/')) },
    ]);
  }

  if (!user) return null;
  const n = selected.size;

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={repos ? shown : []}
        keyExtractor={(r) => String(r.id)}
        getItemLayout={(_, i) => ({ length: ROW, offset: ROW * i, index: i })}
        initialNumToRender={12}
        windowSize={7}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading && !!repos} onRefresh={refresh} tintColor={colors.text} colors={[colors.accentText]} progressBackgroundColor={colors.text} />}
        contentContainerStyle={{ paddingTop: insets.top, paddingBottom: (n ? 130 : space.xl) + insets.bottom }}
        ListHeaderComponent={
          <View style={{ padding: space.lg, gap: space.lg }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <Image source={{ uri: user.avatar }} style={s.avatar} accessibilityIgnoresInvertColors />
              <View style={{ flex: 1 }}>
                <Text style={text.label}>GHRMT</Text>
                <Text style={type.title} numberOfLines={1} selectable>
                  {user.login}
                </Text>
              </View>
              <HeaderButton icon="add" label="New repo" onPress={() => router.push('/create')} />
              <HeaderButton icon="insights" label="Insights" onPress={() => router.push('/insights')} />
              <HeaderButton icon="ios-share" label="Export shown repos as CSV" onPress={exportCsv} disabled={!shown.length} />
              <HeaderButton icon="logout" label="Sign out" onPress={askSignOut} />
            </View>

            <View style={s.stats}>
              <View style={{ flex: 1 }}>
                <RollingNumber value={repos?.length ?? 0} style={type.number} />
                <Text style={text.label}>Repos</Text>
              </View>
              <View style={{ flex: 1 }}>
                <RollingNumber value={n} style={type.number} />
                <Text style={text.label}>Selected</Text>
              </View>
            </View>

            <Segmented options={SOURCES} value={source} onChange={changeSource} />

            <Field value={query} onChangeText={setQuery} placeholder="Search name, description or topic" icon="search" />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }} style={{ marginHorizontal: -space.lg }}>
              <View style={{ width: space.lg - space.sm }} />
              {SORTS.map((o) => (
                <Toggle key={o.value} label={o.label} on={sort === o.value} onPress={() => setSort(o.value)} />
              ))}
              <View style={{ width: space.lg - space.sm }} />
            </ScrollView>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {(['public', 'private', 'forks', 'archived'] as const).map((k) => (
                <Toggle key={k} label={k} icon={filters[k] ? 'check' : 'close'} on={filters[k]} quiet onPress={() => setFilters({ ...filters, [k]: !filters[k] })} />
              ))}
            </View>
            {langs.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }} style={{ marginHorizontal: -space.lg }}>
                <View style={{ width: space.lg - space.sm }} />
                <Toggle label="All languages" on={!lang} onPress={() => setLang(null)} />
                {langs.map((l) => (
                  <Toggle key={l.name} label={`${l.name} ${l.count}`} on={lang === l.name} onPress={() => setLang(lang === l.name ? null : l.name)} />
                ))}
                <View style={{ width: space.lg - space.sm }} />
              </ScrollView>
            ) : null}
            {quick.length ? (
              <View style={{ gap: space.sm }}>
                <Text style={text.label}>Quick select</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  {quick.map((q) => (
                    <Toggle key={q.id} label={`${q.label} ${q.ids.length}`} on={q.ids.every((id) => selected.has(id))} quiet onPress={() => select(q.ids, !q.ids.every((id) => selected.has(id)))} />
                  ))}
                </View>
              </View>
            ) : null}

            {repos && shown.length ? (
              <View style={{ gap: space.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={text.small}>{plural(shown.length, 'repo')} shown</Text>
                  <Pressable accessibilityRole="button" hitSlop={8} onPress={() => (Haptics.selectionAsync(), select(shown.map((r) => r.id), !allShown))} style={{ minHeight: 36, justifyContent: 'center' }}>
                    <Text style={[text.small, { color: colors.text, textDecorationLine: 'underline' }]}>{allShown ? 'Clear shown' : 'Select all shown'}</Text>
                  </Pressable>
                </View>
                <Text style={text.small}>Tap a repo to select it, long-press to select it and everything above, or tap › to open it.</Text>
              </View>
            ) : null}
            {error ? <Message icon="cloud-off" title="Couldn’t load repos" body={error} action={<Button label="Try again" icon="refresh" onPress={refresh} />} /> : null}
          </View>
        }
        ListEmptyComponent={
          !repos ? (
            error ? undefined : (
              <View style={{ paddingHorizontal: space.lg, gap: space.lg }}>
                {Array.from({ length: 6 }, (_, i) => (
                  <View key={i} style={{ gap: space.sm }}>
                    <Skeleton width="55%" height={16} />
                    <Skeleton width="80%" height={12} />
                  </View>
                ))}
              </View>
            )
          ) : (
            <Message
              icon="inventory-2"
              title={repos.length ? 'Nothing matches' : 'No repos'}
              body={repos.length ? 'Change the search or filters.' : source === 'owned' ? 'This account doesn’t own any repositories.' : source === 'starred' ? 'You haven’t starred any repos.' : 'You aren’t watching any repos.'}
            />
          )
        }
        renderItem={({ item, index }) => (
          <Animated.View entering={index < 10 ? enterUp(index * 30) : undefined}>
            <RepoRow repo={item} full={source !== 'owned'} on={selected.has(item.id)} sort={sort} onPress={() => toggle(item)} onLongPress={() => range(item)} onOpen={() => router.push(`/repo/${item.id}`)} />
          </Animated.View>
        )}
      />
      {n ? (
        <Animated.View entering={enterFade} style={[footer, { paddingBottom: space.lg + insets.bottom }]}>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Button icon="bolt" label={`Actions · ${plural(n, 'repo')}`} onPress={() => setMenu(true)} />
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Clear selection" onPress={() => setState({ selected: new Set() })} style={s.clear}>
              <Icon name="close" color={colors.textDim} />
            </Pressable>
          </View>
        </Animated.View>
      ) : null}
      <ActionSheet
        visible={menu}
        source={source}
        count={n}
        onClose={() => setMenu(false)}
        onPick={(a, topic) => router.push({ pathname: '/review', params: topic ? { action: a.id, topic } : { action: a.id } })}
      />
    </View>
  );
}

function HeaderButton({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} hitSlop={4} onPress={onPress} style={[s.iconBtn, disabled && { opacity: 0.4 }]}>
      <Icon name={icon} color={colors.textDim} />
    </Pressable>
  );
}

function Toggle({ label, on, onPress, icon, quiet }: { label: string; on: boolean; onPress: () => void; icon?: 'check' | 'close'; quiet?: boolean }) {
  const fill = on && !quiet;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={() => (Haptics.selectionAsync(), onPress())}
      style={({ pressed }) => [s.toggle, fill && { backgroundColor: colors.text, borderColor: colors.text }, quiet && !on && { opacity: 0.55 }, pressed && { opacity: 0.7 }]}
    >
      {icon ? <Icon name={icon} size={14} color={fill ? colors.bg : colors.text} /> : null}
      <Text style={[s.toggleText, { color: fill ? colors.bg : colors.text }]}>{label}</Text>
    </Pressable>
  );
}

function RepoRow({ repo, full, on, sort, onPress, onLongPress, onOpen }: { repo: Repo; full: boolean; on: boolean; sort: SortMode; onPress: () => void; onLongPress: () => void; onOpen: () => void }) {
  const tags = [repo.private ? 'Private' : null, repo.fork ? 'Fork' : null, repo.archived ? 'Archived' : null].filter(Boolean).join(' · ');
  const when = sort === 'stale' ? `pushed ${ago(repo.pushedAt)}` : sort === 'size' ? formatSize(repo.size) : `created ${monthYear(repo.createdAt)}`;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={full ? repo.fullName : repo.name}
      accessibilityHint="Tap to select. Long-press to select it and every repo above it"
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
    >
      {({ pressed }) => (
        <Animated.View
          style={[
            s.row,
            { transitionProperty: 'backgroundColor', transitionDuration: '150ms', transitionTimingFunction: CSS_EASE_OUT },
            on && { backgroundColor: colors.accentSoft },
            pressed && { backgroundColor: colors.surfaceStrong },
          ]}
        >
          <Animated.View
            style={[
              s.box,
              { transitionProperty: ['backgroundColor', 'borderColor', 'transform'], transitionDuration: '150ms', transitionTimingFunction: CSS_EASE_OUT },
              on && { backgroundColor: colors.text, borderColor: colors.text },
              pressed && { transform: [{ scale: 0.9 }] },
            ]}
          >
            {on ? <Icon name="check" size={16} color={colors.bg} /> : null}
          </Animated.View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={type.rowTitle} numberOfLines={1}>
              {full ? repo.fullName : repo.name}
            </Text>
            <Text style={type.meta} numberOfLines={1}>
              {[repo.language, repo.description || (repo.language ? null : 'No description')].filter(Boolean).join(' · ')}
            </Text>
            <Text style={[type.meta, { fontVariant: ['tabular-nums'] }]} numberOfLines={1}>
              {when}
              {repo.stars ? ` · ★ ${repo.stars}` : ''}
              {tags ? ` · ${tags}` : ''}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`Open ${repo.name}`} hitSlop={8} onPress={onOpen} style={s.open}>
            <Icon name="chevron-right" size={24} color={colors.textDim} />
          </Pressable>
        </Animated.View>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.surfaceStrong },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stats: { flexDirection: 'row', gap: space.lg, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36, paddingHorizontal: space.md, borderRadius: 2, borderWidth: 1.5, borderColor: colors.borderStrong },
  toggleText: { fontFamily: fonts.displayBold, fontSize: 17, letterSpacing: 0.6, textTransform: 'uppercase' },
  row: { height: ROW, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  box: { width: 24, height: 24, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  open: { width: 44, height: 56, marginRight: -space.sm, alignItems: 'center', justifyContent: 'center' },
  clear: { width: 54, minHeight: 54, borderRadius: radius.sm, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
});
