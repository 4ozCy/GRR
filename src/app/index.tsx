import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Chip, Field, Message, StatusPanel, panel, text } from '../components/ui.tsx';
import { Record, Reveal } from '../components/vfx.tsx';
import { getUser, GitHubError, TOKEN_URL } from '../github/api.ts';
import { enterUp } from '../motion.ts';
import { loadToken, saveToken, setState } from '../session.ts';
import { colors, fonts, radius, space } from '../theme.ts';

export default function SignIn() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const turn = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    turn.set(e.contentOffset.y * 0.7);
  });

  async function enter(t: string, save: boolean) {
    const { user, scopes } = await getUser(t);
    // Web has no secure store: the session still works, it just isn't remembered.
    if (save) await saveToken(t).catch(() => {});
    setState({ token: t, user, scopes, source: 'owned', lists: {}, selected: new Set(), job: null });
    router.replace('/repos');
  }

  // A saved token signs straight in. If GitHub rejects it, show the form; a network error keeps it for next time.
  useEffect(() => {
    loadToken()
      .then((t) => (t ? enter(t, false) : undefined))
      .catch((e) => setError(e instanceof GitHubError && e.status !== 401 ? e.message : null))
      .finally(() => setChecking(false));
  }, []);

  async function submit() {
    const t = token.trim();
    if (!t) return setError('Paste a token first.');
    setError(null);
    setBusy(true);
    try {
      await enter(t, true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  const disc = Math.min(340, width * 0.82);

  return (
    <Animated.ScrollView
      onScroll={onScroll}
      scrollEventThrottle={16}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingTop: insets.top + space.lg, paddingBottom: insets.bottom + space.xl * 2 }}
    >
      <View style={{ height: disc * 0.92, paddingHorizontal: space.lg }}>
        <View style={{ position: 'absolute', right: -disc * 0.38, top: -disc * 0.06 }}>
          <Record size={disc} seed="delete" spinning={checking || busy} turn={turn} />
        </View>
        <Text style={[text.label, { color: colors.text }]}>GHRMT · GitHub repo multi-tool</Text>
        <View style={{ marginTop: space.lg, maxWidth: width * 0.62 }}>
          <Reveal style={s.hero}>Your repos, in bulk.</Reveal>
        </View>
        <Animated.View entering={enterUp(500)} style={{ flexDirection: 'row', gap: space.sm, marginTop: space.lg, flexWrap: 'wrap', maxWidth: width * 0.6 }}>
          <Chip label="Free" />
          <Chip label="Archive" />
          <Chip label="Delete" />
          <Chip label="Unstar" />
          <Chip label="No ads" />
        </Animated.View>
      </View>

      <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
        {checking ? (
          <Message loading title="Signing in" />
        ) : (
          <>
            {error ? (
              <StatusPanel tone="error" title="Couldn’t sign in">
                <Text style={text.body} selectable>
                  {error}
                </Text>
              </StatusPanel>
            ) : null}
            <Animated.View entering={enterUp(250)} style={[s.card, { gap: space.lg }]}>
              <Step n={1} title="Make a token">
                <Text style={text.small}>GitHub opens with the repo, delete_repo, workflow and notifications scopes ticked. Pick an expiry, tap Generate token, then copy it.</Text>
                <Button label="Open GitHub" icon="open-in-new" kind="secondary" onPress={() => Linking.openURL(TOKEN_URL)} />
              </Step>
              <Step n={2} title="Paste it here">
                <Field value={token} onChangeText={setToken} placeholder="ghp_… or github_pat_…" icon="key" secure />
                <Button label="Sign in" icon="login" onPress={submit} busy={busy} disabled={!token.trim()} />
              </Step>
            </Animated.View>
            <Text style={[text.small, { textAlign: 'center' }]}>
              The token stays on this phone in encrypted storage and only goes to api.github.com. Revoke it on GitHub when you’re done.
            </Text>
          </>
        )}
      </View>
    </Animated.ScrollView>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <View style={s.num}>
          <Text style={s.numText}>{n}</Text>
        </View>
        <Text style={text.h2}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  hero: { color: colors.text, fontFamily: fonts.display, fontSize: 64, lineHeight: 62, textTransform: 'uppercase' },
  card: { ...panel, borderRadius: radius.md, padding: space.lg },
  num: { width: 26, height: 26, borderRadius: 2, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  numText: { color: colors.text, fontFamily: fonts.displayBold, fontSize: 16 },
});
