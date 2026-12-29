/**
 * What a list or a summary is narrowed, counted and acted on with: chips, a record's state, and the tiles of a
 * grid. Imported by its own path rather than through `components.tsx`, so an app that draws none carries none.
 */

import type { LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { type PressableStateCallbackType, Text, useWindowDimensions, View, type ViewStyle } from "react-native";
import { alpha, chip, iconSize, iconStroke, offset, optionTile, type Palette, spacing, type, useTheme, weight } from "../../ui/theme";
import { rowsOf, useTileColumns } from "./components";
import { chipPill, radioChoice } from "./controls";
import { FOCUS_BOX } from "./focus-ring";
import { pane } from "./glass";
import { useReduceTransparency } from "./glass-state";
import { interactionSurface } from "./interaction";
import { radioGroupKeys } from "./keys";
import { Press } from "./press";
import { chipColumns, shouldUseWideGutter } from "./responsive";
import { tr } from "../../i18n/tr";

/**
 * One answer of a few, as pills that wrap onto a second line rather than run
 * off the edge, on a phone filling every line to both sides. Each is a 44-point box with the
 * compact pill painted inside, as `IconButton`; the count follows its name.
 */
export function Chips<T extends string | number | null>({
  label,
  options,
  chosen,
  onChoose,
}: {
  label: string;
  /** `hint` says why a `disabled` option is refused, and is heard only then. */
  options: readonly { id: T; name: string; count?: number; disabled?: boolean; hint?: string }[];
  /** Absent where things that differ are chosen for together: no pill is theirs. */
  chosen: T | undefined;
  onChoose: (id: T) => void;
}) {
  // Its callers build `options` as they render, so the compiler's cache would never be hit.
  "use no memo";
  const { palette } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const columns = chipColumns(options.map(({ name, count }) => (count == null ? name : `${name} ${count}`).length), width - 2 * (spacing.lg + spacing.md), fontScale);
  return (
    <View role="radiogroup" {...radioGroupKeys()} accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", columnGap: spacing.sm, marginBottom: spacing.sm }}>
      {options.map((option) => {
        const selected = chosen === option.id;
        const { disabled } = option;
        const color = selected && !disabled ? palette.onPrimary : palette.textSecondary;
        return (
          <Press
            key={String(option.id)}
            {...radioChoice({ label: tr.common.withDetail(option.name, option.count == null ? "" : String(option.count)), hint: disabled ? option.hint : undefined, selected, disabled, onPress: () => onChoose(option.id) })}
            // The padding is the rows' gap once a large text size fills the target.
            style={[{ minHeight: chip.height, maxWidth: "100%", justifyContent: "center", paddingVertical: spacing.xs }, !shouldUseWideGutter(width) && { flexGrow: 1, flexBasis: columns ? `${100 / columns - 4}%` : "auto" }]}
          >
            {(state) => (
              <View {...FOCUS_BOX} style={[chipPill(palette, state, selected, disabled), columns === options.length && { paddingHorizontal: spacing.sm }]}>
                {/* A typed name may be longer than the row: the pill keeps one line, and the whole name is what a screen reader hears. */}
                <Text numberOfLines={1} style={[type.button, { color, flexShrink: 1 }]}>{option.name}</Text>
                {option.count == null ? null : <Text style={[type.button, { color, fontWeight: weight.regular }]}>{option.count}</Text>}
              </View>
            )}
          </Press>
        );
      })}
    </View>
  );
}

/** Tiles in rows of as many as fit at this text size, each row's of one width and height; fewer than a row holds share it. */
export function TileGrid({ wanted, children }: { wanted: number; children: ReactNode[] }) {
  // The tiles are their caller's elements: only the rows round them are drawn again.
  "use no memo";
  const columns = Math.min(useTileColumns(wanted), Math.max(1, children.length));
  return (
    <View style={{ gap: spacing.sm }}>
      {rowsOf(children, columns).map((row, at) => (
        <View key={at} style={{ flexDirection: "row", gap: spacing.sm }}>
          {row}
          {Array.from({ length: columns - row.length }, (_, spare) => (
            <View key={`spare${spare}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** What a tile of `TileGrid` shares: a pane of one width of the row; `tint` is its fill in place of the glass's own. */
function useTileBox(): (state: PressableStateCallbackType, tint?: string) => ViewStyle {
  const { palette, scheme } = useTheme();
  const glass = pane(scheme, "card", useReduceTransparency());
  return (state, tint) => ({
    ...glass,
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    minHeight: optionTile.minHeight,
    padding: spacing.md,
    borderRadius: optionTile.radius,
    borderCurve: "continuous",
    ...interactionSurface(palette, state, { base: tint ?? (glass.backgroundColor as string) }),
  });
}

/** A tile with its icon over its label: a few actions of equal weight, side by side. */
export function ActionTile({ icon: Icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  const { palette } = useTheme();
  const box = useTileBox();
  return (
    <Press accessibilityRole="button" accessibilityLabel={label} onPress={onPress} light style={(state) => ({ ...box(state), alignItems: "center", gap: spacing.sm })}>
      <Icon accessible={false} size={iconSize.tile} color={palette.accentText} strokeWidth={iconStroke.quiet} />
      <Text style={[type.small, { color: palette.accentText, fontWeight: weight.medium, textAlign: "center" }]}>{label}</Text>
    </Press>
  );
}

function countLook(palette: Palette, tone: "error" | "warning" | "neutral"): { tint?: string; figure: string; name: string } {
  if (tone === "neutral") return { figure: palette.textStrong, name: palette.textSecondary };
  const ink = tone === "error" ? palette.errorText : palette.warningText;
  return { tint: palette[tone] + alpha.noticeTint, figure: ink, name: ink };
}

/** A count over its name in the tint of its state, which opens the list it counts. */
export function CountTile({ count, label, tone, onPress }: { count: number; label: string; tone: "error" | "warning" | "neutral"; onPress: () => void }) {
  const { palette } = useTheme();
  const box = useTileBox();
  const look = countLook(palette, tone);
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={tr.common.withDetail(label, String(count))}
      onPress={onPress}
      light
      style={(state) => ({ ...box(state, look.tint), gap: offset.tight })}
    >
      <Text style={[type.heading, { color: look.figure }]}>{count}</Text>
      <Text style={[type.small, { color: look.name }]}>{label}</Text>
    </Press>
  );
}
