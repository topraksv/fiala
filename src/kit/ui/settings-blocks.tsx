/**
 * What every member's settings page shows alike: the appearance choices (a theme, a colour family, the living
 * ground, the glass) and the sync card. The page around them is `settings-page.tsx`.
 */

import { type ReactNode, useState, useSyncExternalStore } from "react";
import { Text, View, type ViewInstance } from "react-native";
import { router } from "expo-router";
import Blend from "lucide-react-native/icons/blend";
import Check from "lucide-react-native/icons/check";
import CloudOff from "lucide-react-native/icons/cloud-off";
import CloudUpload from "lucide-react-native/icons/cloud-upload";
import Waves from "lucide-react-native/icons/waves";

import { useSession } from "../auth/session";
import { tr } from "../../i18n/tr";
import { syncNow } from "../../sync/engine";
import { useSyncStatus } from "../sync/status";
import { appearanceTile, borderWidth, circle, composite, density, ground, groundStrength, PALETTES, radius, spacing, type, useTheme, weight, type PaletteId, type ThemePreference } from "../../ui/theme";
import { Card, Divider } from "./components";
import { Button, radioChoice } from "./controls";
import { pane } from "./glass";
import { glassSwitch } from "./glass-state";
import { groundSwitch } from "./ground-state";
import { interactionSurface } from "./interaction";
import { radioGroupKeys } from "./keys";
import { useReducedMotion, useSystemReduceTransparency } from "./motion";
import { Press } from "./press";
import { ListRow, ToggleRow } from "./rows";
import { Body } from "./states";
import { setAppearance } from "./theme-transition";
import { showPending } from "./undo";

const THEMES: readonly [ThemePreference, string][] = [
  ["system", tr.settings.themeSystem],
  ["light", tr.settings.themeLight],
  ["dark", tr.settings.themeDark],
];

const FAMILIES = (Object.keys(PALETTES) as PaletteId[]).map((id) => [id, tr.settings[`palette${id[0]!.toUpperCase()}${id.slice(1)}` as `palette${Capitalize<PaletteId>}`]] as const);

type Scheme = keyof typeof ground.base;

/** The theme and the colour family, each drawn rather than described, and the two switches for what moves and what shows through. */
export function Appearance() {
  const { palette, scheme, paletteId, preference } = useTheme();
  const living = useSyncExternalStore(groundSwitch.subscribe, groundSwitch.get, groundSwitch.get);
  const glassDrawn = useSyncExternalStore(glassSwitch.subscribe, glassSwitch.get, glassSwitch.get);
  const systemFlat = useSystemReduceTransparency();
  const still = useReducedMotion();
  return (
    <Card>
      <Body style={{ marginBottom: spacing.sm }}>{tr.settings.theme}</Body>
      <Choices label={tr.settings.theme}>
        {THEMES.map(([value, label]) => (
          <Choice
            key={value}
            label={label}
            selected={preference === value}
            tick={PALETTES[paletteId][value === "system" ? "dark" : value]}
            onPress={(origin) => setAppearance({ theme: value }, palette.background, origin)}
          >
            {value === "system" ? <SplitScreen family={paletteId} /> : <MiniScreen family={paletteId} scheme={value} />}
          </Choice>
        ))}
      </Choices>
      <Body style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>{tr.settings.palette}</Body>
      <Choices label={tr.settings.palette}>
        {FAMILIES.map(([id, label]) => (
          <Choice
            key={id}
            label={label}
            selected={paletteId === id}
            tick={PALETTES[id][scheme]}
            dot
            onPress={(origin) => setAppearance({ palette: id }, palette.background, origin)}
          >
            <MiniScreen family={id} scheme={scheme} dot />
          </Choice>
        ))}
      </Choices>
      {/* Where the system already asks for stillness or solid panes a switch could not undo it, so it is not offered. */}
      <View style={{ marginTop: spacing.md }}>
        {still ? null : (
          <>
            <Divider flush />
            <ToggleRow icon={Waves} title={tr.settings.liveGround} subtitle={tr.settings.liveGroundHint} value={living} onValueChange={groundSwitch.set} />
          </>
        )}
        {systemFlat ? null : (
          <>
            <Divider flush />
            <ToggleRow
              icon={Blend}
              title={tr.settings.reduceTransparency}
              subtitle={tr.settings.reduceTransparencyHint}
              value={!glassDrawn}
              onValueChange={(reduce) => glassSwitch.set(!reduce)}
            />
          </>
        )}
      </View>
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
  // The bar follows the person off this page and says how the sync ended; a sync that only left records waiting
  // has still ended, and says so in the status's own word.
  const run = (id: string) =>
    syncNow(id).then(() => {
      if (useSyncStatus.getState().state === "error") throw new Error("sync");
    });
  const now = (id: string) =>
    showPending(tr.sync.syncing, run(id), {
      done: () => tr.sync[useSyncStatus.getState().state],
      failed: () => useSyncStatus.getState().error ?? tr.sync.errGeneric,
      retry: () => run(id),
    });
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
            onPress={() => userId && now(userId)}
          />
        }
      />
      {state === "error" ? (
        <Text accessibilityRole="alert" style={[type.small, { color: palette.errorText, marginTop: spacing.xs }]}>{error ?? tr.sync.errGeneric}</Text>
      ) : null}
      <Body muted style={{ ...type.small, marginTop: spacing.xs, marginBottom: density.list.cardPadding }}>{tr.settings.syncExplain}</Body>
      {state === "attention" ? (
        <ListRow icon={CloudOff} title={tr.sync.issues} subtitle={tr.sync.errQuarantined} chevron onPress={() => router.push("/sync-issues")} />
      ) : null}
    </Card>
  );
}

/** Three choices across at every width: each takes an even share, and a name too long for its share wraps. */
function Choices({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View role="radiogroup" {...radioGroupKeys()} accessibilityLabel={label} style={{ flexDirection: "row", gap: spacing.sm }}>
      {children}
    </View>
  );
}

const TILE = appearanceTile;

/**
 * One look as a small screen with its name under it. The chosen one wears the accent's ring and a tick on the
 * accent; `dot` shows that accent before it is chosen too, since it is what tells the palettes apart. `onPress`
 * hears the middle of that screen, from which a browser opens the new look: a key press has no point of its own.
 */
function Choice({ label, selected, tick, dot = false, onPress, children }: {
  label: string;
  selected: boolean;
  tick: { primary: string; onPrimary: string };
  dot?: boolean;
  onPress: (origin: { x: number; y: number } | undefined) => void;
  children: ReactNode;
}) {
  const { palette } = useTheme();
  const [screen, setScreen] = useState<ViewInstance | null>(null);
  const press = () => {
    const box = screen?.getBoundingClientRect();
    onPress(box && { x: box.left + box.width / 2, y: box.top + box.height / 2 });
  };
  return (
    <Press
      {...radioChoice({ label, selected, onPress: press })}
      style={(state) => ({ flex: 1, minWidth: 0, gap: spacing.xs, paddingBottom: spacing.xs, borderRadius: radius.md, ...interactionSurface(palette, state) })}
    >
      <View
        ref={setScreen}
        accessible={false}
        style={{
          height: TILE.height,
          overflow: "hidden",
          borderRadius: radius.md,
          borderCurve: "continuous",
          borderWidth: borderWidth.selected,
          borderColor: selected ? palette.primary : palette.controlBorder,
        }}
      >
        {children}
        {dot || selected ? (
          <View
            style={{
              position: "absolute",
              right: spacing.sm,
              top: spacing.sm,
              width: TILE.dot,
              height: TILE.dot,
              borderRadius: circle(TILE.dot),
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: tick.primary,
            }}
          >
            {selected ? <Check size={TILE.checkIcon} color={tick.onPrimary} strokeWidth={TILE.checkStroke} /> : null}
          </View>
        ) : null}
      </View>
      <Text style={[type.small, { color: selected ? palette.textStrong : palette.text, fontWeight: weight.semibold, textAlign: "center" }]}>{label}</Text>
    </Press>
  );
}

/** A palette's own ground in one scheme, a card on it, and a line of its accent. `dot` leaves the accent's corner free. */
function MiniScreen({ family, scheme, dot = false }: { family: PaletteId; scheme: Scheme; dot?: boolean }) {
  const look = PALETTES[family][scheme];
  // As much of each fold as the living ground shows (`ground.fold`, `ground.calm`), so the tile is the page it promises.
  const share = ground.fold[scheme] * groundStrength(ground.calm[scheme].live);
  const folds = PALETTES[family].ground[scheme].map((fold) => composite(ground.base[scheme][1], fold, share));
  const lines = [look.textStrong, look.textSecondary, look.primary];
  return (
    <View style={{ flex: 1, padding: spacing.sm, paddingRight: dot ? TILE.cardRight : spacing.sm, backgroundImage: `linear-gradient(to bottom right, ${folds.join(", ")})` }}>
      {/* The solid pane in either setting: this small, over a gradient this plain, the glass would show nothing. */}
      <View style={{ ...pane(scheme, "card", true), flex: 1, justifyContent: "center", padding: spacing.sm, gap: TILE.lineGap, borderRadius: radius.sm }}>
        {TILE.lines.map((line, i) => (
          <View key={line.width} style={{ width: line.width, height: line.height, borderRadius: line.radius, backgroundColor: lines[i] }} />
        ))}
      </View>
    </View>
  );
}

/** One screen cut down its middle, light on the left and dark on the right: what follows the system. */
function SplitScreen({ family }: { family: PaletteId }) {
  return (
    <View style={{ flex: 1, flexDirection: "row" }}>
      {(["light", "dark"] as const).map((scheme, half) => (
        <View key={scheme} style={{ flex: 1, overflow: "hidden" }}>
          <View style={{ position: "absolute", top: 0, bottom: 0, width: "200%", left: half ? "-100%" : 0 }}>
            <MiniScreen family={family} scheme={scheme} />
          </View>
        </View>
      ))}
    </View>
  );
}
