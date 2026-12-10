import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import { Screen } from '../components/vfx.tsx';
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
      </Stack>
    </GestureHandlerRootView>
  );
}

/** The repo list glows in the account's colour; the review screen in a warning red. */
function Page({ route, children }: { route: string; children: ReactNode }) {
  const login = useSession((s) => s.user?.login ?? null);
  return <Screen glow={route === 'repos' ? login : route === 'review' ? 'delete' : null}>{children}</Screen>;
}
