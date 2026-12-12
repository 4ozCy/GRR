// Git work on one repo, all through GitHub's API: commit a file, push or delete tags, merge branches, run workflows.
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ago } from '../core/repos.ts';
import { firstLine, fromBase64, parseInputs, pathProblem, refProblem, toBase64 } from '../core/git.ts';
import {
  commitFile,
  createRelease,
  createTag,
  deleteTag,
  dispatchWorkflow,
  getFile,
  listCommits,
  listRuns,
  listTags,
  listWorkflows,
  mergeBranches,
  runAction,
  type Branch,
  type Commit,
  type Repo,
  type Run,
  type Tag,
  type Workflow,
} from '../github/api.ts';
import { colors, space, type } from '../theme.ts';
import { ConfirmSheet } from './confirm-sheet.tsx';
import { Labeled, Pick, Section, ToggleRow } from './form.tsx';
import { Button, Field, Icon, Segmented, StatusPanel, text, type IconName } from './ui.tsx';

type Tab = 'commit' | 'tags' | 'merge' | 'actions';
type Note = { tone: 'success' | 'error'; title: string; body?: string } | null;
type Props = { token: string; repo: Repo; branches: Branch[]; onChanged: () => void };

const errText = (e: unknown) => (e instanceof Error ? e.message : undefined);
const short = (sha: string) => sha.slice(0, 7);

export function GitTools(props: Props) {
  const [tab, setTab] = useState<Tab>('commit');
  return (
    <Section title="Git">
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'commit', label: 'Commit' },
          { value: 'tags', label: 'Tags' },
          { value: 'merge', label: 'Merge' },
          { value: 'actions', label: 'Actions' },
        ]}
      />
      {/* Keyed by repo name so a rename reloads everything under the new path. */}
      {tab === 'commit' ? <CommitTab key={props.repo.fullName} {...props} /> : null}
      {tab === 'tags' ? <TagsTab key={props.repo.fullName} {...props} /> : null}
      {tab === 'merge' ? <MergeTab key={props.repo.fullName} {...props} /> : null}
      {tab === 'actions' ? <ActionsTab key={props.repo.fullName} {...props} /> : null}
    </Section>
  );
}

function NoteView({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <StatusPanel tone={note.tone} title={note.title}>
      {note.body ? (
        <Text style={text.body} selectable>
          {note.body}
        </Text>
      ) : null}
    </StatusPanel>
  );
}

function BranchPicks({ label, branches, value, onChange }: { label: string; branches: Branch[]; value: string; onChange: (b: string) => void }) {
  return (
    <Labeled label={label}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: space.xs }}>
        {branches.map((b) => (
          <Pick key={b.name} label={b.name} on={value === b.name} onPress={() => onChange(b.name)} />
        ))}
      </ScrollView>
    </Labeled>
  );
}

function Row({ icon, iconColor = colors.textDim, title, meta, onPress, children }: { icon: IconName; iconColor?: string; title: string; meta: string; onPress?: () => void; children?: React.ReactNode }) {
  return (
    <View style={s.row}>
      <Pressable accessibilityRole={onPress ? 'link' : undefined} onPress={onPress} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Icon name={icon} size={18} color={iconColor} />
        <View style={{ flex: 1 }}>
          <Text style={type.rowTitle} numberOfLines={1} selectable>
            {title}
          </Text>
          <Text style={type.meta} numberOfLines={1}>
            {meta}
          </Text>
        </View>
      </Pressable>
      {children}
    </View>
  );
}

function SmallButton({ icon, label, color = colors.text, onPress }: { icon: IconName; label: string; color?: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress} style={s.square}>
      <Icon name={icon} color={color} />
    </Pressable>
  );
}

function Empty() {
  return <Text style={text.small}>The repo has no commits yet. Make the first one on the Commit tab.</Text>;
}

/* ---------- Commit ---------- */

function CommitTab({ token, repo, branches, onChanged }: Props) {
  const empty = !branches.length;
  const [branch, setBranch] = useState(repo.defaultBranch);
  const [commits, setCommits] = useState<Commit[] | null>(null);
  const [path, setPath] = useState('');
  const [content, setContent] = useState('');
  const [message, setMessage] = useState('');
  // undefined: not looked up yet. null: new file. string: blob sha of the file being edited.
  const [fileSha, setFileSha] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState<'load' | 'commit' | null>(null);
  const [note, setNote] = useState<Note>(null);

  const loadCommits = useCallback(() => {
    if (empty) return;
    listCommits(token, repo.fullName, branch)
      .then(setCommits)
      .catch(() => setCommits([]));
  }, [token, repo.fullName, branch, empty]);
  useEffect(loadCommits, [loadCommits]);

  const badPath = path ? pathProblem(path) : null;

  async function load() {
    setBusy('load');
    setNote(null);
    try {
      const f = await getFile(token, repo.fullName, path.trim(), branch);
      if (!f) {
        setFileSha(null);
        setNote({ tone: 'success', title: 'New file', body: `${path.trim()} doesn’t exist on ${branch} yet. Committing creates it.` });
        return;
      }
      // shortcut: the contents API leaves content empty for files over 1 MB, so those read as blank; use the blobs API if that matters.
      const decoded = fromBase64(f.content);
      if (decoded === null) {
        setNote({ tone: 'error', title: 'Binary file', body: 'GHRMT only edits text files.' });
        return;
      }
      setContent(decoded);
      setFileSha(f.sha);
      if (!message) setMessage(`Update ${path.trim().split('/').pop()}`);
    } catch (e) {
      setNote({ tone: 'error', title: 'Couldn’t load the file', body: errText(e) });
    } finally {
      setBusy(null);
    }
  }

  async function commit() {
    setBusy('commit');
    setNote(null);
    const p = path.trim();
    try {
      let sha = fileSha;
      // Never overwrite a file the user hasn't opened: check first.
      if (sha === undefined && !empty) {
        const f = await getFile(token, repo.fullName, p, branch);
        if (f) {
          setNote({ tone: 'error', title: 'That file already exists', body: 'Tap Load to open it, edit it, then commit.' });
          return;
        }
        sha = null;
      }
      const c = await commitFile(token, repo.fullName, { path: p, message: message.trim(), base64: toBase64(content), branch: empty ? undefined : branch, sha: sha ?? undefined });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setNote({ tone: 'success', title: `Committed ${short(c.sha)}`, body: `${firstLine(c.message)} → ${empty ? repo.defaultBranch : branch}` });
      setPath('');
      setContent('');
      setMessage('');
      setFileSha(undefined);
      onChanged();
      loadCommits();
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setNote({ tone: 'error', title: 'Couldn’t commit', body: errText(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={{ gap: space.md }}>
      {branches.length > 1 ? <BranchPicks label="Branch" branches={branches} value={branch} onChange={(b) => (setBranch(b), setFileSha(undefined))} /> : null}
      <Labeled label="File" warn={badPath} note={fileSha ? `Editing the version on ${branch}.` : 'A path in the repo, like README.md or src/app.ts.'}>
        <Field value={path} onChangeText={(v) => (setPath(v), setFileSha(undefined))} placeholder="path/to/file.txt" icon="description" />
      </Labeled>
      {!empty ? <Button label="Load file" icon="download" kind="secondary" busy={busy === 'load'} disabled={!path.trim() || !!badPath || !!busy} onPress={load} /> : null}
      <Labeled label="Content">
        <TextInput
          value={content}
          onChangeText={setContent}
          multiline
          placeholder="File contents"
          placeholderTextColor={colors.textFaint}
          selectionColor={colors.text}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          textAlignVertical="top"
          accessibilityLabel="File content"
          style={s.editor}
        />
      </Labeled>
      <Labeled label="Commit message">
        <Field value={message} onChangeText={setMessage} placeholder="What changed" icon="edit-note" />
      </Labeled>
      {/* Next to the button, so the result shows where the user tapped. */}
      <NoteView note={note} />
      <Button label="Commit" icon="check" busy={busy === 'commit'} disabled={!path.trim() || !!badPath || !message.trim() || !!busy} onPress={commit} />

      {!empty ? (
        <View>
          <Text style={[text.label, { marginTop: space.md, marginBottom: space.xs }]}>Recent commits on {branch}</Text>
          {!commits ? (
            <Text style={text.small}>Loading commits…</Text>
          ) : (
            commits.map((c) => <Row key={c.sha} icon="commit" title={firstLine(c.message)} meta={`${short(c.sha)} · ${c.author} · ${ago(c.date)}`} onPress={() => Linking.openURL(c.url)} />)
          )}
        </View>
      ) : null}
    </View>
  );
}

/* ---------- Tags ---------- */

function TagsTab({ token, repo, branches }: Props) {
  const [tags, setTags] = useState<Tag[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [branch, setBranch] = useState(repo.defaultBranch);
  const [release, setRelease] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);

  const load = useCallback(() => {
    listTags(token, repo.fullName)
      .then((t) => (setLoadError(null), setTags(t)))
      .catch((e) => setLoadError(errText(e) ?? 'Couldn’t load tags.'));
  }, [token, repo.fullName]);
  useEffect(load, [load]);

  if (!branches.length) return <Empty />;
  const bad = name ? refProblem(name) : null;
  const taken = !!tags?.some((t) => t.name === name.trim());

  async function push() {
    setBusy(true);
    setNote(null);
    const tag = name.trim();
    try {
      // Read the branch head now: the list on screen may be older than the last push.
      const [head] = await listCommits(token, repo.fullName, branch, 1);
      await createTag(token, repo.fullName, tag, head.sha);
      let body = `Points at ${short(head.sha)} on ${branch}.`;
      if (release) body += `\nRelease: ${await createRelease(token, repo.fullName, tag)}`;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setNote({ tone: 'success', title: `Pushed ${tag}`, body });
      setName('');
      load();
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setNote({ tone: 'error', title: 'Couldn’t push the tag', body: errText(e) });
      load();
    } finally {
      setBusy(false);
    }
  }

  function askDelete(t: Tag) {
    Alert.alert(`Delete tag ${t.name}?`, 'Releases built on it stay but lose their tag. The commits stay.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          deleteTag(token, repo.fullName, t.name)
            .then(() => setTags((list) => list?.filter((x) => x.name !== t.name) ?? null))
            .catch((e) => setNote({ tone: 'error', title: 'Couldn’t delete the tag', body: errText(e) })),
      },
    ]);
  }

  return (
    <View style={{ gap: space.md }}>
      <NoteView note={note} />
      <Labeled label="New tag" warn={bad ?? (taken ? 'That tag already exists.' : null)}>
        <Field value={name} onChangeText={setName} placeholder="v1.0.0" icon="sell" />
      </Labeled>
      {branches.length > 1 ? <BranchPicks label="At the latest commit on" branches={branches} value={branch} onChange={setBranch} /> : null}
      <ToggleRow label="Publish a release" hint="Creates a GitHub release for the tag with notes from the commits." value={release} onChange={setRelease} />
      <Button label="Push tag" icon="sell" busy={busy} disabled={!name.trim() || !!bad || taken} onPress={push} />

      <View>
        <Text style={[text.label, { marginTop: space.md, marginBottom: space.xs }]}>{tags ? `Tags · ${tags.length}` : 'Tags'}</Text>
        {loadError ? (
          <Text style={[text.small, { color: colors.danger }]} selectable>
            {loadError}
          </Text>
        ) : !tags ? (
          <Text style={text.small}>Loading tags…</Text>
        ) : !tags.length ? (
          <Text style={text.small}>No tags yet.</Text>
        ) : (
          tags.map((t) => (
            <Row key={t.name} icon="sell" title={t.name} meta={short(t.sha)}>
              {!repo.archived ? <SmallButton icon="delete-outline" label={`Delete tag ${t.name}`} color={colors.danger} onPress={() => askDelete(t)} /> : null}
            </Row>
          ))
        )}
      </View>
    </View>
  );
}

/* ---------- Merge ---------- */

function MergeTab({ token, repo, branches, onChanged }: Props) {
  const [base, setBase] = useState(repo.defaultBranch);
  const [head, setHead] = useState(() => branches.find((b) => b.name !== repo.defaultBranch)?.name ?? '');
  const [message, setMessage] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);

  if (branches.length < 2) return <Text style={text.small}>{branches.length ? 'Merging needs two branches. This repo has one.' : 'The repo has no commits yet.'}</Text>;
  const baseProtected = branches.find((b) => b.name === base)?.protected;

  async function merge() {
    setAsking(false);
    setBusy(true);
    setNote(null);
    try {
      const r = await mergeBranches(token, repo.fullName, base, head, message.trim() || undefined);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setNote(r.kind === 'nothing' ? { tone: 'success', title: 'Nothing to merge', body: `${base} already has everything in ${head}.` } : { tone: 'success', title: `Merged ${head} into ${base}`, body: `New commit ${short(r.sha)}.` });
      setMessage('');
      onChanged();
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setNote({ tone: 'error', title: 'Couldn’t merge', body: errText(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: space.md }}>
      <NoteView note={note} />
      <BranchPicks label="Merge from" branches={branches} value={head} onChange={setHead} />
      <BranchPicks label="Into" branches={branches} value={base} onChange={setBase} />
      <Labeled label="Commit message" note={`Leave empty for “Merge ${head || 'branch'} into ${base}”.`}>
        <Field value={message} onChangeText={setMessage} placeholder="Optional" icon="edit-note" />
      </Labeled>
      {baseProtected ? <Text style={[text.small, { color: colors.warn }]}>{base} is protected. GitHub may refuse a direct merge.</Text> : null}
      <Button label="Merge" icon="merge" busy={busy} disabled={!head || head === base} onPress={() => setAsking(true)} />
      <ConfirmSheet
        visible={asking}
        danger={false}
        icon="merge"
        title={`Merge ${head} into ${base}?`}
        points={[
          { icon: 'commit', text: `GitHub adds a merge commit on ${base}. Nothing changes on ${head}.` },
          { icon: 'warning-amber', text: 'If the branches conflict, GitHub stops and changes nothing.' },
          { icon: 'undo', text: 'To undo, revert the merge commit.' },
        ]}
        confirmLabel="Merge"
        onCancel={() => setAsking(false)}
        onConfirm={merge}
      />
    </View>
  );
}

/* ---------- Actions ---------- */

function runLook(r: Run): { icon: IconName; color: string; label: string } {
  if (r.status !== 'completed') return { icon: 'schedule', color: colors.warn, label: r.status.replace('_', ' ') };
  if (r.conclusion === 'success') return { icon: 'check-circle', color: colors.success, label: 'success' };
  if (r.conclusion === 'cancelled' || r.conclusion === 'skipped') return { icon: 'block', color: colors.textDim, label: r.conclusion };
  return { icon: 'error-outline', color: colors.danger, label: r.conclusion ?? 'failed' };
}

function ActionsTab({ token, repo, branches }: Props) {
  const [workflows, setWorkflows] = useState<Workflow[] | null>(null);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [branch, setBranch] = useState(repo.defaultBranch);
  const [rawInputs, setRawInputs] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);

  const loadRuns = useCallback(() => {
    listRuns(token, repo.fullName)
      .then(setRuns)
      .catch(() => setRuns([]));
  }, [token, repo.fullName]);
  useEffect(() => {
    listWorkflows(token, repo.fullName)
      .then((w) => {
        setLoadError(null);
        setWorkflows(w);
        setPicked((p) => p ?? w.find((x) => x.state === 'active')?.id ?? null);
      })
      .catch((e) => setLoadError(errText(e) ?? 'Couldn’t load workflows.'));
    loadRuns();
  }, [token, repo.fullName, loadRuns]);

  if (!branches.length) return <Empty />;
  const { inputs, bad } = parseInputs(rawInputs);
  const workflow = workflows?.find((w) => w.id === picked);

  async function run() {
    if (!workflow) return;
    setBusy(true);
    setNote(null);
    try {
      await dispatchWorkflow(token, repo.fullName, workflow.id, branch, inputs);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setNote({ tone: 'success', title: `Started ${workflow.name}`, body: `On ${branch}. The run shows up below in a few seconds.` });
      // GitHub creates the run a moment after it accepts the dispatch.
      setTimeout(loadRuns, 4000);
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setNote({ tone: 'error', title: 'Couldn’t start it', body: `${errText(e) ?? ''}\nThe workflow needs an “on: workflow_dispatch” trigger.`.trim() });
    } finally {
      setBusy(false);
    }
  }

  async function act(r: Run, what: 'rerun' | 'rerun-failed-jobs' | 'cancel') {
    setNote(null);
    try {
      await runAction(token, repo.fullName, r.id, what);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setNote({ tone: 'success', title: what === 'cancel' ? 'Cancelling the run' : 'Re-running', body: r.name });
      setTimeout(loadRuns, 3000);
    } catch (e) {
      setNote({ tone: 'error', title: 'GitHub refused', body: errText(e) });
    }
  }

  return (
    <View style={{ gap: space.md }}>
      <NoteView note={note} />
      {loadError ? (
        <Text style={[text.small, { color: colors.danger }]} selectable>
          {loadError}
        </Text>
      ) : !workflows ? (
        <Text style={text.small}>Loading workflows…</Text>
      ) : !workflows.length ? (
        <Text style={text.small}>No workflows in .github/workflows yet.</Text>
      ) : (
        <>
          <Labeled label="Workflow" note={workflow ? workflow.path : undefined}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingVertical: space.xs }}>
              {workflows.map((w) => (
                <Pick key={w.id} label={w.state === 'active' ? w.name : `${w.name} (off)`} on={picked === w.id} onPress={() => setPicked(w.id)} />
              ))}
            </View>
          </Labeled>
          {branches.length > 1 ? <BranchPicks label="Run on" branches={branches} value={branch} onChange={setBranch} /> : null}
          <Labeled label="Inputs" warn={bad.length ? `Use key=value: ${bad.join(', ')}` : null} note="Optional. One key=value per line.">
            <TextInput
              value={rawInputs}
              onChangeText={setRawInputs}
              multiline
              placeholder="environment=production"
              placeholderTextColor={colors.textFaint}
              selectionColor={colors.text}
              autoCapitalize="none"
              autoCorrect={false}
              textAlignVertical="top"
              accessibilityLabel="Workflow inputs"
              style={[s.editor, { minHeight: 72 }]}
            />
          </Labeled>
          <Button label="Run workflow" icon="play-arrow" busy={busy} disabled={!workflow || workflow.state !== 'active' || bad.length > 0} onPress={run} />
        </>
      )}

      <View>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.md, marginBottom: space.xs }}>
          <Text style={[text.label, { flex: 1 }]}>Recent runs</Text>
          <SmallButton icon="refresh" label="Refresh runs" onPress={loadRuns} />
        </View>
        {!runs ? (
          <Text style={text.small}>Loading runs…</Text>
        ) : !runs.length ? (
          <Text style={text.small}>No runs yet.</Text>
        ) : (
          runs.map((r) => {
            const look = runLook(r);
            return (
              <Row key={r.id} icon={look.icon} iconColor={look.color} title={r.name} meta={`${look.label} · ${r.branch} · ${r.event} · ${ago(r.createdAt)}`} onPress={() => Linking.openURL(r.url)}>
                {r.status !== 'completed' ? (
                  <SmallButton icon="stop" label={`Cancel ${r.name}`} color={colors.danger} onPress={() => act(r, 'cancel')} />
                ) : r.conclusion === 'failure' ? (
                  <SmallButton icon="replay" label={`Re-run failed jobs of ${r.name}`} onPress={() => act(r, 'rerun-failed-jobs')} />
                ) : (
                  <SmallButton icon="replay" label={`Re-run ${r.name}`} onPress={() => act(r, 'rerun')} />
                )}
              </Row>
            );
          })
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  square: { width: 48, minHeight: 48, borderRadius: 2, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  editor: {
    minHeight: 160,
    maxHeight: 360,
    padding: space.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 2,
    color: colors.text,
    fontSize: 14,
    lineHeight: 20,
    fontFamily: process.env.EXPO_OS === 'ios' ? 'Menlo' : 'monospace',
  },
});
