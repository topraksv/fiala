/**
 * What a row can have done to it, behind one button: a pane that grows out of the button's corner. Imported by its
 * own path, not through `components.tsx`, because it opens a modal and the modal is built from those.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Platform, Pressable, Text, useWindowDimensions, View, type ViewInstance } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { LucideIcon } from "lucide-react-native";
import { controlSize, iconSize, iconStroke, menu, spacing, type, useTheme, weight } from "../../ui/theme";
import { useModalAccessibility } from "./accessibility";
import { ControlModal, useAnswer } from "./dialog";
import { pane } from "./glass";
import { useReduceTransparency } from "./glass-state";
import { selectionTap } from "./haptics";
import { interactionSurface } from "./interaction";
import { webKeys } from "./keys";
import { isReducedMotion, springTo } from "./motion";
import { Press } from "./press";

const ON_UI = Platform.OS !== "web";

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  onPress: () => void;
  disabled?: boolean;
}

/** The button in the window, and the window it was measured in. */
interface Anchor {
  x: number;
  y: number;
  width: number;
  height: number;
  window: { width: number; height: number };
}

/** React Native types no `aria-haspopup`; react-native-web writes it. */
const HAS_MENU = { "aria-haspopup": "menu" } as object;

/** `label` names the button, so it names the row as well ("Market: seçenekler"), and `children` is what the button draws. */
export function Menu({ label, items, children }: { label: string; items: readonly MenuItem[]; children: ReactNode }) {
  const button = useRef<ViewInstance>(null);
  const window = useWindowDimensions();
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const expanded = anchor != null;
  // A phone that turned has moved the button from under it.
  if (anchor && (anchor.window.width !== window.width || anchor.window.height !== window.height)) setAnchor(null);
  return (
    // A view with nothing of its own to draw is flattened away on Android, and cannot be measured.
    <View ref={button} collapsable={false}>
      <Press
        {...HAS_MENU}
        accessibilityRole="button"
        accessibilityLabel={label}
        aria-expanded={expanded}
        accessibilityState={{ expanded }}
        onPress={() => button.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height, window: { width: window.width, height: window.height } }))}
        round
        style={{ minWidth: controlSize.minimumTarget, minHeight: controlSize.minimumTarget, alignItems: "center", justifyContent: "center" }}
      >
        {children}
      </Press>
      {anchor ? <MenuPane label={label} items={items} anchor={anchor} onClosed={() => setAnchor(null)} /> : null}
    </View>
  );
}

/** Moves the focus from the item that has it, over the ones that cannot be chosen. A browser's alone: a phone has no such keys. */
const step = (by: (at: number, count: number) => number) => () => {
  const focused = document.activeElement as HTMLElement | null;
  const choices = Array.from(focused?.closest("[role=menu]")?.querySelectorAll<HTMLElement>('[role=menuitem]:not([aria-disabled="true"])') ?? []);
  choices[by(focused ? choices.indexOf(focused) : -1, choices.length)]?.focus();
};

/** Under the button and level with its nearer edge; over it where there is no room below and more above. */
function placeBy({ x, y, width, height, window }: Anchor, tall: number, bottomInset: number) {
  const right = x + width / 2 > window.width / 2;
  const foot = y + height;
  const up = foot + spacing.xs + tall > window.height - bottomInset && y > window.height - foot;
  return {
    ...(up ? { bottom: window.height - y + spacing.xs } : { top: foot + spacing.xs }),
    ...(right ? { right: Math.max(spacing.sm, window.width - x - width) } : { left: Math.max(spacing.sm, x) }),
    maxWidth: window.width - 2 * spacing.sm,
    transformOrigin: `${right ? "right" : "left"} ${up ? "bottom" : "top"}`,
  };
}

function MenuPane({ label, items, anchor, onClosed }: { label: string; items: readonly MenuItem[]; anchor: Anchor; onClosed: () => void }) {
  const { scheme } = useTheme();
  const flat = useReduceTransparency();
  const insets = useSafeAreaInsets();
  const [scale] = useState(() => new Animated.Value(isReducedMotion() ? 1 : menu.from));
  const [opacity] = useState(() => new Animated.Value(isReducedMotion() ? 1 : 0));
  // The first that can be chosen takes the focus, as a dialog's heading does; it goes back to the button after.
  const first = useModalAccessibility(true);
  const firstAt = items.findIndex((item) => !item.disabled);
  // Run once the menu has gone: what an item opens is often a modal too, and iOS presents one at a time.
  const { visible, answer, gone } = useAnswer((chosen: MenuItem | null) => {
    onClosed();
    chosen?.onPress();
  });
  useEffect(() => {
    if (isReducedMotion()) return;
    const opening = Animated.parallel([springTo(scale, 1), springTo(opacity, 1)]);
    opening.start();
    return () => opening.stop();
  }, [scale, opacity]);
  const leave = (chosen: MenuItem | null) => {
    if (chosen) selectionTap();
    if (isReducedMotion()) return answer(chosen);
    const out = (value: Animated.Value, toValue: number) => Animated.timing(value, { toValue, duration: menu.exitMs, useNativeDriver: ON_UI });
    Animated.parallel([out(scale, menu.exitScale), out(opacity, 0)]).start(() => answer(chosen));
  };
  const tall = items.length * menu.item.height + 2 * menu.padding;
  return (
    <ControlModal label={label} visible={visible} onClose={() => leave(null)} onGone={gone}>
      <Animated.View
        role="menu"
        aria-label={label}
        {...webKeys({
          ArrowDown: step((at, count) => (at + 1) % count),
          ArrowUp: step((at, count) => (at - 1 + count) % count),
          Home: step(() => 0),
          End: step((_at, count) => count - 1),
          Tab: () => leave(null),
        })}
        style={[
          pane(scheme, "thick", flat),
          { position: "absolute", minWidth: menu.minWidth, padding: menu.padding, borderRadius: menu.radius, borderCurve: "continuous", opacity, transform: [{ scale }] },
          placeBy(anchor, tall, insets.bottom),
        ]}
      >
        {items.map((item, index) => (
          <Choice key={item.label} item={item} ref={index === firstAt ? first : undefined} onPress={() => leave(item)} />
        ))}
      </Animated.View>
    </ControlModal>
  );
}

function Choice({ item: { label, icon: Icon, disabled = false }, ref, onPress }: { item: MenuItem; ref?: React.Ref<ViewInstance>; onPress: () => void }) {
  const { palette } = useTheme();
  return (
    <Pressable
      ref={ref}
      role="menuitem"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      {...webKeys({ " ": onPress }, { repeats: false })}
      style={(state) => ({
        ...interactionSurface(palette, state, { enabled: !disabled }),
        minHeight: menu.item.height,
        borderRadius: menu.item.radius,
        borderCurve: "continuous",
        paddingHorizontal: spacing.md,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
      })}
    >
      {Icon ? <Icon accessible={false} size={iconSize.control} color={disabled ? palette.textMuted : palette.textSecondary} strokeWidth={iconStroke.regular} /> : null}
      <Text style={[type.button, { color: disabled ? palette.textMuted : palette.text, fontWeight: weight.regular, flexShrink: 1 }]}>{label}</Text>
    </Pressable>
  );
}
