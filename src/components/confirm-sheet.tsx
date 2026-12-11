// Bottom-sheet confirmation for bulk actions (red when `danger`). Same contract as Alert.alert's Cancel / Confirm pair:
// exactly one of onCancel / onConfirm fires per opening. Android back and a downward drag both cancel.
import { useEffect, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { DUR, EASE_IN, EASE_OUT, enterUp, SPRING } from '../motion.ts';
import { colors, radius, space, type } from '../theme.ts';
import { Button, Icon, type IconName } from './ui.tsx';

type Props = {
  visible: boolean;
  icon: IconName;
  title: string;
  points: { icon: IconName; text: string }[];
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** Red accents and a destructive button. Off for actions you can undo. */
  danger?: boolean;
};

export function ConfirmSheet({ visible, icon, title, points, confirmLabel, onConfirm, onCancel, danger = true }: Props) {
  const tint = danger ? colors.danger : colors.text;
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Stays mounted through the exit animation after `visible` turns false.
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);

  const y = useSharedValue(height);
  const fade = useSharedValue(0);
  const start = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      // Opacity carries the state change on its own, so reduced motion (spring skipped) still reads as "a sheet opened".
      fade.set(withTiming(1, { duration: DUR.state, easing: EASE_OUT }));
      y.set(withSpring(0, SPRING.sheet));
    } else {
      fade.set(withTiming(0, { duration: DUR.state, easing: EASE_IN }, (done) => done && scheduleOnRN(setMounted, false)));
      y.set(withTiming(height * 0.5, { duration: DUR.state, easing: EASE_IN }));
    }
  }, [visible, height, fade, y]);

  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    onActivate: () => {
      start.set(y.get());
    },
    onUpdate: (e) => {
      const next = start.get() + e.translationY;
      y.set(next < 0 ? next * 0.2 : next); // upward resists: the sheet is already fully open
    },
    onDeactivate: (e) => {
      const projected = y.get() + ((e.velocityY / 1000) * 0.998) / (1 - 0.998);
      if (projected > 160) scheduleOnRN(onCancel);
      else y.set(withSpring(0, { ...SPRING.snapBack, velocity: e.velocityY }));
    },
  });

  const scrimStyle = useAnimatedStyle(() => ({ opacity: fade.get() * interpolate(y.get(), [0, 400], [1, 0.3], Extrapolation.CLAMP) }));
  const sheetStyle = useAnimatedStyle(() => ({ opacity: fade.get(), transform: [{ translateY: Math.max(y.get(), -24) }] }));

  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onCancel}>
      <GestureHandlerRootView style={{ flex: 1, justifyContent: 'flex-end' }} pointerEvents={visible ? 'auto' : 'none'}>
        <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.scrim }, scrimStyle]}>
          {/* Tapping outside the sheet cancels, like a dialog. */}
          <Pressable accessibilityRole="button" accessibilityLabel="Cancel" onPress={onCancel} style={{ flex: 1 }} />
        </Animated.View>
        <GestureDetector gesture={pan}>
          <Animated.View
            accessibilityViewIsModal
            style={[
              {
                backgroundColor: colors.bgRaised,
                borderTopLeftRadius: radius.lg,
                borderTopRightRadius: radius.lg,
                borderTopWidth: 3,
                borderTopColor: tint,
                padding: space.xl,
                paddingTop: space.md,
                paddingBottom: space.xl + insets.bottom,
                gap: space.lg,
                boxShadow: '0 -12px 40px rgba(0,0,0,0.5)',
              },
              sheetStyle,
            ]}
          >
            <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.surfaceStrong }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
              <View style={{ width: 48, height: 48, borderRadius: 2, borderWidth: 1.5, borderColor: tint, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={icon} size={24} color={tint} />
              </View>
              <Text style={[type.title, { flex: 1 }]} accessibilityRole="header">
                {title}
              </Text>
            </View>
            <View>
              {points.map((p, i) => (
                <Animated.View
                  key={p.text}
                  entering={enterUp(120 + i * 70)}
                  style={{ flexDirection: 'row', gap: space.md, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}
                >
                  <Icon name={p.icon} size={18} color={tint} />
                  <Text style={[type.body, { flex: 1 }]}>{p.text}</Text>
                </Animated.View>
              ))}
            </View>
            <View style={{ gap: space.sm, marginTop: space.xs }}>
              <Button icon={icon} label={confirmLabel} kind={danger ? 'destructive' : 'primary'} onPress={onConfirm} disabled={!visible} />
              <Button label="Cancel" kind="secondary" onPress={onCancel} disabled={!visible} />
            </View>
          </Animated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
}
