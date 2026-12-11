// New repo: name, description, visibility, and the starter files GitHub can add (README, .gitignore, license).
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Labeled, Pick, Section, ToggleRow } from '../components/form.tsx';
import { Button, Field, StatusPanel, text } from '../components/ui.tsx';
import { nameProblem } from '../core/edit.ts';
import { createRepo, gitignoreTemplates, licenses } from '../github/api.ts';
import { addRepo, useSession } from '../session.ts';
import { space } from '../theme.ts';

export default function Create() {
  const insets = useSafeAreaInsets();
  const token = useSession((s) => s.token);
  const user = useSession((s) => s.user);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [homepage, setHomepage] = useState('');
  const [isPrivate, setPrivate] = useState(true);
  const [readme, setReadme] = useState(true);
  const [ignores, setIgnores] = useState<string[] | null>(null);
  const [ignore, setIgnore] = useState<string | null>(null);
  const [ignoreQuery, setIgnoreQuery] = useState('');
  const [lics, setLics] = useState<{ key: string; name: string }[] | null>(null);
  const [license, setLicense] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The template lists are optional extras: if GitHub doesn't answer, the form works without them.
  useEffect(() => {
    if (!token) return;
    gitignoreTemplates(token).then(setIgnores).catch(() => setIgnores([]));
    licenses(token).then(setLics).catch(() => setLics([]));
  }, [token]);

  const shownIgnores = useMemo(() => {
    const q = ignoreQuery.trim().toLowerCase();
    return (ignores ?? []).filter((t) => !q || t.toLowerCase().includes(q)).slice(0, 12);
  }, [ignores, ignoreQuery]);
  const problem = name ? nameProblem(name) : null;

  async function create() {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const repo = await createRepo(token, {
        name: name.trim(),
        description: description.trim() || undefined,
        homepage: homepage.trim() || undefined,
        private: isPrivate,
        auto_init: readme,
        gitignore_template: ignore ?? undefined,
        license_template: license ?? undefined,
      });
      addRepo('owned', repo);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace(`/repo/${repo.id}`);
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(e instanceof Error ? e.message : 'GitHub didn’t create the repo.');
      setBusy(false);
    }
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.lg, paddingTop: insets.top + 56, paddingBottom: insets.bottom + space.xl * 2, gap: space.xl }}>
      {error ? (
        <StatusPanel tone="error" title="Couldn’t create it">
          <Text style={text.body} selectable>
            {error}
          </Text>
        </StatusPanel>
      ) : null}
      <Section title="Basics">
        <Labeled label="Name" warn={problem} note={!problem && name ? `github.com/${user?.login ?? 'you'}/${name.trim()}` : undefined}>
          <Field value={name} onChangeText={setName} placeholder="my-new-repo" icon="drive-file-rename-outline" />
        </Labeled>
        <Labeled label="Description">
          <Field value={description} onChangeText={setDescription} placeholder="What it does (optional)" icon="notes" />
        </Labeled>
        <Labeled label="Website">
          <Field value={homepage} onChangeText={setHomepage} placeholder="https://… (optional)" icon="link" />
        </Labeled>
        <View>
          <ToggleRow label="Private" hint="Only you and people you add can see it." value={isPrivate} onChange={setPrivate} />
          <ToggleRow label="Add a README" hint="Starts the repo with a first commit, so you can clone it right away." value={readme} onChange={setReadme} />
        </View>
      </Section>

      {ignores?.length ? (
        <Section title=".gitignore">
          <Field value={ignoreQuery} onChangeText={setIgnoreQuery} placeholder="Search templates: Node, Python…" icon="search" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Pick label="None" on={!ignore} onPress={() => setIgnore(null)} />
            {ignore && !shownIgnores.includes(ignore) ? <Pick label={ignore} on onPress={() => setIgnore(null)} /> : null}
            {shownIgnores.map((t) => (
              <Pick key={t} label={t} on={ignore === t} onPress={() => setIgnore(ignore === t ? null : t)} />
            ))}
          </View>
        </Section>
      ) : null}

      {lics?.length ? (
        <Section title="License">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Pick label="None" on={!license} onPress={() => setLicense(null)} />
            {lics.map((l) => (
              <Pick key={l.key} label={l.name} on={license === l.key} onPress={() => setLicense(license === l.key ? null : l.key)} />
            ))}
          </View>
        </Section>
      ) : null}

      <Button label="Create repo" icon="add" busy={busy} disabled={!name.trim() || !!problem} onPress={create} />
    </ScrollView>
  );
}
