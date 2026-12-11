// Small form pieces shared by the repo and create screens.
import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { colors, fonts, space, type } from '../theme.ts';
import { text } from './ui.tsx';

/** A label over a field, with an optional hint or warning under it. */
export function Labeled({ label, note, warn, children }: { label: string; note?: string; warn?: string | null; children: ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={text.label}>{label}</Text>
      {children}
      {warn ? <Text style={[text.small, { color: colors.warn }]}>{warn}</Text> : note ? <Text style={text.small}>{note}</Text> : null}
    </View>
  );
}

export function ToggleRow({ label, hint, value, onChange, disabled }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={s.toggleRow}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={type.rowTitle}>{label}</Text>
        {hint ? <Text style={type.meta}>{hint}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={value}
        disabled={disabled}
        onValueChange={(v) => {
          Haptics.selectionAsync();
          onChange(v);
        }}
        trackColor={{ false: colors.surfaceStrong, true: colors.text }}
        thumbColor={value ? colors.bg : colors.textDim}
      />
    </View>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <Text style={text.h2} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** A choice chip: filled when picked. */
export function Pick({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      onPress={() => (Haptics.selectionAsync(), onPress())}
      style={({ pressed }) => [s.pick, on && { backgroundColor: colors.text, borderColor: colors.text }, pressed && { opacity: 0.7 }]}
    >
      <Text style={[s.pickText, { color: on ? colors.bg : colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pick: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.md, borderRadius: 2, borderWidth: 1.5, borderColor: colors.borderStrong, maxWidth: 260 },
  pickText: { fontFamily: fonts.displayBold, fontSize: 16, letterSpacing: 0.5 },
});
