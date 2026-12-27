/**
 * A record's row: a card whose leading half opens it and whose trailing edge ticks it, or a whole card that opens a
 * screen. What a swipe on it does is said here as well, for whoever does not swipe (`row-swipe.tsx`). Imported by
 * its own path rather than through `components.tsx`, so an app that draws none carries none.
 */

import ChevronRight from "lucide-react-native/icons/chevron-right";
import type { ReactNode } from "react";
import { Platform, Pressable, Text, View } from "react-native";

import { tr } from "../../i18n/tr";
import { alpha, controlSize, density, iconSize, iconStroke, offset, radius, spacing, type, useTheme, weight, type Palette } from "../../ui/theme";
import { CheckMark } from "./controls";
import { pane } from "./glass";
import { useReduceTransparency } from "./glass-state";
import { interactionSurface } from "./interaction";
import { webKeys } from "./keys";
import { Press } from "./press";
import { useRowPress } from "./rows";
import { cardEdge } from "./states";

/** The fill of a chosen row, thin enough that the card's glass and rim show through it. */
const chosenFill = (palette: Palette) => palette.primary + alpha.selectedTint;

/** Whether a row is in the selection under way. The web hears a pressed button; a phone has no such state and says selected. */
const chosen = (selected: boolean | undefined, disabled = false) =>
  Platform.OS === "web" ? { "aria-pressed": selected, accessibilityState: { disabled } } : { accessibilityState: { disabled, selected } };

/**
 * A row card's leading half: its tile and text, opening the thing's panel. A
 * plain Pressable, since shrinking half a card opens a gap at its edge
 * (`press.tsx`); it takes the card's left corners, so a press fill and
 * the focus ring follow them rather than being cut. `disabled` is a row that
 * is read and never changed, on a list somebody else shares.
 */
export function RowOpen({
  label,
  hint,
  onPress,
  onLongPress,
  selected,
  disabled = false,
  children,
}: {
  label: string;
  hint: string;
  onPress: () => void;
  onLongPress?: () => void;
  /** Defined while a selection is under way: whether this row is in it. */
  selected?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  const { palette } = useTheme();
  const press = useRowPress(onLongPress);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      {...chosen(selected, disabled)}
      disabled={disabled}
      onPress={onPress}
      {...press}
      style={(state) => ({
        flex: 1,
        minWidth: 0,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        padding: density.list.cardPadding,
        borderTopLeftRadius: radius.xl,
        borderBottomLeftRadius: radius.xl,
        ...interactionSurface(palette, state, { base: selected ? chosenFill(palette) : undefined }),
      })}
    >
      {children}
    </Pressable>
  );
}

/**
 * A row card's tick at its trailing edge, a checkbox that Space presses on the
 * web. While a selection is under way, `selected` is what it ticks; a row with
 * nothing to finish has a tick only then.
 */
export function RowTick({
  checked = false,
  selected,
  label,
  onToggle,
  disabled = false,
}: {
  checked?: boolean;
  selected?: boolean;
  label: string;
  onToggle: () => void;
  disabled?: boolean;
}) {
  const { palette } = useTheme();
  const ticked = selected ?? checked;
  const off = disabled && selected === undefined;
  return (
    <Press
      round
      accessibilityRole="checkbox"
      aria-checked={ticked}
      accessibilityState={{ checked: ticked, disabled: off }}
      accessibilityLabel={label}
      disabled={off}
      onPress={onToggle}
      {...(off ? null : webKeys({ " ": onToggle }, { repeats: false }))}
      style={(state) => ({
        minWidth: controlSize.minimumTarget,
        minHeight: controlSize.minimumTarget,
        paddingHorizontal: spacing.md,
        alignItems: "center",
        justifyContent: "center",
        borderTopRightRadius: radius.xl,
        borderBottomRightRadius: radius.xl,
        ...interactionSurface(palette, state, { base: selected ? chosenFill(palette) : undefined }),
      })}
    >
      <CheckMark checked={ticked} />
    </Press>
  );
}

/**
 * A card that opens a screen: its tile, its name, one line under it and a
 * chevron. A `figure`, what the record came to, ends the name's line as a
 * receipt's total does: at the end of the line under it, or beside both lines,
 * that line wrapped at 360 dp.
 */
export function LinkCard({
  leading,
  title,
  detail,
  figure,
  accessory,
  badge,
  hint,
  onOpen,
  onLongPress,
  selected,
}: {
  /** The record's tile, drawn by the app, whose icons and tones these are. */
  leading?: ReactNode;
  title: string;
  detail: string;
  figure?: string;
  /** Drawn before the chevron: a ring of how far the record has come. */
  accessory?: ReactNode;
  /** Beside the title, in the accent: what is new. */
  badge?: string | null;
  hint: string;
  onOpen: () => void;
  onLongPress?: () => void;
  /** Defined while a selection is under way: the chevron gives way to the circle that says whether this card is in it. */
  selected?: boolean;
}) {
  const { palette, scheme } = useTheme();
  const glass = pane(scheme, "card", useReduceTransparency());
  const press = useRowPress(onLongPress);
  return (
    <Press
      light
      lift
      accessibilityRole="button"
      accessibilityLabel={tr.common.withDetail(title, tr.common.withDetail(badge ?? "", tr.common.withDetail(detail, figure ?? "")))}
      accessibilityHint={hint}
      {...chosen(selected)}
      onPress={onOpen}
      {...press}
      style={(state) => ({
        ...glass,
        ...cardEdge(scheme),
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.md,
        ...interactionSurface(palette, state, { base: selected ? chosenFill(palette) : (glass.backgroundColor as string) }),
      })}
    >
      {leading}
      <View style={{ flex: 1, minWidth: 0, gap: offset.tight }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
          <Text style={[type.body, { color: palette.textStrong, fontWeight: weight.semibold, flex: 1 }]}>{title}</Text>
          {/* A view for the pill, its words centred in it. A Text wearing the fill
              was its bare line box, unrounded on iOS and with Android's font
              padding above the glyphs, so its words sat off the title's line. */}
          {badge ? (
            <View style={{ backgroundColor: palette.primarySoft, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: offset.tuck }}>
              <Text style={[type.small, { color: palette.accentText, fontWeight: weight.semibold }]}>{badge}</Text>
            </View>
          ) : null}
          {figure ? <Text style={[type.body, { color: palette.textStrong, fontWeight: weight.semibold }]}>{figure}</Text> : null}
        </View>
        <Text style={[type.small, { color: palette.textSecondary }]}>{detail}</Text>
      </View>
      {accessory}
      {selected === undefined ? (
        <ChevronRight accessible={false} size={iconSize.control} color={palette.textSecondary} strokeWidth={iconStroke.regular} />
      ) : (
        <CheckMark checked={selected} />
      )}
    </Press>
  );
}
