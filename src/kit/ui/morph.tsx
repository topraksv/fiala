/**
 * A control that opens into the panel it leads to (`morph`): the panel grows out of the control's own corner and
 * goes back into it, so the eye keeps the one thing it was looking at. One scale for both axes and never a width or
 * a height, which would lay the panel out again on every frame. Imported by its own path, as `dialog.tsx` is.
 */

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, ScrollView, Text, useWindowDimensions, View, type ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import X from "lucide-react-native/icons/x";
import { tr } from "../../i18n/tr";
import { dialog, morph, radius, spacing, type, useTheme } from "../../ui/theme";
import { useModalAccessibility } from "./accessibility";
import { IconButton } from "./controls";
import { ControlModal, useAnswer } from "./dialog";
import { pane } from "./glass";
import { useReduceTransparency } from "./glass-state";
import { isReducedMotion, springTo, useSpringTo } from "./motion";

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const timed = (value: Animated.Value, toValue: number, duration: number, delay = 0) => Animated.timing(value, { toValue, duration, delay, useNativeDriver: Platform.OS !== "web" });

/**
 * `from` is the control itself, drawn here where it stands: it is measured as the panel opens, and gives way to it.
 * `title` heads the panel and names it to a screen reader, beside the button that closes it.
 */
export function Morph({ open, onClose, from, title, children }: { open: boolean; onClose: () => void; from: ReactNode; title: string; children: ReactNode }) {
  const source = useRef<ViewInstance>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [away] = useState(() => new Animated.Value(0));
  useSpringTo(away, open && box ? 1 : 0);
  useEffect(() => {
    if (open) source.current?.measureInWindow((x, y, width, height) => setBox({ x, y, width, height }));
  }, [open]);
  return (
    <View ref={source} collapsable={false}>
      <Animated.View
        style={{
          opacity: away.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          transform: [{ scale: away.interpolate({ inputRange: [0, 1], outputRange: [1, morph.sourceHide] }) }],
        }}
      >
        {from}
      </Animated.View>
      {box ? (
        <Panel box={box} open={open} title={title} onClose={onClose} onGone={() => setBox(null)}>
          {children}
        </Panel>
      ) : null}
    </View>
  );
}

function Panel({ box, open, title, onClose, onGone, children }: { box: Box; open: boolean; title: string; onClose: () => void; onGone: () => void; children: ReactNode }) {
  const { palette, scheme } = useTheme();
  const flat = useReduceTransparency();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const titleRef = useModalAccessibility(open);
  const { visible, answer, gone } = useAnswer((_closed: null) => onGone());
  // The scale the panel starts at, which its own size decides: unseen until that is known.
  const [least, setLeast] = useState<number | null>(null);
  const [grow] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(0));
  const [words] = useState(() => new Animated.Value(0));
  const measured = least != null;
  const closed = useEffectEvent(() => answer(null));
  useEffect(() => {
    if (!measured) return;
    if (isReducedMotion()) {
      for (const value of [grow, fade, words]) value.setValue(1);
      return open ? undefined : closed();
    }
    if (open) fade.setValue(morph.from);
    const moving = open
      ? Animated.parallel([springTo(grow, 1), springTo(fade, 1), timed(words, 1, morph.contentMs, morph.contentDelay)])
      : Animated.parallel([timed(grow, 0, morph.closeMs), timed(fade, 0, morph.closeMs), timed(words, 0, morph.contentMs)]);
    moving.start(({ finished }) => {
      if (finished && !open) closed();
    });
    return () => moving.stop();
  }, [open, measured, grow, fade, words]);

  // It opens toward the middle of the window, from the corner of the control that is nearer the window's own.
  const right = box.x + box.width / 2 > width / 2;
  const low = box.y + box.height / 2 > height / 2;
  const foot = box.y + box.height;
  const place = {
    ...(right ? { right: width - box.x - box.width } : { left: box.x }),
    ...(low ? { bottom: height - foot } : { top: box.y }),
    maxWidth: Math.min(dialog.maxWidth, (right ? box.x + box.width : width - box.x) - spacing.sm),
    maxHeight: (low ? foot - insets.top : height - insets.bottom - box.y) - spacing.sm,
    transformOrigin: `${right ? "right" : "left"} ${low ? "bottom" : "top"}`,
  };
  return (
    <ControlModal label={title} visible={visible} onClose={onClose} onGone={gone}>
      <Animated.View
        onLayout={({ nativeEvent: { layout } }) => {
          // The smaller of the two ratios, so it starts inside the control's box whatever the panel's shape.
          if (!measured) setLeast(Math.min(1, box.width / layout.width, box.height / layout.height));
        }}
        style={[
          pane(scheme, "thick", flat),
          {
            position: "absolute",
            borderRadius: radius.xl,
            borderCurve: "continuous",
            opacity: fade,
            transform: [{ scale: grow.interpolate({ inputRange: [0, 1], outputRange: [least ?? 1, 1] }) }],
          },
          place,
        ]}
      >
        <Animated.View style={{ opacity: words, flexShrink: 1, padding: spacing.lg }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm }}>
            <View ref={titleRef} accessible accessibilityRole="header" aria-level={2} tabIndex={-1} style={{ flexGrow: 1, flexShrink: 1 }}>
              <Text style={[type.heading, { color: palette.text }]}>{title}</Text>
            </View>
            <IconButton icon={X} label={tr.common.close} onPress={onClose} />
          </View>
          <ScrollView style={{ flexGrow: 0 }} showsVerticalScrollIndicator={false} bounces={false} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </ControlModal>
  );
}
