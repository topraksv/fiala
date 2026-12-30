import { useCallback, useEffect, useState } from "react";
import { Animated, AppState, Platform, View, useColorScheme } from "react-native";
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider } from "expo-router";
import Head from "expo-router/head";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import * as SystemUI from "expo-system-ui";
import DatabaseZap from "lucide-react-native/icons/database-zap";

import { useSession } from "../kit/auth/session";
import { takeDatabaseRebuilt } from "../kit/db/client";
import { migrateDb } from "../kit/db/migrate";
import { tr } from "../i18n/tr";
import { APPEARANCE_KEYS, kv } from "../kit/services/kv";
import { useAccountFrozen } from "../data/hooks";
import { scheduleSync, syncNow } from "../sync/engine";
import { followShared, startLive, stopLive } from "../kit/sync/live";
import { realtimeAccess } from "../kit/sync/supabase";
import { heldInvite, holdInvite, inviteFromPage } from "../sync/sharing";
import { Button, EmptyState } from "../ui/components";
import { appError, OverlaySlot, SetBack } from "../kit/ui/dialog";
import { FOCUS_PROPERTY } from "../kit/ui/focus-ring";
import { glassSwitch } from "../kit/ui/glass-state";
import { Ground } from "../kit/ui/ground";
import { groundSwitch } from "../kit/ui/ground-state";
import { KeyboardSafeRoot } from "../kit/ui/keyboard-safe";
import { useDatabaseHandoff } from "../kit/ui/database-handoff";
import { firstScreen, Launch, useMarkDrawn } from "../kit/ui/launch";
import { DEFAULT_PALETTE_ID, isThemePreference, PALETTES, resolvePaletteId, ThemeContext, useTheme } from "../ui/theme";
import { subscribeAppearance, ThemeDissolve, type Appearance } from "../kit/ui/theme-transition";
import { ErrorBoundary } from "../kit/ui/error-boundary";
import { SharedLayer } from "../kit/ui/shared-layer";
import { FrozenGate, OperationWait } from "../kit/ui/operation-wait";
import { LockScreen, RootFrame, SIGNED_IN_ROUTES, SignedInHosts, useDeviceLock, useNavigationAcrossLock, useSharedIds } from "../parts/root-parts";
import { clearUndo, UndoSnackbar } from "../kit/ui/undo";

const WEB = Platform.OS === "web" && typeof location !== "undefined";

/**
 * A web invitation opened signed out: signing in sends the page to the tabs
 * and the fragment with it, so the token is held here, once, and the
 * invitation reopened after.
 */
const invitedTo = WEB ? inviteFromPage(location) : null;
if (invitedTo) void holdInvite(invitedTo);

// At module load, as the package asks: from inside a component it can come
// after the splash has already gone. `Launch` hides it.
SplashScreen.preventAutoHideAsync().catch(() => {});

/** Every screen reads the database, so none draws until it is migrated; a failure gets its own screen.
 *  "retrying" keeps that screen up with its button busy rather than dropping to plain ground. */
function useDatabase() {
  const [database, setDatabase] = useState<"opening" | "ready" | "failed" | "retrying">("opening");
  const [openAttempt, setOpenAttempt] = useState(0);
  const { heldElsewhere } = useDatabaseHandoff(database === "ready", database === "failed");

  useEffect(() => {
    let cancelled = false;
    migrateDb().then(
      () => {
        if (cancelled) return;
        setDatabase("ready");
        void takeDatabaseRebuilt().then((rebuilt) => {
          if (rebuilt) void appError(tr.errors.databaseRebuilt);
        });
      },
      () => !cancelled && setDatabase("failed"),
    );
    return () => {
      cancelled = true;
    };
  }, [openAttempt]);

  const retry = useCallback(() => {
    setDatabase("retrying");
    setOpenAttempt((n) => n + 1);
  }, []);
  return { database, failed: database === "failed" || database === "retrying", heldElsewhere, retry };
}

export default function RootLayout() {
  const systemScheme = useColorScheme();
  const [appearance, setAppearanceState] = useState<Appearance | null>(null);
  const { database, failed, heldElsewhere, retry } = useDatabase();
  // The first real screen — the routes, or a failure's own — has drawn.
  const [settled, setSettled] = useState(false);
  const settle = useCallback(() => setSettled(true), []);

  useEffect(() => {
    const unsubscribe = subscribeAppearance((next) => setAppearanceState((current) => current && { ...current, ...next }));
    // The two switches are waited for with the theme: the first frame then draws the ground and the glass as chosen.
    Promise.all([kv.get(APPEARANCE_KEYS.theme), kv.get(APPEARANCE_KEYS.palette), groundSwitch.ready, glassSwitch.ready])
      .catch(() => [null, null] as const)
      .then(([theme, palette]) => {
        setAppearanceState({ theme: isThemePreference(theme) ? theme : "system", palette: resolvePaletteId(palette, DEFAULT_PALETTE_ID) });
      });
    return unsubscribe;
  }, []);

  const preference = appearance?.theme ?? "system";
  const paletteId = appearance?.palette ?? DEFAULT_PALETTE_ID;
  const scheme = preference === "system" ? (systemScheme === "dark" ? "dark" : "light") : preference;
  const theme = { palette: PALETTES[paletteId][scheme], scheme, paletteId, preference };

  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    document.documentElement.style.colorScheme = scheme;
    // The shell painted the theme the page opened in (`paint-ground.ts`); a browser shows it past the page's ends.
    document.documentElement.style.background = theme.palette.background;
    document.documentElement.style.setProperty(FOCUS_PROPERTY, theme.palette.focus);
    // A browser takes the first `theme-color` whose media matches, so the shell's two are
    // overwritten and lose their media rather than a third being added.
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute("content", theme.palette.background);
      meta.removeAttribute("media");
    });
  }, [scheme, theme.palette.focus, theme.palette.background]);

  // The root view shows wherever no screen is drawn and is the system's white unset.
  // Expo Go repaints it white on each foreground; store builds do not.
  useEffect(() => {
    if (Platform.OS === "web") return;
    void SystemUI.setBackgroundColorAsync(theme.palette.background).catch(() => {});
  }, [theme.palette.background]);

  const ready = appearance != null && database !== "opening";
  // Both branches keep `Launch` in one place, so becoming ready does not
  // remount it and restart the draw.
  return (
    <ThemeContext.Provider value={theme}>
      <WebTitle />
      {ready ? (
        <RootFrame>
          {/* The ground lies outside `KeyboardSafeRoot`, which on a phone is an animated view: Skia's canvas
              must have no animated ancestor (`ground.native.tsx`). Its colour is what shows should the ground not draw. */}
          <View collapsable={false} style={{ flex: 1, backgroundColor: theme.palette.background }}>
            <Ground />
            <KeyboardSafeRoot>
              <Animated.View nativeID="first" style={firstScreen}>
                {failed ? (
                  <BootFailure
                    retrying={database === "retrying"}
                    heldElsewhere={heldElsewhere}
                    onShown={settle}
                    onRetry={retry}
                  />
                ) : (
                  <ErrorBoundary onShown={settle}>
                    <Routes background={theme.palette.background} onSettled={settle} />
                  </ErrorBoundary>
                )}
                <StatusBar style={scheme === "dark" ? "light" : "dark"} />
                <UndoSnackbar />
                <SharedLayer />
                <OverlaySlot />
              </Animated.View>
            </KeyboardSafeRoot>
            <ThemeDissolve />
          </View>
        </RootFrame>
      ) : (
        // The web document already wears the stored ground (`+html.tsx`); a colour here would differ
        // between static and first client render, which hydration never repairs.
        <View style={{ flex: 1, backgroundColor: Platform.OS === "web" ? undefined : theme.palette.background }} />
      )}
      {/* Shown once the stored palette is known, so neither ground nor mark changes colour mid-draw. */}
      <Launch shown={appearance != null} ready={settled} />
    </ThemeContext.Provider>
  );
}

/** On the web a failed open breaks wa-sqlite's VFS for this document, so retry reloads; native re-opens the file.
 *  While another tab holds the database there is no button: this tab opens when that one closes. */
function BootFailure({ retrying, heldElsewhere, onShown, onRetry }: { retrying: boolean; heldElsewhere: boolean; onShown: () => void; onRetry: () => void }) {
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="assertive" style={{ flex: 1 }} onLayout={onShown}>
      <EmptyState
        icon={DatabaseZap}
        title={tr.errors.bootFailedTitle}
        hint={heldElsewhere ? tr.errors.bootHeldElsewhere : tr.errors.bootFailedHint}
        action={
          heldElsewhere ? undefined : (
            <Button
              label={tr.common.retry}
              loading={retrying}
              onPress={() => (WEB ? location.reload() : onRetry())}
            />
          )
        }
      />
    </View>
  );
}

/**
 * Expo Router's head writes a <title> ahead of the shell's and the browser shows the first.
 * Rendered ready or not: the static export renders the layout before it is ready.
 */
function WebTitle() {
  if (Platform.OS !== "web") return null;
  return (
    <Head>
      <title>{tr.meta.title}</title>
    </Head>
  );
}

/** The account decides the routes. Expo Router's guard rather than a redirect,
 *  which throws when it runs before the navigator mounts. */
function Routes({ background, onSettled }: { background: string; onSettled: () => void }) {
  const ready = useSession((s) => s.ready);
  const userId = useSession((s) => s.userId);
  const operation = useSession((s) => s.operation);
  const signedIn = userId != null;
  const frozen = useAccountFrozen(signedIn);
  // A lock this device keeps, the app's own (`root-parts`); null while it is not yet known.
  const { locked: lockedHere, unlock } = useDeviceLock(ready, userId);
  // The device that freezes signs out; its own freezing is not a lock.
  const locked = frozen === true && operation !== "freeze";
  // The first screen waits for the launch mark to finish drawing; so does anything that navigates in it.
  const drawn = useMarkDrawn();
  useNavigationAcrossLock(lockedHere, drawn && lockedHere === false && !locked, userId);
  const settled = ready && !(signedIn && frozen == null) && lockedHere != null;
  const shown = settled && drawn;
  useEffect(() => {
    // A launch that cannot decide opens on sign-in rather than on nothing.
    useSession.getState().bootstrap().catch(() => useSession.setState({ ready: true }));
  }, []);
  // An undo offered to one account must not run against the next one's data.
  useEffect(() => clearUndo(), [userId]);
  useEffect(() => {
    // Only into the routes: a push with no navigator throws, and the token is already taken.
    if (!signedIn || !WEB || !shown || locked || lockedHere) return;
    void heldInvite({ take: true }).then((token) => {
      // Signed in already, the invitation page opened with its own fragment.
      if (token && !/\/invite\/?$/.test(location.pathname)) router.push({ pathname: "/invite", params: { token } });
    });
  }, [signedIn, shown, locked, lockedHere]);
  // The launch screen stays over this gap, so it never shows as a blank frame.
  useEffect(() => {
    if (shown) onSettled();
  }, [shown, onSettled]);
  if (!settled) return null;
  return (
    <>
      {drawn && <Screens lockedHere={lockedHere} locked={locked} unlock={unlock} signedIn={signedIn} background={background} />}
      {/* Kept while locked: the reopening may come from another device. */}
      {signedIn ? (
        <>
          <SyncRunner userId={userId} />
          <LiveRunner userId={userId} />
          <SignedInHosts userId={userId} open={!(locked || lockedHere || !drawn)} />
        </>
      ) : null}
      {operation ? <OperationWait operation={operation} /> : null}
    </>
  );
}

// The ground at the root shows through the navigators. React Navigation fills every container it draws with
// its theme's `background`, so the theme's is cleared for every navigator below, not screen by screen.
const CLEAR = { backgroundColor: "transparent" } as const;
const NAVIGATION = {
  light: { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: "transparent" } },
  dark: { ...DarkTheme, colors: { ...DarkTheme.colors, background: "transparent" } },
};

/** The first screen: the device lock, the frozen account's gate, or the routes, in a boundary of their own: the root's would
 *  take the lock, sync and an undo on offer away with a screen that throws. */
function Screens({ lockedHere, locked, unlock, signedIn, background }: { lockedHere: boolean | null; locked: boolean; unlock: () => Promise<unknown> | void; signedIn: boolean; background: string }) {
  const { scheme } = useTheme();
  return lockedHere ? (
    <LockScreen unlock={unlock} background={background} />
  ) : locked ? (
    <FrozenGate />
  ) : (
    <ErrorBoundary>
      <ThemeProvider value={NAVIGATION[scheme]}>
        <SetBack>
          <Stack screenOptions={{ headerShown: false, contentStyle: CLEAR }}>
            <Stack.Protected guard={signedIn}>
              {SIGNED_IN_ROUTES.map((name) => (
                <Stack.Screen key={name} name={name} />
              ))}
            </Stack.Protected>
            <Stack.Protected guard={!signedIn}>
              <Stack.Screen name="(auth)/sign-in" />
            </Stack.Protected>
            <Stack.Screen name="privacy" />
            {/* Signed out too: sign-in sends a failure here. */}
            <Stack.Screen name="feedback" />
          </Stack>
        </SetBack>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

/** How often an open app looks for the other phone's changes. */
const SYNC_POLL_MS = 30_000;

/** When to sync (a write schedules its own): on opening, on coming to the front, and every half
 *  minute in front, since the other phone's changes arrive unannounced. */
function SyncRunner({ userId }: { userId: string }) {
  useEffect(() => {
    const sync = () => void syncNow(userId);
    sync();
    const subscription = AppState.addEventListener("change", (state) => state === "active" && sync());
    const poll = setInterval(() => AppState.currentState === "active" && sync(), SYNC_POLL_MS);
    return () => {
      subscription.remove();
      clearInterval(poll);
    };
  }, [userId]);
  return null;
}

/**
 * What this person shares with others is live: what someone else changed is
 * pulled within seconds rather than at the next poll, which stays behind it
 * for a nudge the socket lost. A person who shares nothing never loads the
 * socket. What is shared is the app's (`useSharedIds`).
 */
function LiveRunner({ userId }: { userId: string }) {
  const ids = useSharedIds(userId).join(",");
  const shared = ids !== "";
  useEffect(() => {
    const access = shared ? realtimeAccess() : null;
    if (!access) return;
    startLive({ ...access, userId, onMoved: () => scheduleSync(userId) }).catch(() => {});
    return stopLive;
  }, [userId, shared]);
  useEffect(() => followShared(ids ? ids.split(",") : []), [ids]);
  return null;
}
