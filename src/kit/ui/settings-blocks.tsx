/**
 * What every member's settings page shows alike: the appearance choices (a
 * theme, a colour family) and the sync card. The page around them, and what
 * else it holds, is the app's.
 */

import type { ReactNode } from "react";
import { Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import Check from "lucide-react-native/icons/check";
import CloudOff from "lucide-react-native/icons/cloud-off";
import CloudUpload from "lucide-react-native/icons/cloud-upload";
import Monitor from "lucide-react-native/icons/monitor";
import Moon from "lucide-react-native/icons/moon";
import Sun from "lucide-react-native/icons/sun";

import { useSession } from "../auth/session";
import { tr } from "../../i18n/tr";
import { syncNow } from "../../sync/engine";
import { useSyncStatus } from "../sync/status";
import { Body, Button, Card, ChoiceTile, ListRow, screenGutter } from "../../ui/components";
import { radioGroupKeys } from "./keys";
import { shouldPairTiles } from "./responsive";
import { alpha, appearanceTile, borderWidth, circle, density, PALETTES, radius, spacing, type, useTheme, type Palette, type PaletteId, type ThemePreference } from "../../ui/theme";
import { setAppearance } from "./theme-transition";

const THEMES: readonly [ThemePreference, string][] = [
  ["system", tr.settings.themeSystem],
  ["light", tr.settings.themeLight],
  ["dark", tr.settings.themeDark],
];

const FAMILIES: readonly [PaletteId, string, string][] = [
  ["clay", tr.settings.paletteClay, tr.settings.paletteClayDesc],
  ["ocean", tr.settings.paletteOcean, tr.settings.paletteOceanDesc],
  ["forest", tr.settings.paletteForest, tr.settings.paletteForestDesc],
];

/** The theme and the colour family, as two radio groups in one card; `children` follow them in it. */
export function Appearance({ children }: { children?: ReactNode }) {
  const { palette, scheme, paletteId, preference } = useTheme();
  const { width } = useWindowDimensions();
  // The tiles share the page's width less its gutters.
  const stacked = !shouldPairTiles(width - 2 * screenGutter(width));
  return (
    <Card>
      <Body style={{ marginBottom: spacing.sm }}>{tr.settings.theme}</Body>
      <View role="radiogroup" {...radioGroupKeys()} accessibilityLabel={tr.settings.theme} style={{ flexDirection: "row", gap: spacing.sm, marginBottom: spacing.lg }}>
        {THEMES.map(([value, label]) => (
          <ThemeChoice
            key={value}
            value={value}
            label={label}
            selected={preference === value}
            light={PALETTES[paletteId].light}
            dark={PALETTES[paletteId].dark}
            onPress={() => setAppearance({ theme: value }, palette.background)}
          />
        ))}
      </View>
      <Body style={{ marginBottom: spacing.sm }}>{tr.settings.palette}</Body>
      <View role="radiogroup" {...radioGroupKeys()} accessibilityLabel={tr.settings.palette} style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
        {FAMILIES.map(([id, label, description]) => (
          <PaletteChoice
            key={id}
            label={label}
            description={description}
            swatch={PALETTES[id][scheme]}
            selected={paletteId === id}
            stacked={stacked}
            onPress={() => setAppearance({ palette: id }, palette.background)}
          />
        ))}
      </View>
      {children}
    </Card>
  );
}

/** Sync: its state, when it last finished, a button to run it; what the server refused
 *  opens on its own screen, since nothing is lost and nothing is urgent. */
export function SyncCard() {
  const { palette } = useTheme();
  const userId = useSession((s) => s.userId);
  const { state, lastSyncAt, error } = useSyncStatus();
  // Idle before a first sync has finished is not "synced": a fresh sign-in or
  // an offline device would read green for a copy that never left it.
  const never = state === "idle" && !lastSyncAt;
  const tone = never ? palette.textSecondary : state === "idle" ? palette.success : state === "error" ? palette.error : palette.warning;
  const said = never ? tr.sync.never : tr.sync[state];
  return (
    <Card rows>
      <ListRow
        icon={CloudUpload}
        iconColor={tone}
        title={tr.sync.title}
        subtitle={lastSyncAt ? tr.common.joined(said, tr.sync.lastSync(lastSyncAt)) : said}
        right={
          <Button
            label={tr.sync.now}
            variant="secondary"
            size="sm"
            loading={state === "syncing"}
            disabled={!userId || state === "syncing"}
            onPress={() => userId && void syncNow(userId)}
          />
        }
      />
      {state === "error" ? (
        <Text accessibilityRole="alert" style={[type.small, { color: palette.errorText, marginTop: spacing.xs }]}>{error ?? tr.sync.errGeneric}</Text>
      ) : null}
      <Body muted style={{ fontSize: type.small.fontSize, marginTop: spacing.xs, marginBottom: density.list.cardPadding }}>{tr.settings.syncExplain}</Body>
      {state === "attention" ? (
        <ListRow icon={CloudOff} title={tr.sync.issues} subtitle={tr.sync.errQuarantined} chevron onPress={() => router.push("/sync-issues")} />
      ) : null}
    </Card>
  );
}

/** A window split in its own light and dark grounds, with the mode's mark over it. */
function ThemeChoice({ value, label, selected, light, dark, onPress }: {
  value: ThemePreference;
  label: string;
  selected: boolean;
  light: Palette;
  dark: Palette;
  onPress: () => void;
}) {
  const Icon = value === "light" ? Sun : value === "dark" ? Moon : Monitor;
  const tile = appearanceTile.theme;
  return (
    <ChoiceTile label={label} selected={selected} onPress={onPress} minHeight={tile.minHeight}>
      <View
        accessible={false}
        style={{
          width: tile.swatch.width,
          height: tile.swatch.height,
          overflow: "hidden",
          flexDirection: "row",
          borderRadius: radius.sm,
          borderWidth: borderWidth.outline,
          borderColor: selected ? light.primary : light.border + alpha.edge,
        }}
      >
        <View style={{ flex: 1, backgroundColor: value === "dark" ? dark.background : light.background }} />
        {value === "system" ? <View style={{ flex: 1, backgroundColor: dark.background }} /> : null}
        <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" }}>
          <Icon size={tile.icon} color={value === "dark" ? dark.textStrong : light.textStrong} />
        </View>
      </View>
    </ChoiceTile>
  );
}

/** A miniature of the palette's own page: a card on its ground, its accent, its status pair. */
function PaletteChoice({ label, description, swatch, selected, stacked, onPress }: {
  label: string;
  description: string;
  swatch: Palette;
  selected: boolean;
  stacked: boolean;
  onPress: () => void;
}) {
  const tile = appearanceTile.palette;
  const lineColours = [swatch.textStrong, swatch.border, swatch.surfaceStrong];
  return (
    <ChoiceTile
      label={label}
      description={description}
      selected={selected}
      onPress={onPress}
      layout={stacked ? "row" : "stack"}
      basis={stacked ? "100%" : undefined}
      minHeight={stacked ? tile.minHeight : tile.wideMinHeight}
      surface={swatch}
    >
      <View
        accessible={false}
        style={{
          width: stacked ? tile.swatch.width : "100%",
          height: stacked ? tile.swatch.height : tile.swatch.wideHeight,
          flexShrink: 0,
          overflow: "hidden",
          borderRadius: radius.md,
          borderWidth: borderWidth.outline,
          borderColor: swatch.border + alpha.edge,
          backgroundColor: swatch.background,
        }}
      >
        <View
          style={{
            position: "absolute",
            left: spacing.sm,
            top: spacing.sm,
            right: stacked ? tile.cardRight : tile.wideCardRight,
            bottom: spacing.sm,
            padding: spacing.sm,
            gap: tile.lineGap,
            borderRadius: radius.sm,
            backgroundColor: swatch.surface,
          }}
        >
          {tile.lines.map((line, i) => (
            <View key={line.width} style={{ width: line.width, height: line.height, borderRadius: line.radius, backgroundColor: lineColours[i] }} />
          ))}
        </View>
        <View style={{ position: "absolute", right: spacing.sm, top: spacing.sm, width: tile.dot, height: tile.dot, borderRadius: circle(tile.dot), backgroundColor: swatch.primary }} />
        <View style={{ position: "absolute", right: spacing.sm, bottom: spacing.sm, flexDirection: "row", gap: tile.pipGap }}>
          <View style={{ width: tile.pip, height: tile.pip, borderRadius: circle(tile.pip), backgroundColor: swatch.success }} />
          <View style={{ width: tile.pip, height: tile.pip, borderRadius: circle(tile.pip), backgroundColor: swatch.error }} />
        </View>
        {selected ? (
          <View
            style={{
              position: "absolute",
              right: spacing.sm + (tile.dot - tile.check) / 2,
              top: spacing.sm + (tile.dot - tile.check) / 2,
              width: tile.check,
              height: tile.check,
              borderRadius: circle(tile.check),
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: swatch.primary,
            }}
          >
            <Check size={tile.checkIcon} color={swatch.onPrimary} strokeWidth={tile.checkStroke} />
          </View>
        ) : null}
      </View>
    </ChoiceTile>
  );
}
