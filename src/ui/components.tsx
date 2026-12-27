/** The primitives every screen is built from: screens, cards, fields, rows, tiles, buttons and notices. */

import type { LucideIcon } from "lucide-react-native";
import ChevronDown from "lucide-react-native/icons/chevron-down";
import Plus from "lucide-react-native/icons/plus";
import type { ReactNode } from "react";
import { Text, View, type ViewProps } from "react-native";

import { tr } from "../i18n/tr";
import { Body, Button, Card, cardEdge, chipPill } from "../kit/ui/components";
import { FOCUS_BOX } from "../kit/ui/focus-ring";
import { pane } from "../kit/ui/glass";
import { useReduceTransparency } from "../kit/ui/glass-state";
import { interactionSurface } from "../kit/ui/interaction";
import { Press } from "../kit/ui/press";
import { chip, controlSize, iconSize, iconStroke, offset, radius, spacing, type, useTheme, weight } from "./theme";

export * from "../kit/ui/components";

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
      style={{ minHeight: chip.height, justifyContent: "center" }}
    >
      {(state) => (
        <View {...FOCUS_BOX} style={chipPill(palette, state, false)}>
          <Icon accessible={false} size={iconSize.compact} color={palette.accentText} strokeWidth={iconStroke.regular} />
          <Text style={[type.button, { color: palette.text }]}>{label}</Text>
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
export function CompactCard({ icon: Icon, title, subtitle, onPress }: { icon: LucideIcon; title: string; subtitle: string; onPress: () => void }) {
  const { palette, scheme } = useTheme();
  const glass = pane(scheme, "card", useReduceTransparency());
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={tr.common.withDetail(title, subtitle)}
      onPress={onPress}
      light
      lift
      style={(state) => ({ ...glass, ...cardEdge(scheme), flex: 1, flexBasis: 0, minWidth: 0, flexDirection: "row", alignItems: "flex-start", gap: spacing.md, ...interactionSurface(palette, state, { base: glass.backgroundColor as string }) })}
    >
      <View
        accessible={false}
        style={{ width: controlSize.compact, height: controlSize.compact, borderRadius: radius.sm, alignItems: "center", justifyContent: "center", backgroundColor: palette.primarySoft }}
      >
        <Icon accessible={false} size={iconSize.control} color={palette.accentText} strokeWidth={iconStroke.regular} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[type.body, { color: palette.textStrong, fontWeight: weight.semibold }]}>{title}</Text>
        <Text style={[type.small, { color: palette.textSecondary, marginTop: offset.hair }]}>{subtitle}</Text>
      </View>
    </Press>
  );
}
