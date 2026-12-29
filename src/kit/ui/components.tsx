/** The family's components, the same in every app; an app's own are in `src/ui/components.tsx`, which re-exports these. */

import { createContext, type ReactNode, type RefObject, useCallback, useContext, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, Dimensions, type NativeScrollEvent, type NativeSyntheticEvent, Platform, RefreshControl, type ScrollViewInstance, type ScrollViewProps, type StyleProp, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from "react-native";
import { shouldUseWideGutter, tileColumns } from "./responsive";
import { circle, contentWidth, type ContentWidth, controlSize, density, dialog, elastic, header, iconSize, iconStroke, maxFontScale, navigationInset, offset, pull, radius, spacing, type, useTheme } from "../../ui/theme";
import { type Href, useRouter, useScrollToTop, useSegments } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { KeyboardSafeScrollView, type KeyboardSafeScrollViewProps } from "./keyboard-safe";
import { Press } from "./press";
import { interactionSurface } from "./interaction";
import { tr } from "../../i18n/tr";
import DatabaseZap from "lucide-react-native/icons/database-zap";
import { navigateBack } from "./navigation";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import { Button, InBar } from "./controls";
import { InCard } from "./rows";
import { announce, cardEdge, EmptyState, Notice } from "./states";
import { pane } from "./glass";
import { useReduceTransparency } from "./glass-state";
import { pressGround } from "./ground-state";
import { selectionTap } from "./haptics";
import { springTo, useReducedMotion } from "./motion";
import { headerCurve, pullState, type PullState, smallTitle } from "./page-scroll";

/** The side padding `Screen` keeps, so a layout that measures its column subtracts the same. */
function screenGutter(viewportWidth: number): number {
  return shouldUseWideGutter(viewportWidth) ? spacing.xxl : spacing.lg;
}

/** `tileColumns` for the column a `Screen` holds at this window's width and text size. */
export function useTileColumns(wanted: number, tileWidth?: number): number {
  const { width, fontScale } = useWindowDimensions();
  return tileColumns(width - 2 * screenGutter(width), fontScale, wanted, tileWidth);
}

/** How far an iPhone's page is pulled past its top, negative as its scroll reports it. Null where no page stretches (`elastic`). */
const Pulled = createContext<Animated.AnimatedInterpolation<number> | null>(null);

// The native driver attaches a scroll event only through a component `Animated` made.
const AnimatedScrollView = Animated.createAnimatedComponent(KeyboardSafeScrollView) as unknown as (props: KeyboardSafeScrollViewProps) => ReactNode;

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

interface Pull {
  /** What the scroll view takes. */
  scroll: Pick<ScrollViewProps, "refreshControl" | "onScrollBeginDrag" | "onScrollEndDrag">;
  onScroll?: (event: ScrollEvent) => void;
  /** How far the page rests below its place while it refreshes. */
  held?: Animated.Value;
  pill?: ReactNode;
}

/**
 * Pull to refresh, whole: what each platform does is decided here and `Screen` only places it. iOS reports how far
 * the page is pulled past its top, so a pill follows it. Android reports no such distance, whatever the finger
 * does, so its own control answers in the theme's colours. A browser has no such pull, and the page's button is
 * the way there.
 */
function usePullToRefresh(onRefresh: (() => Promise<void>) | undefined, scrollY: Animated.Value, topInset: number): Pull {
  const { palette } = useTheme();
  const { width } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const follows = onRefresh != null && Platform.OS === "ios";
  const [state, setState] = useState<PullState>("rest");
  // The same answer for the scroll's own events, which come faster than a render.
  const now = useRef<PullState>("rest");
  const dragging = useRef(false);
  const [held] = useState(() => new Animated.Value(0));

  const enter = useCallback((next: PullState) => {
    if (now.current === next) return;
    now.current = next;
    setState(next);
  }, []);
  const onScroll = useCallback(
    ({ nativeEvent }: ScrollEvent) => {
      if (!dragging.current || now.current === "refresh") return;
      const next = pullState(-nativeEvent.contentOffset.y, false);
      if (next === "ready" && now.current !== "ready") selectionTap();
      enter(next);
    },
    [enter],
  );

  if (!onRefresh || Platform.OS === "web") return { scroll: {} };

  const rest = (at: number) => {
    if (reducedMotion) held.setValue(at);
    else springTo(held, at).start();
  };
  const refresh = () => {
    enter("refresh");
    // The caller says what went wrong, where it knows; the pull only has to let go either way.
    void onRefresh().catch(() => undefined).then(() => {
      enter("rest");
      if (follows) rest(0);
    });
  };
  if (!follows)
    return {
      scroll: {
        refreshControl: <RefreshControl refreshing={state === "refresh"} onRefresh={refresh} colors={[palette.primary]} progressBackgroundColor={palette.surface} progressViewOffset={topInset} />,
      },
    };

  const { pill } = pull;
  return {
    onScroll,
    held,
    scroll: {
      onScrollBeginDrag: () => {
        dragging.current = true;
      },
      onScrollEndDrag: ({ nativeEvent }) => {
        dragging.current = false;
        if (now.current === "refresh") return;
        if (pullState(-nativeEvent.contentOffset.y, true) !== "refresh") return enter("rest");
        announce(tr.common.refreshing);
        rest(pull.busy);
        if (!reducedMotion) pressGround(width / 2, topInset + pill.top + pull.busy - pill.travel + circle(pill.height), circle(pill.height));
        refresh();
      },
    },
    pill: <PullPill state={state} pulled={Animated.subtract(held, scrollY)} topInset={topInset} />,
  };
}

/** The pill that comes down with a pulled page and says what letting go will do. `pulled` is how far the page stands below its place. */
function PullPill({ state, pulled, topInset }: { state: PullState; pulled: ReturnType<typeof Animated.subtract>; topInset: number }) {
  const { palette, scheme } = useTheme();
  const flat = useReduceTransparency();
  const reducedMotion = useReducedMotion();
  const { pill } = pull;
  return (
    <Animated.View
      pointerEvents="none"
      aria-hidden
      style={{
        position: "absolute",
        top: topInset + pill.top,
        alignSelf: "center",
        zIndex: styles.bar.zIndex,
        minWidth: pill.width,
        minHeight: pill.height,
        borderRadius: circle(pill.height),
        paddingHorizontal: spacing.md,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.sm,
        ...pane(scheme, "thick", flat),
        opacity: pulled.interpolate({ inputRange: [0, reducedMotion ? 1 : pull.fade], outputRange: [0, 1], extrapolate: "clamp" }),
        transform: [{ translateY: reducedMotion ? pill.rest : pulled.interpolate({ inputRange: [0, pull.threshold], outputRange: [-pill.travel, pill.rest], extrapolate: "clamp" }) }],
      }}
    >
      {state === "refresh" ? <ActivityIndicator size="small" color={palette.text} animating={!reducedMotion} /> : null}
      <Text style={[type.label, { color: palette.text }]}>{state === "refresh" ? tr.common.refreshing : state === "ready" ? tr.common.releaseToRefresh : tr.common.pullToRefresh}</Text>
    </Animated.View>
  );
}

/** What a page's last row keeps clear at the bottom: the floating tab bar, or the home indicator where there is none. */
export function usePageRoom(): number {
  const insets = useSafeAreaInsets();
  // A root route — a modal, sign-in — has no bar under it. Widened: typed
  // routes are generated by `expo start`, so CI types the segments differently.
  const inTabs = (useSegments() as string[])[0] === "(tabs)";
  return inTabs ? navigationInset({ bottomInset: insets.bottom, isWeb: Platform.OS === "web" }).bottom : Math.max(insets.bottom, spacing.lg) + spacing.md;
}

/**
 * Every routed surface renders one Screen, which owns what a screen never
 * restates: the gutter, the top inset, the clearance under the floating tab
 * bar, and a centred column capped by a named width (`docs/UI.md` section 3).
 * A root screen's large title collapses into the bar as the page scrolls.
 */
export function Screen({
  children,
  title,
  back,
  actions,
  width: widthName = "form",
  scroll = true,
  scrollRef,
  scrollEnabled = true,
  onRefresh,
}: {
  children?: ReactNode;
  title?: string;
  /** A pushed screen's parent, for the back control when there is no history to pop. */
  back?: Href;
  /** Controls at the title's trailing edge, or on a pushed screen the back button's. */
  actions?: ReactNode;
  width?: ContentWidth;
  /**
   * Off for a page that stands still: the title and the children in a column as tall as the window. `"list"` is a
   * page whose own list or grid scrolls: nothing collapses or is pulled, the column runs under the tab bar to the
   * window's edge, and the list ends in `usePageRoom` and brings its own room for the keyboard.
   */
  scroll?: boolean | "list";
  /** The page's scroller, for a screen that moves to a part of itself. */
  scrollRef?: RefObject<ScrollViewInstance | null>;
  /** Off while a row is dragged, or the scroll takes the vertical pan. */
  scrollEnabled?: boolean;
  /** What pulling the page down does. The page also offers it as a button, since neither a browser nor a switch can pull. */
  onRefresh?: () => Promise<void>;
}) {
  const { palette, scheme } = useTheme();
  const flat = useReduceTransparency();
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  // Pressing the tab you are on returns its screen to the top.
  const ownRef = useRef<ScrollViewInstance>(null);
  const scroller = scrollRef ?? ownRef;
  useScrollToTop(scroller);
  const gutter = screenGutter(width);
  const bottomPad = usePageRoom();
  const topPad = Math.max(insets.top, spacing.lg);

  const [scrollY] = useState(() => new Animated.Value(0));
  const { scroll: pulls, onScroll, held, pill } = usePullToRefresh(onRefresh, scrollY, insets.top);
  const track = useMemo(
    () => Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: Platform.OS !== "web", listener: onScroll as (event: NativeSyntheticEvent<unknown>) => void }),
    [scrollY, onScroll],
  );
  const collapsing = scroll === true && title != null && back == null;
  const heading = title == null ? null : (
    <Animated.Text
      accessibilityRole="header"
      aria-level={1}
      style={[
        type.title,
        // Enlarged, it asks for its whole width: a one-word title broke mid-word beside its controls, which now go under it.
        // No `flexShrink`: Yoga gives a row's only child that both grows and shrinks a basis of 0, whatever this says.
        { color: palette.textStrong, flexGrow: 1, flexBasis: fontScale > 1 ? "auto" : 0, minWidth: 0 },
        collapsing && {
          transformOrigin: "0% 100%",
          opacity: scrollY.interpolate(headerCurve((progress) => 1 - progress, reducedMotion)),
          transform: [{ scale: scrollY.interpolate(headerCurve((progress) => 1 - header.shrink * progress, reducedMotion)) }],
        },
      ]}
    >
      {title}
    </Animated.Text>
  );
  const column: ViewStyle = {
    paddingHorizontal: gutter,
    paddingTop: topPad,
    paddingBottom: bottomPad,
    width: "100%",
    maxWidth: contentWidth[widthName],
    alignSelf: "center",
    flexGrow: 1,
  };
  const page = (
    <>
      <PageHead heading={heading} back={back} actions={actions} />
      {children}
    </>
  );
  if (scroll !== true) return <View style={[column, { flex: 1 }, scroll === "list" && { paddingBottom: 0 }]}>{page}</View>;

  return (
    // No ground of its own: the root's living ground shows through every screen.
    <View style={{ flex: 1 }}>
      {/* Content passes under the status bar; without a pane over it a row's label
          runs straight through the clock. It comes in as the page scrolls, and on a
          root screen it is tall enough for the small title. Its opacity is on the
          pane itself: on a parent it would switch the browser's blur off. */}
      <Animated.View
        pointerEvents="none"
        aria-hidden
        style={[styles.bar, pane(scheme, "bar", flat), { top: 0, height: insets.top + (collapsing ? header.bar : 0), opacity: scrollY.interpolate(headerCurve((progress) => progress, reducedMotion)) }]}
      />
      {collapsing ? (
        // The heading in the page is the one a screen reader hears.
        <Animated.View
          pointerEvents="none"
          aria-hidden
          style={[styles.bar, styles.smallTitle, { top: insets.top, paddingHorizontal: gutter, opacity: scrollY.interpolate(headerCurve(smallTitle, reducedMotion)) }]}
        >
          <Text numberOfLines={1} maxFontSizeMultiplier={maxFontScale.measuredBox} style={[type.button, { color: palette.textStrong }]}>
            {title}
          </Text>
        </Animated.View>
      ) : null}
      {pill}
      {/* The keyboard rises under the focused field instead of over it. Its room is the controller's;
          `bottomPad` stays the safe area's and the tab bar's. */}
      <AnimatedScrollView
        {...pulls}
        ref={scroller}
        onScroll={track}
        // Every event: react-native-web otherwise sends only a scroll's first and last.
        scrollEventThrottle={1}
        scrollEnabled={scrollEnabled}
        automaticallyAdjustContentInsets={false}
        bottomOffset={Math.min(dialog.keyboardGap, Math.round(height * dialog.keyboardGapShare))}
        extraKeyboardSpace={bottomPad}
        keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
        // A tap on a control while the keyboard is up lands on the first try,
        // so the quick-add field's + and a row's check need no second tap.
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={column}
      >
        <Stretching scrollY={scrollY}>
          <PulledPage held={held}>{page}</PulledPage>
        </Stretching>
      </AnimatedScrollView>
    </View>
  );
}

/** The rows a page opens with, whether it scrolls or its list does. */
function PageHead({ heading, back, actions }: { heading: ReactNode; back?: Href; actions?: ReactNode }) {
  return (
    <>
      {/* A pushed screen's title takes a row of its own, under the back
          button and the record's actions: beside three of them, a one-word
          list name at 360 dp had 130 px and broke mid-word. */}
      {back != null ? (
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm }}>
          <BackButton fallback={back} />
          <HeaderBar>{actions}</HeaderBar>
        </View>
      ) : null}
      {/* No title yet — a pushed screen before its record has loaded — is
          no heading, or a screen reader announces an empty one. */}
      {/* One height whether or not the title carries controls, so the five
          tabs' titles sit on one line as the bar switches between them. */}
      {heading != null ? (
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", alignContent: "center", gap: spacing.sm, marginBottom: spacing.lg, minHeight: controlSize.minimumTarget }}>
          {heading}
          {back == null ? <HeaderBar>{actions}</HeaderBar> : null}
        </View>
      ) : null}
    </>
  );
}

/** A page's controls as one pane of glass, as wide as they are: a border round each drew six boxes over a title. */
function HeaderBar({ children }: { children: ReactNode }) {
  const { scheme } = useTheme();
  const flat = useReduceTransparency();
  if (children == null) return null;
  return (
    <InBar value={true}>
      <View style={{ ...pane(scheme, "card", flat), flexDirection: "row", alignItems: "center", borderRadius: radius.full }}>{children}</View>
    </InBar>
  );
}

/** What a pull moves: the page itself, held down while it refreshes. A page that never pulls gets no view for it. */
/** Tells the cards of an iPhone's page how far it is pulled; whoever asked for less motion gets a page that only moves. */
function Stretching({ scrollY, children }: { scrollY: Animated.Value; children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  const [pulled] = useState(() => scrollY.interpolate({ inputRange: [-1, 0], outputRange: [-1, 0], extrapolateRight: "clamp" }));
  return <Pulled value={Platform.OS === "ios" && !reducedMotion ? pulled : null}>{children}</Pulled>;
}

function PulledPage({ held, children }: { held?: Animated.Value; children: ReactNode }) {
  if (!held) return children;
  return <Animated.View style={{ flexGrow: 1, transform: [{ translateY: held }] }}>{children}</Animated.View>;
}

/**
 * `rows`: the children are `ListRow`s, which carry the vertical
 * padding inside their own pressables, so a lit row reaches the card's top and
 * bottom edge instead of stopping short of the box it lives in.
 * `bleed`: a table, a grid or a sideways scroller, which reaches every edge and pads its own cells.
 * `style` places the card among its neighbours and never redraws it.
 */
export function Card({ children, rows = false, bleed = false, style, testID }: { children: ReactNode; rows?: boolean; bleed?: boolean; style?: StyleProp<ViewStyle>; testID?: string }) {
  const { scheme } = useTheme();
  const flat = useReduceTransparency();
  const pulled = useContext(Pulled);
  // How much of the pull this card adds to its own, set from where it stands and never drawn by React.
  const [stretch] = useState(() => {
    if (!pulled) return null;
    const share = new Animated.Value(0);
    return { share, by: Animated.multiply(pulled, share) };
  });
  const look = [
    {
      ...pane(scheme, "card", flat),
      ...cardEdge(scheme),
      paddingHorizontal: bleed ? 0 : density.list.cardPadding,
      paddingVertical: rows || bleed ? 0 : density.list.cardPadding,
      marginBottom: spacing.md,
      overflow: "hidden",
    } as const,
    style,
  ];
  const inside = <InCard value={rows ? "rows" : "padded"}>{children}</InCard>;
  if (!stretch) {
    return (
      <View testID={testID} style={look}>
        {inside}
      </View>
    );
  }
  return (
    <Animated.View
      testID={testID}
      onLayout={({ nativeEvent: { layout } }) => stretch.share.setValue(-elastic.stretch * Math.min(1, layout.y / Dimensions.get("window").height))}
      style={[look, { transform: [{ translateY: stretch.by }] }]}
    >
      {inside}
    </Animated.View>
  );
}

/** A hairline between rows; `flush` inside a `rows` card, where the rows carry the air. */
export function Divider({ flush = false }: { flush?: boolean }) {
  const { palette } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: palette.border, marginVertical: flush ? 0 : spacing.sm }} />;
}

/**
 * A section owns both sides of itself, because it separates two groups; `flush` drops the gap above, for a header
 * that opens a card rather than follows rows. `trailing` is what the section comes to, on the name's own line.
 * Over cards its words start where theirs do; the cards are what the eye should meet first, so it is small and quiet.
 * `stacked` stands in a column that spaces its children, so it adds no room of its own under it. `bare` heads a page
 * with no cards: nothing holds its section together but the name, so it reads as a title on the page's own edge.
 */
export function SectionHeader({ children, description, trailing, flush, stacked, bare }: { children: ReactNode; description?: string; trailing?: ReactNode; flush?: boolean; stacked?: boolean; bare?: boolean }) {
  const { palette } = useTheme();
  const inset = useContext(InCard) || bare ? 0 : density.list.cardPadding;
  const name = (
    <View style={{ marginTop: flush ? 0 : density.list.sectionGap, marginBottom: stacked ? 0 : description ? offset.tight : spacing.sm, paddingHorizontal: inset, flexDirection: "row", alignItems: "center", gap: spacing.md }}>
      <Text
        accessibilityRole="header"
        aria-level={2}
        style={[bare ? type.sectionTitle : type.label, { color: bare ? palette.textStrong : palette.textSecondary, flex: 1, minWidth: 0 }]}
      >
        {children}
      </Text>
      {trailing}
    </View>
  );
  if (!description) return name;
  return (
    <View>
      {name}
      <Text style={[type.small, { color: palette.textSecondary, marginBottom: spacing.sm, paddingHorizontal: inset }]}>{description}</Text>
    </View>
  );
}

/** `items` in rows of `columns`, the last one short when they do not divide. */
export function rowsOf<T>(items: readonly T[], columns: number): T[][] {
  return Array.from({ length: Math.ceil(items.length / columns) }, (_, row) => items.slice(row * columns, (row + 1) * columns));
}

/** The back control: a pushed screen has no native header here. */
function BackButton({ fallback }: { fallback: Href }) {
  const router = useRouter();
  const { palette, scheme } = useTheme();
  const glass = pane(scheme, "card", useReduceTransparency());
  return (
    <Press
      round
      accessibilityRole="button"
      accessibilityLabel={tr.common.back}
      onPress={() => navigateBack(router, fallback)}
      style={(state) => ({
        width: controlSize.minimumTarget,
        height: controlSize.minimumTarget,
        borderRadius: radius.full,
        ...glass,
        ...interactionSurface(palette, state, { base: glass.backgroundColor as string }),
        alignItems: "center",
        justifyContent: "center",
      })}
    >
      <ChevronLeft accessible={false} size={iconSize.headerBack} color={palette.text} strokeWidth={iconStroke.regular} />
    </Press>
  );
}

const styles = StyleSheet.create({
  bar: { position: "absolute", left: 0, right: 0, zIndex: 2 },
  smallTitle: { height: header.bar, alignItems: "center", justifyContent: "center" },
});

/**
 * What a screen shows while its reads keep failing: the live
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

/** A record's screen once its read has answered without it: the record is gone, which an empty screen would not say */
export function Missing({ query, text, found = false }: { query: { status: string; retry: () => void }; text: string; /** The record is there and only waits on the rest of the screen. */ found?: boolean }) {
  if (found || query.status === "loading") return null;
  return query.status === "error" ? <ReadFailed queries={[query]} /> : <Notice tone="error" text={text} />;
}

export * from "./fields";
export * from "./controls";
export * from "./rows";
export * from "./states";
