// One repo: its stats, a settings form (rename, description, topics, default branch, visibility, features),
// branches you can delete, git tools (commit, tags, merge, workflows), and the actions that need more care: archive, transfer, delete, fork.
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmSheet } from '../../components/confirm-sheet.tsx';
import { Labeled, Pick, Section, ToggleRow } from '../../components/form.tsx';
import { GitTools } from '../../components/git-tools.tsx';
import { Button, Chip, Field, Icon, Message, Stat, StatusPanel, text } from '../../components/ui.tsx';
import { diff, draftOf, nameProblem, parseTopics, type Draft } from '../../core/edit.ts';
import { ago, formatSize, monthYear } from '../../core/repos.ts';
import { deleteBranch, forkRepo, listBranches, setTopics, transferRepo, updateRepo, type Branch, type Repo } from '../../github/api.ts';
import { enterUp } from '../../motion.ts';
import { addRepo, getState, removeRepo, replaceRepo, setState, useSession } from '../../session.ts';
import { colors, space, type } from '../../theme.ts';

type Note = { tone: 'success' | 'error'; title: string; body?: string } | null;

export default function RepoScreen() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const token = useSession((s) => s.token);
  const lists = useSession((s) => s.lists);
  const source = useSession((s) => s.source);
  const repo = useMemo(() => Object.values(lists).flatMap((l) => l ?? []).find((r) => String(r.id) === id) ?? null, [lists, id]);
  const mine = !!lists.owned?.some((r) => String(r.id) === id);

  if (!token) return <Message icon="lock-outline" title="Signed out" body="Go back and sign in again." />;
  if (!repo) return <Message icon="search-off" title="Repo not found" body="It may have been deleted or moved. Pull to refresh the list." action={<Button label="Back" onPress={() => router.back()} />} />;

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingTop: insets.top + 56, paddingBottom: insets.bottom + space.xl * 2, gap: space.xl }}>
      <Header repo={repo} />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Button label="Open" icon="open-in-new" kind="secondary" onPress={() => Linking.openURL(repo.url)} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label="Share" icon="ios-share" kind="secondary" onPress={() => Share.share({ message: repo.url, url: repo.url }).catch(() => {})} />
        </View>
      </View>
      {mine ? <Owned key={repo.id} token={token} repo={repo} /> : <Others token={token} repo={repo} source={source} />}
    </ScrollView>
  );
}

function Header({ repo }: { repo: Repo }) {
  return (
    <Animated.View entering={enterUp(0)} style={{ gap: space.md }}>
      <View style={{ gap: 2 }}>
        <Text style={text.label} selectable>
          {repo.owner}
        </Text>
        <Text style={text.h1} selectable>
          {repo.name}
        </Text>
      </View>
      {repo.description ? (
        <Text style={type.body} selectable>
          {repo.description}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Chip label={repo.private ? 'Private' : 'Public'} icon={repo.private ? 'lock-outline' : 'public'} />
        {repo.fork ? <Chip label="Fork" icon="call-split" /> : null}
        {repo.archived ? <Chip label="Archived" icon="inventory-2" color={colors.warn} /> : null}
        {repo.isTemplate ? <Chip label="Template" icon="content-copy" /> : null}
        {repo.language ? <Chip label={repo.language} icon="code" /> : null}
        {repo.topics.map((t) => (
          <Chip key={t} label={t} icon="sell" />
        ))}
      </View>
      <View style={s.stats}>
        <Stat value={repo.stars} label="stars" />
        <Stat value={repo.forks} label="forks" />
        <Stat value={repo.openIssues} label="open issues" />
      </View>
      <Text style={type.meta}>
        Created {monthYear(repo.createdAt)} · pushed {ago(repo.pushedAt)} · {formatSize(repo.size)} · default branch {repo.defaultBranch}
      </Text>
    </Animated.View>
  );
}

function Owned({ token, repo }: { token: string; repo: Repo }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(repo));
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [branchError, setBranchError] = useState<string | null>(null);
  const [newOwner, setNewOwner] = useState('');
  const [transferring, setTransferring] = useState(false);
  const [asking, setAsking] = useState(false);
  const [archiving, setArchiving] = useState(false);

  const loadBranches = useCallback(() => {
    listBranches(token, repo.fullName)
      .then((b) => {
        setBranchError(null);
        setBranches(b);
      })
      .catch((e) => setBranchError(e instanceof Error ? e.message : 'Couldn’t load branches.'));
    // Reload when the repo is renamed, since the path changes.
  }, [token, repo.fullName]);
  useEffect(loadBranches, [loadBranches]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const changes = diff(repo, draft);
  const dirty = Object.keys(changes.body).length > 0 || changes.topics !== null;
  const badName = nameProblem(draft.name);
  const badTopics = parseTopics(draft.topics).bad;

  async function save() {
    setSaving(true);
    setNote(null);
    try {
      let next = repo;
      if (Object.keys(changes.body).length) next = await updateRepo(token, repo.fullName, changes.body);
      if (changes.topics) {
        await setTopics(token, next.fullName, changes.topics);
        next = { ...next, topics: changes.topics };
      }
      replaceRepo(next);
      setDraft(draftOf(next));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setNote({ tone: 'success', title: 'Saved', body: changes.body.name ? `GitHub now redirects the old name to ${next.fullName}.` : undefined });
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setNote({ tone: 'error', title: 'Couldn’t save', body: e instanceof Error ? e.message : undefined });
    } finally {
      setSaving(false);
    }
  }

  function askSave() {
    if (changes.body.private !== false) return save();
    Alert.alert('Make this repo public?', 'Anyone can read the code and the full history, including secrets you ever committed.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Make public', style: 'destructive', onPress: save },
    ]);
  }

  async function setArchived(on: boolean) {
    setArchiving(true);
    setNote(null);
    try {
      const next = await updateRepo(token, repo.fullName, { archived: on });
      replaceRepo(next);
      setDraft(draftOf(next));
      setNote({ tone: 'success', title: on ? 'Archived' : 'Unarchived' });
    } catch (e) {
      setNote({ tone: 'error', title: on ? 'Couldn’t archive' : 'Couldn’t unarchive', body: e instanceof Error ? e.message : undefined });
    } finally {
      setArchiving(false);
    }
  }

  function askBranchDelete(b: Branch) {
    Alert.alert(`Delete ${b.name}?`, 'The branch and any commits only on it go away. Open pull requests from it close.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          deleteBranch(token, repo.fullName, b.name)
            .then(() => setBranches((list) => list?.filter((x) => x.name !== b.name) ?? null))
            .catch((e) => Alert.alert('Couldn’t delete the branch', e instanceof Error ? e.message : '')),
      },
    ]);
  }

  async function transfer() {
    setAsking(false);
    setTransferring(true);
    try {
      await transferRepo(token, repo.fullName, newOwner.trim());
      removeRepo(repo.id);
      Alert.alert('Transfer started', `${newOwner.trim()} may need to accept it before the repo moves.`);
      router.back();
    } catch (e) {
      setNote({ tone: 'error', title: 'Couldn’t transfer', body: e instanceof Error ? e.message : undefined });
      setTransferring(false);
    }
  }

  // Delete goes through the review screen, so it gets the same typed confirmation and restore link as bulk deletes.
  function goDelete() {
    setState({ source: 'owned', selected: new Set([repo.id]) });
    router.push({ pathname: '/review', params: { action: 'delete' } });
  }

  const deletable = (b: Branch) => !b.protected && b.name !== repo.defaultBranch;

  return (
    <>
      {note ? (
        <StatusPanel tone={note.tone} title={note.title}>
          {note.body ? (
            <Text style={text.body} selectable>
              {note.body}
            </Text>
          ) : null}
        </StatusPanel>
      ) : null}

      {repo.archived ? (
        <StatusPanel tone="warning" title="Read-only">
          <Text style={text.body}>GitHub locks archived repos. Unarchive it to edit settings or branches.</Text>
          <Button label="Unarchive" icon="unarchive" busy={archiving} onPress={() => setArchived(false)} />
        </StatusPanel>
      ) : (
        <Section title="Settings">
          <Labeled label="Name" warn={draft.name !== repo.name ? badName : null} note={draft.name.trim() !== repo.name && !badName ? 'Renaming keeps a redirect from the old URL.' : undefined}>
            <Field value={draft.name} onChangeText={(v) => set('name', v)} placeholder="repo-name" icon="drive-file-rename-outline" />
          </Labeled>
          <Labeled label="Description">
            <Field value={draft.description} onChangeText={(v) => set('description', v)} placeholder="What it does" icon="notes" />
          </Labeled>
          <Labeled label="Website">
            <Field value={draft.homepage} onChangeText={(v) => set('homepage', v)} placeholder="https://…" icon="link" />
          </Labeled>
          <Labeled label="Topics" warn={badTopics.length ? `Not valid: ${badTopics.join(', ')}` : null} note="Separate with spaces or commas.">
            <Field value={draft.topics} onChangeText={(v) => set('topics', v)} placeholder="cli school old" icon="sell" />
          </Labeled>
          {branches && branches.length > 1 ? (
            <Labeled label="Default branch">
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: space.xs }}>
                {branches.map((b) => (
                  <Pick key={b.name} label={b.name} on={draft.defaultBranch === b.name} onPress={() => set('defaultBranch', b.name)} />
                ))}
              </ScrollView>
            </Labeled>
          ) : null}
          <View>
            <ToggleRow label="Private" hint="Only you and collaborators can see it." value={draft.private} onChange={(v) => set('private', v)} disabled={repo.fork && !repo.private} />
            <ToggleRow label="Issues" value={draft.hasIssues} onChange={(v) => set('hasIssues', v)} />
            <ToggleRow label="Wiki" value={draft.hasWiki} onChange={(v) => set('hasWiki', v)} />
            <ToggleRow label="Projects" value={draft.hasProjects} onChange={(v) => set('hasProjects', v)} />
            <ToggleRow label="Template" hint="Others can start new repos from this one." value={draft.isTemplate} onChange={(v) => set('isTemplate', v)} />
          </View>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Button label="Save changes" icon="check" busy={saving} disabled={!dirty || !!badName || badTopics.length > 0} onPress={askSave} />
            </View>
            {dirty ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Undo changes" onPress={() => setDraft(draftOf(repo))} style={s.square}>
                <Icon name="undo" color={colors.textDim} />
              </Pressable>
            ) : null}
          </View>
        </Section>
      )}

      <Section title={branches ? `Branches · ${branches.length}` : 'Branches'}>
        {branchError ? (
          <View style={{ gap: space.sm }}>
            <Text style={[text.small, { color: colors.danger }]} selectable>
              {branchError}
            </Text>
            <Button label="Try again" icon="refresh" kind="secondary" onPress={loadBranches} />
          </View>
        ) : !branches ? (
          <Text style={text.small}>Loading branches…</Text>
        ) : !branches.length ? (
          <Text style={text.small}>No branches yet. The repo is empty.</Text>
        ) : (
          <View>
            {branches.map((b) => (
              <View key={b.name} style={s.row}>
                <Icon name="call-split" size={18} color={colors.textDim} />
                <View style={{ flex: 1 }}>
                  <Text style={type.rowTitle} numberOfLines={1} selectable>
                    {b.name}
                  </Text>
                  <Text style={type.meta}>{b.name === repo.defaultBranch ? 'Default' : b.protected ? 'Protected' : 'Branch'}</Text>
                </View>
                {deletable(b) && !repo.archived ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`Delete branch ${b.name}`} hitSlop={6} onPress={() => askBranchDelete(b)} style={s.square}>
                    <Icon name="delete-outline" color={colors.danger} />
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </Section>

      {branches && !repo.archived ? <GitTools token={token} repo={repo} branches={branches} onChanged={loadBranches} /> : null}

      <Section title="Danger zone">
        {!repo.archived ? <Button label="Archive" icon="inventory-2" kind="secondary" busy={archiving} onPress={() => setArchived(true)} /> : null}
        <Labeled label="Transfer to" note="A GitHub user or an org you can create repos in.">
          <Field value={newOwner} onChangeText={setNewOwner} placeholder="new-owner" icon="person-outline" />
        </Labeled>
        <Button label="Transfer" icon="swap-horiz" kind="danger" busy={transferring} disabled={!newOwner.trim() || newOwner.trim() === repo.owner} onPress={() => setAsking(true)} />
        <Button label="Delete repo" icon="delete-forever" kind="danger" onPress={goDelete} />
      </Section>

      <ConfirmSheet
        visible={asking}
        icon="swap-horiz"
        title={`Transfer ${repo.name}?`}
        points={[
          { icon: 'person-outline', text: `${newOwner.trim()} becomes the owner. You lose admin rights unless they add you back.` },
          { icon: 'link', text: 'GitHub redirects the old URL to the new owner.' },
          { icon: 'mark-email-unread', text: 'A user has to accept the transfer by email before it moves.' },
        ]}
        confirmLabel="Transfer"
        onCancel={() => setAsking(false)}
        onConfirm={transfer}
      />
    </>
  );
}

function Others({ token, repo, source }: { token: string; repo: Repo; source: string }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const inList = (getState().lists[source as 'starred' | 'watching'] ?? []).some((r) => r.id === repo.id);

  async function fork() {
    setBusy(true);
    setNote(null);
    try {
      const f = await forkRepo(token, repo.fullName);
      addRepo('owned', f);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setNote({ tone: 'success', title: `Forked to ${f.fullName}`, body: 'GitHub may take a minute to copy big repos.' });
    } catch (e) {
      setNote({ tone: 'error', title: 'Couldn’t fork', body: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  }

  const go = (action: 'unstar' | 'unwatch') => {
    setState({ selected: new Set([repo.id]) });
    router.push({ pathname: '/review', params: { action } });
  };

  return (
    <Section title="Actions">
      {note ? (
        <StatusPanel tone={note.tone} title={note.title}>
          {note.body ? <Text style={text.body}>{note.body}</Text> : null}
        </StatusPanel>
      ) : null}
      <Button label="Fork to my account" icon="call-split" busy={busy} onPress={fork} />
      {inList && source === 'starred' ? <Button label="Unstar" icon="star-outline" kind="secondary" onPress={() => go('unstar')} /> : null}
      {inList && source === 'watching' ? <Button label="Unwatch" icon="notifications-off" kind="secondary" onPress={() => go('unwatch')} /> : null}
      <Text style={text.small}>You don’t own this repo. You can fork it, open it, or take it off your stars and watch list.</Text>
    </Section>
  );
}

const s = StyleSheet.create({
  stats: { flexDirection: 'row', gap: space.lg, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  square: { width: 54, minHeight: 54, borderRadius: 2, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
});
