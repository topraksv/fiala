/**
 * A delete that cannot be taken back, held rather than asked about: the button fills while it is held, and only a
 * full one acts. Let go early and it drains with nothing done. Imported by its own path, not through
 * `components.tsx`, because it opens a dialog and the dialog is built from those.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, Platform, StyleSheet, Text, View } from "react-native";
import { alpha, controlSize, holdButton, iconSize, iconStroke, motion, pillButton, spacing, type, useTheme } from "../../ui/theme";
import { appConfirm } from "./dialog";
import { lightTap, successNotice } from "./haptics";
import { alphaHex, interactionSurface } from "./interaction";
import { useReducedMotion } from "./motion";
import { Press } from "./press";
import { tr } from "../../i18n/tr";
import type { LucideIcon } from "lucide-react-native";
import Trash2 from "lucide-react-native/icons/trash-2";

const ON_UI = Platform.OS !== "web";
const STEP = motion.holdToDelete / holdButton.countdown;
/** A press shorter than this is no hand's: Chrome plays a screen reader's activation as a mouse that goes down and up at once. */
const BY_HAND_MS = 16;

/**
 * On the web, what still holds the button when the dialog opens would act on that: a key's repeats type in its
 * field or submit it, and a finger's release clicks the scrim and closes it.
 */
function letGoUnheard() {
  if (ON_UI) return;
  const over = new AbortController();
  const on = (type: "keydown" | "keyup" | "mouseup" | "touchend", heard: (event: Event) => void) =>
    window.addEventListener(type, heard, { capture: true, passive: false, signal: over.signal });
  on("keydown", (event) => {
    if (!(event as KeyboardEvent).repeat) return;
    event.preventDefault();
    event.stopPropagation();
  });
  on("touchend", (event) => {
    event.preventDefault();
    over.abort();
  });
  on("keyup", () => over.abort());
  on("mouseup", () => over.abort());
}

/** The hold itself: `begin` and `end` for the press, the fill it drives, and the steps left while it lasts. */
function useHold(onDone: () => void, disabled: boolean) {
  const [fill] = useState(() => new Animated.Value(0));
  const [left, setLeft] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const halt = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }, []);
  const stop = () => {
    halt();
    setLeft(null);
  };
  useEffect(() => halt, [halt]);
  const drain = useCallback(
    () => Animated.timing(fill, { toValue: 0, duration: motion.standard, easing: Easing.out(Easing.quad), useNativeDriver: ON_UI }).start(),
    [fill],
  );
  const begin = () => {
    stop();
    lightTap();
    let steps: number = holdButton.countdown;
    setLeft(steps);
    timer.current = setInterval(() => {
      steps -= 1;
      if (steps > 0) return setLeft(steps);
      stop();
      successNotice();
      letGoUnheard();
      onDone();
    }, STEP);
    Animated.timing(fill, { toValue: 1, duration: motion.holdToDelete, easing: Easing.linear, useNativeDriver: ON_UI }).start();
  };
  const end = () => {
    stop();
    drain();
  };
  // What the hold was about has changed under the finger: a new press starts it again, if at all.
  useEffect(() => {
    if (!disabled) return;
    halt();
    drain();
  }, [disabled, halt, drain]);
  return { fill, left: disabled ? null : left, begin, end };
}

/**
 * `label` names what goes ("Listeyi sil"), and `hint` is the line under it, which says to hold. A screen reader
 * cannot hold, so its one activation asks in a dialog instead; so does a key that sends a click and no press. `asks`
 * is that dialog's own words where "it cannot be undone" and "Sil" are not true, and `name` tells one button of a
 * list from the next. `icon` is the bin's place taken where nothing is deleted, only left.
 */
export function HoldButton({ label, name = label, icon: Icon = Trash2, onDone, hint, asks, disabled = false }: { label: string; name?: string; icon?: LucideIcon; onDone: () => void; hint?: string; asks?: { body: string; confirmLabel: string }; disabled?: boolean }) {
  const { palette } = useTheme();
  const reducedMotion = useReducedMotion();
  const { fill, left, begin, end } = useHold(onDone, disabled);
  // A press by hand ends in an `onPress` too, on a touch browser some moments after the release: it is not an activation.
  const byHand = useRef(false);
  const downAt = useRef(0);
  const settled = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(settled.current), []);
  const ask = () => {
    void appConfirm(name, asks?.body ?? tr.common.cannotUndo, asks?.confirmLabel ?? tr.selection.delete).then((confirmed) => {
      if (!confirmed) return;
      successNotice();
      onDone();
    });
  };
  // Red words read on the tint alone: under the fill they fall to 3.23:1, so what is held is read in the text's own ink.
  const color = disabled ? palette.textSecondary : left != null ? palette.text : palette.errorText;
  return (
    <View>
      <Press
        accessibilityRole="button"
        accessibilityLabel={name}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPressIn={() => {
          clearTimeout(settled.current);
          byHand.current = true;
          downAt.current = performance.now();
          begin();
        }}
        // Named, or an Android browser's own long press would end the hold halfway.
        onLongPress={() => {}}
        onHoverOut={end}
        onPressOut={() => {
          if (performance.now() - downAt.current < BY_HAND_MS) byHand.current = false;
          end();
          settled.current = setTimeout(() => {
            byHand.current = false;
          }, motion.standard);
        }}
        onPress={() => {
          if (!byHand.current) ask();
        }}
        // Without it VoiceOver plays an activation as a touch, which would start a hold and end it at once.
        onAccessibilityTap={disabled ? undefined : ask}
        style={(state) => ({
          ...interactionSurface(palette, state, { base: palette.error + alpha.noticeTint, enabled: !disabled }),
          minHeight: controlSize.minimumTarget,
          paddingVertical: spacing.md,
          paddingHorizontal: pillButton.padX,
          borderRadius: pillButton.radius,
          borderCurve: "continuous",
          overflow: "hidden",
          // Text selected by a long touch would end it too.
          userSelect: "none",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: spacing.sm,
        })}
      >
        {reducedMotion ? null : (
          <Animated.View
            aria-hidden
            style={[StyleSheet.absoluteFill, { backgroundColor: palette.error + alphaHex(holdButton.fillAlpha), transformOrigin: "left", transform: [{ scaleX: fill }], pointerEvents: "none" }]}
          />
        )}
        <Icon accessible={false} size={iconSize.control} color={color} strokeWidth={iconStroke.regular} />
        <Text style={[type.button, { color, textAlign: "center", flexShrink: 1 }]}>{label}</Text>
      </Press>
      <Text style={[type.small, { color: palette.textSecondary, textAlign: "center", marginTop: spacing.xs }]}>
        {reducedMotion && left != null ? tr.common.holdCountdown(left) : (hint ?? tr.common.holdToDelete)}
      </Text>
    </View>
  );
}
