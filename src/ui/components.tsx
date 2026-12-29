/** The primitives every screen is built from: screens, cards, fields, rows, tiles, buttons and notices. */

import type { LucideIcon } from "lucide-react-native";
import Plus from "lucide-react-native/icons/plus";
import type { ComponentProps, ReactNode } from "react";
import { Text, useWindowDimensions, View } from "react-native";

import { tr } from "../i18n/tr";
import { Body, Button, Card, cardEdge, IconButton, ListRow } from "../kit/ui/components";
import { pane } from "../kit/ui/glass";
import { useReduceTransparency } from "../kit/ui/glass-state";
import { interactionSurface } from "../kit/ui/interaction";
import { RowMotion } from "../kit/ui/layout-motion";
import { Press } from "../kit/ui/press";
import type { RowAction } from "../kit/ui/rows";
import { RowSwipe } from "../kit/ui/row-swipe";
import { controlSize, density, iconSize, iconStroke, offset, pillButton, radius, spacing, type, useTheme, weight } from "./theme";

export * from "../kit/ui/components";

/** What a screen is for, under its title, as the kit's own pages say it. */
export function Intro({ children }: { children: string }) {
  return <Body muted style={{ marginBottom: spacing.md }}>{children}</Body>;
}

/** A quiet act standing on the ground: its words, not its unseen pill, start where a section's name does. */
export function QuietButton({ gap, ...button }: { gap?: number } & Omit<ComponentProps<typeof Button>, "variant" | "size">) {
  return (
    <View style={{ alignItems: "flex-start", marginLeft: density.list.cardPadding - pillButton.padX, marginBottom: gap }}>
      <Button {...button} variant="ghost" size="sm" />
    </View>
  );
}

/** A form's fields that belong together, on one pane: bare on the ground their edges and labels would not read. */
export function FieldCard({ children }: { children: ReactNode }) {
  return (
    <Card>
      <View style={{ gap: spacing.md }}>{children}</View>
    </Card>
  );
}

/**
 * A record of a list that one act takes off it: a rightward swipe, and the same act on its button. Without `finish`,
 * for whoever only reads it, neither is there. Its parent spaces the cards, so the ones left glide into the gap.
 */
export function FinishCard({ finish, ...row }: Omit<ComponentProps<typeof ListRow>, "right"> & { finish?: Omit<RowAction, "tone"> & { /** Words beside the button's mark: the button then stands under the row's lines, which keep the width. */ text?: string } }) {
  return (
    <RowMotion>
      <RowSwipe right={finish ? { ...finish, tone: "secondary" } : undefined}>
        <Card rows style={{ marginBottom: 0 }}>
          {finish?.text ? (
            <ListRow {...row} footer={<View style={{ marginTop: spacing.sm, marginBottom: offset.tight }}><Button icon={finish.icon} label={finish.text} accessibilityLabel={finish.label} variant="secondary" size="sm" onPress={finish.run} /></View>} />
          ) : (
            <ListRow {...row} right={finish ? <IconButton icon={finish.icon} label={finish.label} tone="primary" onPress={finish.run} /> : undefined} />
          )}
        </Card>
      </RowSwipe>
    </RowMotion>
  );
}

/** An empty section's card: one plain sentence, and the way to add what it lacks. */
export function AddPrompt({ text, label, onPress }: { text: string; label: string; onPress: () => void }) {
  return (
    <Card>
      {/* A long button on a narrow phone goes under the sentence, or the sentence is left a column of single words. */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.md }}>
        <View style={{ flexGrow: 1000, flexBasis: 160, minWidth: 0 }}>
          <Body muted>{text}</Body>
        </View>
        <View style={{ flexGrow: 1 }}>
          <Button label={label} icon={Plus} variant="secondary" size="sm" onPress={onPress} />
        </View>
      </View>
    </Card>
  );
}

/** A small card that opens a screen — its mark, a name, a line — two to a row where a full row would be mostly empty, one where the text is enlarged. */
export function CompactCard({ icon: Icon, title, subtitle, onPress }: { icon: LucideIcon; title: string; subtitle: string; onPress: () => void }) {
  const { palette, scheme } = useTheme();
  const glass = pane(scheme, "card", useReduceTransparency());
  const { fontScale } = useWindowDimensions();
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={tr.common.withDetail(title, subtitle)}
      onPress={onPress}
      light
      lift
      style={(state) => ({ ...glass, ...cardEdge(scheme), flex: 1, flexBasis: 130 * fontScale, minWidth: 0, flexDirection: "row", alignItems: "flex-start", gap: spacing.md, ...interactionSurface(palette, state, { base: glass.backgroundColor as string }) })}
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
