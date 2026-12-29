/**
 * A control that opens into the panel it leads to (`morph`): the panel grows out of the control's own corner and
 * goes back into it, so the eye keeps the one thing it was looking at. One scale for both axes and never a width or
 * a height, which would lay the panel out again on every frame. Imported by its own path, as `dialog.tsx` is.
 */

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, ScrollView, Text, View, type ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { LucideIcon } from "lucide-react-native";
import X from "lucide-react-native/icons/x";
import { tr } from "../../i18n/tr";
import { dialog, morph, radius, spacing, type, useTheme } from "../../ui/theme";
import { useModalAccessibility } from "./accessibility";
import { Button, IconButton, InBar } from "./controls";
import { Actions, ControlModal, measureControl, useAnswer, useControlWindow, type ControlBox } from "./dialog";
import { TextField } from "./fields";
import { pane } from "./glass";
import { useReduceTransparency } from "./glass-state";
import { useKeyboardCover } from "./keyboard-safe";
import { isReducedMotion, springTo, useSpringTo } from "./motion";
import { Body } from "./states";

const timed = (value: Animated.Value, toValue: number, duration: number, delay = 0) => Animated.timing(value, { toValue, duration, delay, useNativeDriver: Platform.OS !== "web" });

/**
 * `from` is the control itself, drawn here where it stands: it is measured as the panel opens, and gives way to it.
 * `title` heads the panel and names it to a screen reader, beside the button that closes it.
 * `field` says the panel opens into a field that takes the focus itself, which the heading would otherwise take from it.
 */
function Morph({ open, onClose, from, title, field, children }: { open: boolean; onClose: () => void; from: ReactNode; title: string; field?: boolean; children: ReactNode }) {
  const source = useRef<ViewInstance>(null);
  const [box, setBox] = useState<ControlBox | null>(null);
  const [away] = useState(() => new Animated.Value(0));
  useSpringTo(away, open && box ? 1 : 0);
  useEffect(() => {
    if (open) measureControl(source.current, setBox);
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
        <Panel box={box} open={open} title={title} field={field} onClose={onClose} onGone={() => setBox(null)}>
          {children}
        </Panel>
      ) : null}
    </View>
  );
}

/**
 * A "+" that asks for one name: the button opens into the field that takes it, where a prompt would have covered the
 * page the name is added to. `onAnswer` is given what was typed as the panel closes. `labelled` draws the button with
 * its name beside the icon, where the page's adder is one.
 */
export function MorphPrompt({
  icon,
  label,
  title,
  message,
  examples,
  confirmLabel,
  maxLength,
  labelled,
  onAnswer,
}: {
  icon: LucideIcon;
  /** The button's name. */
  label: string;
  title: string;
  /** Left out where the page already says it beside the button. */
  message?: string;
  examples?: readonly string[];
  confirmLabel: string;
  maxLength?: number;
  labelled?: boolean;
  onAnswer: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const ready = value.trim() !== "";
  const confirm = () => {
    // A second press while the panel folds away would answer twice.
    if (!ready || !open) return;
    setOpen(false);
    onAnswer(value);
  };
  const ask = () => {
    setValue("");
    setOpen(true);
  };
  return (
    <Morph field open={open} onClose={() => setOpen(false)} title={title} from={labelled ? <Button icon={icon} label={label} variant="secondary" onPress={ask} /> : <IconButton icon={icon} label={label} tone="primary" onPress={ask} />}>
      {message ? <Body muted>{message}</Body> : null}
      <TextField
        value={value}
        maxLength={maxLength}
        onChangeText={setValue}
        accessibilityLabel={title}
        accessibilityHint={message}
        examples={examples}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={confirm}
        style={{ marginTop: spacing.lg }}
      />
      <Actions>
        <Button label={confirmLabel} disabled={!ready} onPress={confirm} />
      </Actions>
    </Morph>
  );
}

function Panel({ box, open, title, field, onClose, onGone, children }: { box: ControlBox; open: boolean; title: string; field?: boolean; onClose: () => void; onGone: () => void; children: ReactNode }) {
  // Its children are the caller's, new at every render: the compiler's cache would only miss.
  "use no memo";
  const { palette, scheme } = useTheme();
  const flat = useReduceTransparency();
  const insets = useSafeAreaInsets();
  const { width, height } = useControlWindow();
  const covered = useKeyboardCover();
  const titleRef = useModalAccessibility(open, undefined, { heading: !field });
  const { visible, answer, gone } = useAnswer((_closed: null) => onGone());
  // The scale the panel starts at, which its own size decides: unseen until that is known.
  const [least, setLeast] = useState<number | null>(null);
  const [grow] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(0));
  const [words] = useState(() => new Animated.Value(0));
  const [rise] = useState(() => new Animated.Value(0));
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
  // With a field it opens upward from a third down: the keyboard takes the lower half of a phone.
  const low = box.y + box.height / 2 > height / (field ? 3 : 2);
  // The control may stand where the keyboard comes up: the panel then glides over it, and back down as it leaves.
  const rest = Math.min(box.y + box.height, height - spacing.sm);
  const foot = Math.min(rest, height - covered - spacing.sm);
  useSpringTo(rise, low ? foot - rest : 0);
  // As wide as a phone's page wherever the control stands, or a strip of the page shows beside the panel; it still grows from the control's corner.
  const wide = Math.min(dialog.maxWidth, width - spacing.lg * 2);
  const side = right ? width - box.x - box.width : box.x;
  const edge = Math.min(side, width - spacing.lg - wide);
  const place = {
    ...(right ? { right: edge } : { left: edge }),
    ...(low ? { bottom: height - rest } : { top: box.y }),
    width: wide,
    maxHeight: (low ? foot - insets.top : height - insets.bottom - box.y) - spacing.sm,
    transformOrigin: `${right ? wide - side + edge : side - edge}px ${low ? "bottom" : "top"}`,
  };
  return (
    <ControlModal label={title} visible={visible} onClose={onClose} onGone={gone}>
      {/* Opened from a page's header, its buttons are still a panel's. */}
      <InBar value={false}>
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
              transform: [{ translateY: rise }, { scale: grow.interpolate({ inputRange: [0, 1], outputRange: [least ?? 1, 1] }) }],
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
      </InBar>
    </ControlModal>
  );
}
