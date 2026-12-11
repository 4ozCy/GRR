// Bottom sheet listing the bulk actions for the current list. Topic actions ask for the topic in place.
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { actionsFor, cleanTopic, type Action, type Source } from '../core/actions.ts';
import { plural } from '../core/repos.ts';
import { enterUp } from '../motion.ts';
import { colors, radius, space, type } from '../theme.ts';
import { Button, Field, Icon, text } from './ui.tsx';

type Props = { visible: boolean; source: Source; count: number; onPick: (a: Action, topic: string) => void; onClose: () => void };

export function ActionSheet({ visible, source, count, onPick, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const [asking, setAsking] = useState<Action | null>(null);
  const [topic, setTopic] = useState('');
  const clean = cleanTopic(topic);

  const close = () => {
    setAsking(null);
    setTopic('');
    onClose();
  };
  const pick = (a: Action) => {
    Haptics.selectionAsync();
    if (a.needsTopic) return setAsking(a);
    close();
    onPick(a, '');
  };

  return (
    <Modal transparent visible={visible} animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]} />
        <Animated.View entering={enterUp(0)} accessibilityViewIsModal style={[s.sheet, { paddingBottom: space.lg + insets.bottom }]}>
          <View style={s.grip} />
          <Text style={[type.title, { paddingHorizontal: space.lg }]} accessibilityRole="header">
            {asking ? asking.label : `${plural(count, 'repo')} selected`}
          </Text>
          {asking ? (
            <View style={{ gap: space.md, paddingHorizontal: space.lg }}>
              <Text style={text.small}>Topics use lowercase letters, numbers and hyphens, up to 50 characters.</Text>
              <Field value={topic} onChangeText={setTopic} placeholder="old-projects" icon="sell" />
              {topic && !clean ? <Text style={[text.small, { color: colors.warn }]}>That isn’t a valid topic yet.</Text> : null}
              <Button
                label="Continue"
                icon="arrow-forward"
                disabled={!clean}
                onPress={() => {
                  const a = asking;
                  close();
                  onPick(a, clean!);
                }}
              />
              <Button label="Back" kind="secondary" onPress={() => setAsking(null)} />
            </View>
          ) : (
            <ScrollView style={{ maxHeight: 460 }}>
              {actionsFor(source).map((a, i) => (
                <Animated.View key={a.id} entering={enterUp(40 + i * 25)}>
                  <Pressable accessibilityRole="button" accessibilityLabel={a.label} accessibilityHint={a.hint} onPress={() => pick(a)}>
                    {({ pressed }) => (
                      <View style={[s.row, pressed && { backgroundColor: colors.surfaceStrong }]}>
                        <Icon name={a.icon} size={22} color={a.danger ? colors.danger : colors.text} />
                        <View style={{ flex: 1, gap: 2 }}>
                          <Text style={[type.rowTitle, a.danger && { color: colors.danger }]}>{a.label}</Text>
                          <Text style={type.meta}>{a.hint}</Text>
                        </View>
                        <Icon name="chevron-right" size={20} color={colors.textFaint} />
                      </View>
                    )}
                  </Pressable>
                </Animated.View>
              ))}
            </ScrollView>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  sheet: { backgroundColor: colors.bgRaised, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingTop: space.md, gap: space.md, boxShadow: '0 -12px 40px rgba(0,0,0,0.5)' },
  grip: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.surfaceStrong },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 64, paddingHorizontal: space.lg, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
