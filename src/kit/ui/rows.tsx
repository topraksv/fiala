/**
 * What a card holds in lines: a heading over its controls, a row that opens something, a row with a switch.
 * They sit on the card's glass and carry none of their own.
 */

import { createContext, useContext, type ReactNode } from "react";
import { Platform, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from "react-native";
import type { LucideIcon } from "lucide-react-native";
import ChevronRight from "lucide-react-native/icons/chevron-right";

import { alpha, composite, controlSize, iconSize, iconStroke, motion, offset, radius, spacing, type, useTheme, weight } from "../../ui/theme";
import { tr } from "../../i18n/tr";
import { CheckMark, Toggle } from "./controls";
import { alphaHex, interactionBleed, interactionSurface } from "./interaction";
import { isReducedMotion } from "./motion";
import { Press } from "./press";

export interface Status {
  tone: "error" | "warning" | "ok" | "primary" | "muted";
  label: string;
}

/**
 * A record's state in a word or two, tinted by how pressing it is: red is past, amber is near, green is fine; the
 * accent marks what is new or chosen, and grey says a fact. The one badge of every app. The tint is laid on the
 * solid surface: on glass, a hover's wash under it took red to 3.91:1.
 */
export function StatusPill({ tone, label, icon: Icon, testID }: Status & { icon?: LucideIcon; testID?: string }) {
  const { palette } = useTheme();
  const role = tone === "ok" ? "success" : tone;
  const [fill, ink] =
    role === "muted" ? [palette.surfaceAlt, palette.textSecondary]
    : role === "primary" ? [palette.primarySoft, palette.accentText]
    : [composite(palette.surface, palette[role], Number.parseInt(alpha.noticeTint, 16) / 255), palette[`${role}Text`]];
  return (
    // No `alignSelf`: a row centres it, and a column says where it stands.
    <View testID={testID} style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs, flexShrink: 0, maxWidth: "100%", backgroundColor: fill, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: offset.tuck }}>
      {Icon ? <Icon accessible={false} size={iconSize.compact} color={ink} strokeWidth={iconStroke.regular} /> : null}
      <Text style={[type.small, { color: ink, fontWeight: weight.semibold, flexShrink: 1 }]}>{label}</Text>
    </View>
  );
}

/** A card heading: its mark in a soft square, a name, and a line on what the card does, over the card's own controls. */
export function PanelHeader({ icon: Icon, title, description, right }: { icon: LucideIcon; title: string; description?: string; right?: ReactNode }) {
  const { palette } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: description ? "flex-start" : "center", gap: spacing.md, marginBottom: spacing.md }}>
      <View
        accessible={false}
        style={{
          width: controlSize.compact,
          height: controlSize.compact,
          borderRadius: radius.sm,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: palette.primarySoft,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: palette.primary + alpha.edge,
        }}
      >
        <Icon accessible={false} size={iconSize.control} color={palette.accentText} strokeWidth={iconStroke.regular} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text accessibilityRole="header" aria-level={2} style={[type.body, { color: palette.textStrong, fontWeight: weight.semibold }]}>
          {title}
        </Text>
        {description ? <Text style={[type.small, { color: palette.textSecondary, marginTop: offset.tight }]}>{description}</Text> : null}
      </View>
      {right}
    </View>
  );
}

const HOVER = motion.hoverLift;

function Arrow() {
  const { palette } = useTheme();
  return <ChevronRight accessible={false} size={iconSize.control} color={palette.textSecondary} strokeWidth={iconStroke.regular} />;
}

/** One part of a row under a pointer, on the browser's clock: `transform` and `opacity` alone. */
const hoverPart = (style: ViewStyle): ViewStyle =>
  ({
    ...style,
    transitionProperty: "transform, opacity",
    transitionDuration: `${HOVER.duration}ms, ${HOVER.fade}ms`,
    transitionTimingFunction: HOVER.ease,
  }) as unknown as ViewStyle;

/** What ends a row, sliding aside under a pointer for the chevron that arrives there where the row has room to make. */
function RowEnd({ makesRoom, hovered, children }: { makesRoom: boolean; hovered: boolean; children: ReactNode }) {
  if (!makesRoom) return <View>{children}</View>;
  return (
    <>
      {/* The margin is the part of the slide the gap does not cover, so a long name is never slid over. */}
      <View style={hoverPart({ marginLeft: HOVER.value - spacing.md, transform: [{ translateX: hovered ? -HOVER.value : 0 }] })}>{children}</View>
      <View style={hoverPart({ position: "absolute", right: 0, opacity: hovered ? 1 : 0, transform: [{ translateX: hovered ? 0 : -HOVER.chevron }] })}>
        <Arrow />
      </View>
    </>
  );
}

/** What a swipe to one side does: its mark and colour while the thumb pulls, and what it runs on release. */
export interface RowAction {
  icon: LucideIcon;
  tone: "secondary" | "primary" | "destructive";
  /** What a screen reader is offered in place of the swipe. */
  label: string;
  run: () => void;
}

/**
 * The sides of the `RowSwipe` a row sits in, so its press offers them to a
 * screen reader as well: a gesture is never the only way (`docs/UI.md`
 * section 21). Empty outside a swipe, and while a selection holds it still.
 */
export const SwipeSides = createContext<{ right?: RowAction; left?: RowAction }>({});

/**
 * A row's press besides the tap: long press on a phone and right-click on the
 * web both choose it, with the browser's menu kept out of it, and a phone's
 * screen reader is offered its swipes and "Seç". react-native-web drops the
 * actions, so on the web each side needs a control of its own.
 */
export function useRowPress(onLongPress: (() => void) | undefined): object {
  const { right, left } = useContext(SwipeSides);
  const actions = [
    right ? { name: "swipeRight", label: right.label, run: right.run } : null,
    left ? { name: "swipeLeft", label: left.label, run: left.run } : null,
    onLongPress ? { name: "select", label: tr.selection.select, run: onLongPress } : null,
  ].filter((action) => action != null);
  return {
    onLongPress,
    ...(onLongPress && Platform.OS === "web"
      ? { onContextMenu: (event: { preventDefault: () => void }) => { event.preventDefault(); onLongPress(); } }
      : null),
    ...(actions.length
      ? {
          accessibilityActions: actions.map(({ name, label }) => ({ name, label })),
          onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) =>
            actions.find((action) => action.name === event.nativeEvent.actionName)?.run(),
        }
      : null),
  };
}

/** The web hears a pressed button; a phone has no such state and says selected. */
const rowSelected = (selected: boolean | undefined) => (Platform.OS === "web" ? { "aria-pressed": selected } : { accessibilityState: { selected } });

interface ListRowProps {
  icon?: LucideIcon;
  iconColor?: string;
  /** Drawn where the icon is, for a row whose mark is not an icon: a person's. */
  leading?: ReactNode;
  title: string;
  subtitle?: string;
  /** What state the row's record is in, before the chevron: part of what a screen reader hears. */
  pill?: Status | null;
  /** What the row comes to, where a pill would be: an amount. `says` is how a screen reader hears it. */
  value?: ReactNode;
  says?: string;
  /** Under the row, in the text's column: a stock bar, which keeps its own air so that none shows where it draws nothing. */
  footer?: ReactNode;
  right?: ReactNode;
  chevron?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Defined while a selection is under way: the chevron gives way to the circle that says whether this row is in it. */
  selected?: boolean;
}

/** What a line sits in: a card lends its rows their hairlines, and a header inside one, or in a sheet, starts at its padding. */
export const InCard = createContext<"rows" | "padded" | null>(null);

/** Beside a long name a pill leaves enlarged text a column narrower than its words. */
const usePillUnder = Platform.OS === "web" ? () => false : () => useWindowDimensions().fontScale > 1.5;

/** The row's state, at its end or under its text. */
const statusOf = (pill: ListRowProps["pill"], under: boolean): ReactNode =>
  pill ? <View style={under ? { alignItems: "flex-start", marginTop: spacing.xs } : null}><StatusPill {...pill} /></View> : null;

/**
 * A mark, a name, one line under it, and what it does at the trailing edge — a chevron to open, a switch, a button.
 * Inside a `rows` card the pressed fill bleeds to the card's sides. Under a pointer the row rises over a wash of
 * the accent, and a row whose value ends it makes room there for a chevron.
 */
export function ListRow(props: ListRowProps) {
  const { palette } = useTheme();
  const row = <Row {...props} />;
  if (useContext(InCard) !== "rows") return row;
  // Above the row, and out of the card on the first, which clips it: a row that draws nothing leaves no stray line.
  return (
    <View>
      <View style={{ position: "absolute", top: -StyleSheet.hairlineWidth, left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: palette.border, pointerEvents: "none" }} />
      {row}
    </View>
  );
}

function Row({
  icon: Icon,
  iconColor,
  leading,
  title,
  subtitle,
  pill,
  value,
  says,
  footer,
  right,
  chevron,
  onPress,
  onLongPress,
  selected,
}: ListRowProps) {
  const { palette } = useTheme();
  const press = useRowPress(onLongPress);
  // A row that opens something holds its own control beside it, not inside:
  // inside, a screen reader reads the row as one button and never reaches it,
  // and the web nests a button in a button.
  const beside = onPress != null && right != null;
  // A phone has no pointer to answer, and where motion is reduced nothing travels.
  const moves = Platform.OS === "web" && onPress != null && !isReducedMotion();
  const under = usePillUnder();
  const status = statusOf(pill, under);
  const end = under ? value : (status ?? value);
  // A chevron or a circle at rest already ends the row: nothing arrives there.
  const makesRoom = moves && end != null && !chevron && selected === undefined;
  const footerInset = Icon || leading ? controlSize.compact + spacing.md : 0;
  const content = (hovered: boolean) => (
    <View style={{ paddingVertical: spacing.md - offset.tight }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
        {Icon ? (
          <View accessible={false} style={{ width: controlSize.compact, height: controlSize.compact, borderRadius: radius.md, alignItems: "center", justifyContent: "center", backgroundColor: palette.surfaceAlt }}>
            <Icon accessible={false} size={iconSize.control} color={iconColor ?? palette.textSecondary} strokeWidth={iconStroke.regular} />
          </View>
        ) : (
          leading
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[type.body, { color: palette.text, fontWeight: weight.medium }]}>{title}</Text>
          {subtitle ? <Text style={[type.small, { color: palette.textSecondary, marginTop: offset.hair }]}>{subtitle}</Text> : null}
          {under && status}
        </View>
        {end ? <RowEnd makesRoom={makesRoom} hovered={hovered}>{end}</RowEnd> : null}
        {beside ? null : right}
        {selected !== undefined ? <CheckMark checked={selected} /> : chevron && <Arrow />}
      </View>
      {footer ? <View style={{ marginLeft: footerInset }}>{footer}</View> : null}
    </View>
  );
  if (!onPress) return content(false);
  const row = (
    <Press
      lift
      accessibilityRole="button"
      accessibilityLabel={tr.common.withDetail(title, tr.common.joined(subtitle, pill?.label ?? says))}
      {...rowSelected(selected)}
      onPress={onPress}
      {...press}
      style={(state) => ({
        ...interactionBleed(),
        borderRadius: radius.sm,
        // The wash below is the hover's one fill: the neutral one would darken it a second time.
        ...interactionSurface(palette, moves ? { ...state, hovered: false } : state, { base: selected ? palette.primary + alpha.selectedTint : undefined }),
      })}
    >
      {({ hovered }) => (
        <>
          {moves ? (
            <View
              style={[
                StyleSheet.absoluteFill,
                hoverPart({ borderRadius: radius.sm, backgroundColor: palette.primary + alphaHex(HOVER.tint), opacity: hovered ? 1 : 0, pointerEvents: "none" }),
              ]}
            />
          ) : null}
          {content(hovered)}
        </>
      )}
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
