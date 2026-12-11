import { useFonts } from 'expo-font';
import { Stack, useGlobalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import { Screen } from '../components/vfx.tsx';
import { actionById } from '../core/actions.ts';
import { useSession } from '../session.ts';
import { colors, fonts } from '../theme.ts';

export default function RootLayout() {
  const reducedMotion = useReducedMotion();
  const [fontsLoaded, fontError] = useFonts({
    [fonts.display]: require('../../assets/fonts/BigShouldersDisplay-Black.ttf'),
    [fonts.displayBold]: require('../../assets/fonts/BigShouldersDisplay-Bold.ttf'),
  });

  // Fonts are local assets, so this is a frame or two. If loading fails, the system face takes over.
  if (!fontsLoaded && !fontError) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style="light" />
      <Stack
        screenLayout={({ children, route }) => <Page route={route.name}>{children}</Page>}
        screenOptions={{
          headerTransparent: true,
          headerStyle: { backgroundColor: 'transparent' },
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: fonts.displayBold, fontSize: 22 },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: reducedMotion ? 'fade' : 'ios_from_right',
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="repos" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="review" options={{ title: 'REVIEW' }} />
        <Stack.Screen name="insights" options={{ title: 'INSIGHTS' }} />
        <Stack.Screen name="repo/[id]" options={{ title: 'REPO' }} />
        <Stack.Screen name="create" options={{ title: 'NEW REPO' }} />
      </Stack>
    </GestureHandlerRootView>
  );
}

/** Screens glow in the account's colour; the review screen turns red for actions you can't undo. */
function Page({ route, children }: { route: string; children: ReactNode }) {
  const login = useSession((s) => s.user?.login ?? null);
  const jobAction = useSession((s) => s.job?.action);
  const { action } = useGlobalSearchParams<{ action?: string }>();
  const danger = actionById(jobAction ?? action)?.danger;
  return <Screen glow={route === 'index' ? null : route === 'review' && danger ? 'delete' : login}>{children}</Screen>;
}
