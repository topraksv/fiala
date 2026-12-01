/** The primitives every screen is built from: screens, cards, fields, rows, tiles, buttons and notices. */

import type { LucideIcon } from "lucide-react-native";
import { alpha, circle, controlSize, density, emptyState, font, iconSize, iconStroke, motion, offset, type Palette, radius, spacing, themeShadow, type, useTheme } from "./theme";
import { Animated, type PressableStateCallbackType, StyleSheet, Text, type TextInputProps, useWindowDimensions, View, type ViewProps, type ViewStyle } from "react-native";
import { tr } from "../i18n/tr";
import type { ReactNode } from "react";
import type { Pill } from "./expiry-pill";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { Press } from "./press";
import { interactionBleed, interactionSurface } from "./interaction";
import Search from "lucide-react-native/icons/search";
import { tileColumns } from "./responsive";
import DatabaseZap from "lucide-react-native/icons/database-zap";
import { useWaitBreath } from "./motion";
import { FOCUS_BOX } from "./focus-ring";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import { radioGroupKeys } from "./keys";
import Plus from "lucide-react-native/icons/plus";
import { Body, Button, Card, CheckMark, Notice, TextField, Toggle, cardEdge, radioChoice, rowsOf, screenGutter, usePulledOnce } from "./kit/components";

export * from "./kit/components";

/**
 * The soft square an icon sits in, on a card heading and at the head of every row: the brand's soft fill,
 * or, given a status colour, that colour's own tint behind it.
 */
function Mark({ icon: Icon, color }: { icon: LucideIcon; color?: string }) {
  const { palette } = useTheme();
  return (
    <View
      accessible={false}
      style={{
        width: controlSize.compact,
        height: controlSize.compact,
        borderRadius: radius.md,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: color ? color + alpha.noticeTint : palette.primarySoft,
      }}
    >
      <Icon accessible={false} size={iconSize.control} color={color ?? palette.accentText} strokeWidth={iconStroke.regular} />
    </View>
  );
}

/** A card heading: its mark, a name, and a line on what the card does, over the card's own controls. */
export function PanelHeader({ icon, title, description }: { icon: LucideIcon; title: string; description?: string }) {
  const { palette } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: spacing.md, marginBottom: spacing.md }}>
      <Mark icon={icon} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text accessibilityRole="header" aria-level={2} style={[type.body, { color: palette.textStrong, fontFamily: font.semibold }]}>
          {title}
        </Text>
        {description ? <Text style={[type.small, { color: palette.textSecondary, marginTop: offset.tight }]}>{description}</Text> : null}
      </View>
    </View>
  );
}

/**
 * Gital's long press, without its swipe: a long press on a phone, a
 * right-click on the web, and a screen reader's "Seç" action, so the gesture
 * is never the only way (`docs/UI.md` section 8).
 */
function rowPress(onLongPress: (() => void) | undefined): object {
  if (!onLongPress) return {};
  return {
    onLongPress,
    ...(typeof document !== "undefined" ? { onContextMenu: (event: { preventDefault: () => void }) => { event.preventDefault(); onLongPress(); } } : null),
    accessibilityActions: [{ name: "select", label: tr.selection.select }],
    onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => (event.nativeEvent.actionName === "select" ? onLongPress() : undefined),
  };
}

export function ListRow({
  icon: Icon,
  iconColor,
  leading,
  title,
  subtitle,
  pill,
  footer,
  right,
  chevron = false,
  onPress,
  onLongPress,
  selected,
}: {
  icon?: LucideIcon;
  /** A status colour for the mark; without one it wears the brand's. */
  iconColor?: string;
  /** Drawn where the icon is, for a row whose mark is not an icon: a person's. */
  leading?: ReactNode;
  title: string;
  subtitle?: string;
  /** What state the row's record is in, before the chevron: part of what a screen reader hears. */
  pill?: Pill | null;
  /** Under the row, in the text's column: a stock bar, which keeps its own air so that none shows where it draws nothing. */
  footer?: ReactNode;
  right?: ReactNode;
  chevron?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Defined while a selection is under way: the chevron gives way to the circle that says whether this row is in it. */
  selected?: boolean;
}) {
  const { palette } = useTheme();
  // A row that opens something holds its own control beside it, not inside:
  // inside, a screen reader reads the row as one button and never reaches it,
  // and the web nests a button in a button.
  const beside = onPress != null && right != null;
  const content = (
    <View style={{ paddingVertical: spacing.md - 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        {Icon ? <Mark icon={Icon} color={iconColor} /> : leading}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[type.body, { color: palette.text, fontFamily: font.medium }]}>{title}</Text>
          {subtitle ? <Text style={[type.small, { color: palette.textSecondary, marginTop: offset.hair }]}>{subtitle}</Text> : null}
        </View>
        {pill ? <StatusPill pill={pill} /> : null}
        {beside ? null : right}
        {selected !== undefined ? (
          <CheckMark checked={selected} tone="select" />
        ) : chevron ? (
          <ChevronRight accessible={false} size={iconSize.control} color={palette.textSecondary} strokeWidth={iconStroke.regular} />
        ) : null}
      </View>
      {footer ? <View style={{ marginLeft: controlSize.compact + spacing.md }}>{footer}</View> : null}
    </View>
  );
  if (!onPress) return content;
  const row = (
    <Press
      accessibilityRole="button"
      accessibilityLabel={tr.common.withDetail(title, tr.common.joined(subtitle, pill?.label))}
      accessibilityState={{ selected }}
      onPress={onPress}
      {...rowPress(onLongPress)}
      style={(state) => ({ ...interactionBleed(), borderRadius: radius.sm, ...interactionSurface(palette, state, { base: selected ? palette.primarySoft : undefined }) })}
    >
      {content}
    </Press>
  );
  if (!beside) return row;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs }}>
      <View style={{ flex: 1, minWidth: 0 }}>{row}</View>
      {right}
    </View>
  );
}

/** A switch in a settings row: the row names it, the switch is the control. */
export function ToggleRow({ icon, title, subtitle, value, onValueChange, disabled }: {
  icon?: LucideIcon;
  title: string;
  subtitle?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return <ListRow icon={icon} title={title} subtitle={subtitle} right={<Toggle label={title} value={value} onValueChange={onValueChange} disabled={disabled} />} />;
}

/** A text field with a lens inside its leading edge: Dolabım's search. */
export function SearchField(props: TextInputProps & { examples?: readonly string[] }) {
  const { palette } = useTheme();
  return (
    <View style={{ marginBottom: spacing.sm }}>
      <TextField {...props} style={{ paddingLeft: spacing.md + iconSize.control + spacing.sm }} />
      <View pointerEvents="none" accessible={false} style={{ position: "absolute", left: spacing.md, top: 0, bottom: 0, justifyContent: "center" }}>
        <Search accessible={false} size={iconSize.control} color={palette.textSecondary} strokeWidth={iconStroke.regular} />
      </View>
    </View>
  );
}

/** `tileColumns` for the column a `Screen` holds at this window's width and text size. */
export function useTileColumns(wanted: number, tileWidth?: number): number {
  const { width, fontScale } = useWindowDimensions();
  return tileColumns(width - 2 * screenGutter(width), fontScale, wanted, tileWidth);
}

/**
 * What a screen shows while its reads keep failing (Gital's): the live
 * queries retry on their own; the button retries now.
 */
export function ReadFailed({ queries }: { queries: readonly { retry: () => void }[] }) {
  return (
    <EmptyState
      icon={DatabaseZap}
      title={tr.errors.readFailedTitle}
      hint={tr.errors.readFailedHint}
      action={<Button label={tr.common.retry} onPress={() => queries.forEach((query) => query.retry())} />}
    />
  );
}

/** A record's screen once its read has answered without it: the record is gone, which an empty screen would not say (Fiala's). */
export function Missing({ query, text, found = false }: { query: { status: string; retry: () => void }; text: string; /** The record is there and only waits on the rest of the screen. */ found?: boolean }) {
  if (found || query.status === "loading") return null;
  return query.status === "error" ? <ReadFailed queries={[query]} /> : <Notice tone="error" text={text} />;
}

/**
 * The shape a tab's cards keep while a signed-in device's first pull runs,
 * where "nothing yet" would be a lie (`docs/UI.md` §7 rule 4). Nothing for 350 ms, then three
 * cards that pulse slowly, held still under Reduce Motion, since the shape is
 * the message. Scenery to a screen reader.
 */
function CardsSkeleton() {
  const { palette } = useTheme();
  const pulse = useWaitBreath(motion.skeleton.pulse, 0);
  if (!pulse) return null;
  const block = (width: number | `${number}%`, height: number, corner: number) => (
    <Animated.View
      style={{ width, height, borderRadius: corner, backgroundColor: palette.surfaceAlt, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [...motion.skeleton.opacity] }) }}
    />
  );
  return (
    <View accessible={false} aria-hidden style={{ gap: density.list.rowGap }}>
      {[0, 1, 2].map((row) => (
        <View key={row} style={{ ...cardEdge(palette), flexDirection: "row", alignItems: "center", gap: spacing.md }}>
          {block(controlSize.compact, controlSize.compact, radius.md)}
          <View style={{ flex: 1, gap: spacing.xs }}>
            {block(motion.skeleton.lines[0], type.body.fontSize, radius.sm)}
            {block(motion.skeleton.lines[1], type.small.fontSize, radius.sm)}
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * What a screen says when it has nothing to show, and the way out of it. It
 * grows to centre itself, so on a tall window the sentence is not left against
 * the header with the page empty beneath it; on a phone it is the padded block
 * it would have been anyway. It does not animate in: it is what a page is,
 * and a page does not replay an entrance on every visit (`docs/UI.md` §7).
 */
export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
  skeleton,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  action?: ReactNode;
  /** A tab's: until this device's first pull, the cards it waits for, not "nothing". */
  skeleton?: boolean;
}) {
  const { palette } = useTheme();
  const pulled = usePulledOnce();
  if (skeleton && !pulled) return <CardsSkeleton />;
  return (
    <View style={{ flexGrow: 1, justifyContent: "center", padding: spacing.xxl, alignItems: "center", gap: spacing.sm }}>
      <View
        style={{
          width: emptyState.disc,
          height: emptyState.disc,
          borderRadius: circle(emptyState.disc),
          backgroundColor: palette.surfaceAlt,
          alignItems: "center",
          justifyContent: "center",
          marginBottom: spacing.xs,
        }}
      >
        <Icon accessible={false} size={emptyState.icon} color={palette.textSecondary} strokeWidth={iconStroke.quiet} />
      </View>
      <Text accessibilityRole="header" aria-level={2} style={[type.heading, { color: palette.text, textAlign: "center" }]}>
        {title}
      </Text>
      <Body muted style={{ textAlign: "center" }}>
        {hint}
      </Body>
      {action ? <View style={{ marginTop: spacing.md }}>{action}</View> : null}
    </View>
  );
}

/** A record's state in a word or two, tinted by how pressing it is: red is past, amber is near, the brand's quiet green is fine. */
export function StatusPill({ pill }: { pill: Pill }) {
  const { palette } = useTheme();
  const look =
    pill.tone === "ok"
      ? { background: palette.secondarySoft, color: palette.secondaryText }
      : { background: palette[pill.tone] + alpha.noticeTint, color: pill.tone === "error" ? palette.errorText : palette.warningText };
  return (
    <View style={{ flexShrink: 0, backgroundColor: look.background, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: offset.tuck }}>
      <Text style={[type.small, { color: look.color, fontFamily: font.semibold }]}>{pill.label}</Text>
    </View>
  );
}

/** The pill every chip paints inside its 44-point box: the compact height, the hairline, the brand's fill when chosen. */
function chipPill(palette: Palette, state: PressableStateCallbackType, selected: boolean): ViewStyle {
  return {
    height: controlSize.compact,
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + offset.tight,
    borderRadius: radius.full,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: selected ? palette.primary : palette.border + alpha.controlEdge,
    ...interactionSurface(palette, state, { base: selected ? palette.primary : palette.surface }),
  };
}

/** A chip that opens a choice under it rather than being one: the filter's name and its answer, with a chevron. */
export function DisclosureChip({ icon: Icon, label, expanded, onPress }: { icon: LucideIcon; label: string; expanded: boolean; onPress: () => void }) {
  const { palette } = useTheme();
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-expanded={expanded}
      accessibilityState={{ expanded }}
      onPress={onPress}
      style={{ minHeight: controlSize.minimumTarget, justifyContent: "center" }}
    >
      {(state) => (
        <View {...FOCUS_BOX} style={chipPill(palette, state, false)}>
          <Icon accessible={false} size={iconSize.compact} color={palette.accentText} strokeWidth={iconStroke.regular} />
          <Text style={[type.buttonCompact, { color: palette.text }]}>{label}</Text>
          <ChevronDown accessible={false} size={iconSize.compact} color={palette.textSecondary} strokeWidth={iconStroke.regular} />
        </View>
      )}
    </Press>
  );
}

/** A row of chips and disclosure chips, wrapping onto a second line rather than running off the edge (`docs/UI.md` section 9). */
export function ChipRow({ children, ...props }: ViewProps & { children: ReactNode }) {
  return (
    <View {...props} style={{ flexDirection: "row", flexWrap: "wrap", columnGap: spacing.sm, marginBottom: spacing.sm }}>
      {children}
    </View>
  );
}

/**
 * One answer of a few, as pills that wrap onto a second line rather than run
 * off the edge (`docs/UI.md` section 9). Each is a 44-point box with the
 * compact pill painted inside, as `IconButton`; the count follows its name.
 */
export function Chips<T extends string | number | null>({
  label,
  options,
  chosen,
  onChoose,
}: {
  label: string;
  options: readonly { id: T; name: string; count?: number }[];
  chosen: T;
  onChoose: (id: T) => void;
}) {
  const { palette } = useTheme();
  return (
    <ChipRow role="radiogroup" {...radioGroupKeys()} accessibilityLabel={label}>
      {options.map((option) => {
        const selected = chosen === option.id;
        const color = selected ? palette.onPrimary : palette.text;
        return (
          <Press
            key={String(option.id)}
            {...radioChoice({ label: tr.common.withDetail(option.name, option.count == null ? "" : String(option.count)), selected, onPress: () => onChoose(option.id) })}
            style={{ minHeight: controlSize.minimumTarget, justifyContent: "center" }}
          >
            {(state) => (
              <View {...FOCUS_BOX} style={chipPill(palette, state, selected)}>
                <Text style={[type.buttonCompact, { color }]}>{option.name}</Text>
                {option.count == null ? null : <Text style={[type.buttonCompact, { color: selected ? palette.onPrimary : palette.textSecondary }]}>{option.count}</Text>}
              </View>
            )}
          </Press>
        );
      })}
    </ChipRow>
  );
}

/** Two or three views of one screen on a single track, the chosen one raised: Geçmiş and Raporlar. */
export function Segmented<T extends string>({ label, options, chosen, onChoose }: { label: string; options: readonly { id: T; name: string }[]; chosen: T; onChoose: (id: T) => void }) {
  const { palette } = useTheme();
  return (
    <View
      role="radiogroup"
      {...radioGroupKeys()}
      accessibilityLabel={label}
      style={{ flexDirection: "row", gap: spacing.xs, padding: spacing.xs, borderRadius: radius.lg, borderCurve: "continuous", backgroundColor: palette.surfaceAlt, marginBottom: spacing.md }}
    >
      {options.map((option) => {
        const selected = chosen === option.id;
        return (
          <Press
            key={option.id}
            {...radioChoice({ label: option.name, selected, onPress: () => onChoose(option.id) })}
            style={(state) => ({
              flex: 1,
              minWidth: 0,
              minHeight: controlSize.minimumTarget,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: radius.md,
              borderCurve: "continuous",
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: selected ? palette.border + alpha.edge : "transparent",
              ...(selected ? themeShadow.toggleThumb(palette) : null),
              ...interactionSurface(palette, state, { base: selected ? palette.surface : undefined }),
            })}
          >
            <Text style={[type.body, { color: selected ? palette.textStrong : palette.textSecondary, fontFamily: font.semibold }]}>{option.name}</Text>
          </Press>
        );
      })}
    </View>
  );
}

/** Tiles in rows of as many as fit at this text size, each row's of one width and height; fewer than a row holds share it. */
export function TileGrid({ wanted, children }: { wanted: number; children: ReactNode[] }) {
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

/** What a tile of `TileGrid` shares: the bordered box, one width of the row, content centred. */
function tileBox(palette: Palette, state: PressableStateCallbackType, tint?: string): ViewStyle {
  return {
    flex: 1,
    flexBasis: 0,
    minWidth: 0,
    minHeight: controlSize.minimumTarget,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderCurve: "continuous",
    borderWidth: tint ? 0 : StyleSheet.hairlineWidth,
    borderColor: palette.border + alpha.edge,
    ...interactionSurface(palette, state, { base: tint ?? palette.surface }),
  };
}

/** A bordered tile with its icon over its label: a few actions of equal weight, side by side. */
export function ActionTile({ icon: Icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  const { palette } = useTheme();
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={(state) => ({ ...tileBox(palette, state), alignItems: "center", gap: spacing.sm })}
    >
      <Icon accessible={false} size={iconSize.tile} color={palette.accentText} strokeWidth={iconStroke.quiet} />
      <Text style={[type.small, { color: palette.accentText, fontFamily: font.medium, textAlign: "center" }]}>{label}</Text>
    </Press>
  );
}

/** A count over its name in the tint of its state, which opens the list it counts. */
export function CountTile({ count, label, tone, onPress }: { count: number; label: string; tone: "error" | "warning" | "neutral"; onPress: () => void }) {
  const { palette } = useTheme();
  const look =
    tone === "neutral"
      ? { background: palette.surfaceAlt, figure: palette.textStrong, name: palette.textSecondary }
      : { background: palette[tone] + alpha.noticeTint, figure: tone === "error" ? palette.errorText : palette.warningText, name: tone === "error" ? palette.errorText : palette.warningText };
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={tr.common.withDetail(label, String(count))}
      onPress={onPress}
      style={(state) => ({ ...tileBox(palette, state, look.background), gap: offset.tight })}
    >
      <Text style={[type.heading, { color: look.figure }]}>{count}</Text>
      <Text style={[type.small, { color: look.name }]}>{label}</Text>
    </Press>
  );
}

/** An empty section's card: one plain sentence, and the way to add what it lacks. */
export function AddPrompt({ text, label, onPress }: { text: string; label: string; onPress: () => void }) {
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Body muted>{text}</Body>
        </View>
        <Button label={label} icon={Plus} variant="secondary" size="sm" onPress={onPress} />
      </View>
    </Card>
  );
}

/** A small card that opens a screen — its mark, a name, a line — two to a row where a full row would be mostly empty. */
export function CompactCard({ icon, title, subtitle, onPress }: { icon: LucideIcon; title: string; subtitle: string; onPress: () => void }) {
  const { palette } = useTheme();
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={tr.common.withDetail(title, subtitle)}
      onPress={onPress}
      style={(state) => ({ ...cardEdge(palette), flex: 1, flexBasis: 0, minWidth: 0, flexDirection: "row", alignItems: "flex-start", gap: spacing.md, ...interactionSurface(palette, state, { base: palette.surface }) })}
    >
      <Mark icon={icon} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.body, { color: palette.textStrong, fontFamily: font.semibold }]}>{title}</Text>
        <Text style={[type.small, { color: palette.textSecondary, marginTop: offset.hair }]}>{subtitle}</Text>
      </View>
    </Press>
  );
}
