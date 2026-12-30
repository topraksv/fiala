/**
 * The first-open tour: one short slide per thing the app does, each over a
 * drawing of the screen it names (`tour-art.tsx`, the app's), with back, skip
 * and next, because a tour with no way back makes a skimmed slide cost the
 * whole tour. It opens once, the first time the first tab is shown on this
 * device, and Ayarlar plays it again.
 *
 * It opens for a new account only: a second device, or a cleared browser, of
 * an account that already holds data must not be introduced to the app again.
 * Sign-up waits for the e-mail's code, so the account is new when its first
 * sync here brings nothing (`holdsData`), read from the database once that
 * sync has finished rather than from a screen's query, which may be behind
 * it. It waits for the launch screen to leave, or it opens over the mark drawing.
 */

import { useEffect, useState } from "react";
import { Animated, Platform, Text, View, type ViewInstance, type ViewStyle } from "react-native";

import { tr } from "../../i18n/tr";
import { kv, TOUR_SEEN_KEY } from "../services/kv";
import { useModalAccessibility } from "./accessibility";
import { Button, usePulledOnce } from "../../ui/components";
import { Actions, DialogShell, Heading, Leave } from "./dialog";
import { useLaunched } from "./launch";
import { curve, isReducedMotion } from "./motion";
import { circle, motion, spacing, tour, type, useTheme, weight } from "../../ui/theme";
import { Artwork, holdsData } from "../../parts/tour-art";

const SLIDES = tr.tour.slides;
const NOT_SHOWN: { current: ViewInstance | null } = { current: null };

/** Mounted on the first tab: the one screen every first open reaches. */
export function FirstRunTour() {
  const launched = useLaunched();
  const settled = usePulledOnce() && launched;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!settled) return;
    void (async () => {
      if ((await kv.get(TOUR_SEEN_KEY)) === "true") return;
      // Remembered, so emptying it later does not make the account new.
      if (await holdsData()) return void kv.set(TOUR_SEEN_KEY, "true");
      setOpen(true);
    })().catch(() => {});
  }, [settled]);
  return (
    <Leave>
      {open ? (
        <TourModal
          onClose={() => {
            setOpen(false);
            void kv.set(TOUR_SEEN_KEY, "true");
          }}
        />
      ) : null}
    </Leave>
  );
}

/**
 * Every slide stands in one row that slides under the panel, so the panel is as tall as its tallest slide from the
 * start and nothing in it is drawn again on the way: a slide laid out as it arrived made the panel jump. The
 * buttons keep their places too, and one with nothing to do is only hidden.
 */
export function TourModal({ onClose }: { onClose: () => void }) {
  const { palette } = useTheme();
  const [step, setStep] = useState(0);
  const [width, setWidth] = useState(0);
  const [at] = useState(() => new Animated.Value(0));
  const titleRef = useModalAccessibility(true, step);
  const last = step === SLIDES.length - 1;
  const go = (to: number) => {
    setStep(to);
    if (isReducedMotion()) return at.setValue(to);
    Animated.timing(at, { toValue: to, duration: motion.tour, easing: curve(motion.webEase), useNativeDriver: Platform.OS !== "web" }).start();
  };
  const spare = (unused: boolean) => (unused ? ({ opacity: 0, pointerEvents: "none", visibility: "hidden" } as ViewStyle) : null);
  return (
    <DialogShell title={SLIDES[step]!.title} titleRef={titleRef} onDismiss={onClose} headless>
      <View style={{ overflow: "hidden" }} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        <Animated.View style={{ flexDirection: "row", width: `${SLIDES.length * 100}%`, transform: [{ translateX: Animated.multiply(at, -width) }] }}>
          {SLIDES.map((slide, index) => (
            <View
              key={index}
              style={{ flex: 1 }}
              aria-hidden={index !== step}
              accessibilityElementsHidden={index !== step}
              importantForAccessibility={index === step ? "auto" : "no-hide-descendants"}
            >
              <Artwork step={index} palette={palette} />
              <Heading title={slide.title} titleRef={index === step ? titleRef : NOT_SHOWN} />
              <View accessible accessibilityLabel={`${tr.tour.step(index + 1, SLIDES.length, slide.title)}. ${slide.body}`} accessibilityLiveRegion="polite" style={{ minHeight: tour.text }}>
                <Text style={[type.body, { color: palette.textSecondary }]}>{slide.body}</Text>
              </View>
            </View>
          ))}
        </Animated.View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.lg }}>
        <Text style={[type.small, { color: palette.textSecondary, fontWeight: weight.semibold }]}>{`${step + 1} / ${SLIDES.length}`}</Text>
        <View accessible={false} style={{ flexDirection: "row", gap: spacing.xs }}>
          {SLIDES.map((_, index) => (
            <View
              key={index}
              style={{
                width: index === step ? tour.dot.active : tour.dot.width,
                height: tour.line,
                borderRadius: circle(tour.line),
                backgroundColor: index === step ? palette.primary : palette.border,
              }}
            />
          ))}
        </View>
      </View>
      <Actions>
        <View style={[{ marginRight: "auto" }, spare(step === 0)]}>
          <Button label={tr.tour.back} variant="ghost" size="sm" disabled={step === 0} onPress={() => go(step - 1)} />
        </View>
        <View style={spare(last)}>
          <Button label={tr.tour.skip} variant="ghost" size="sm" disabled={last} onPress={onClose} />
        </View>
        <Button label={last ? tr.tour.start : tr.tour.next} size="sm" onPress={() => (last ? onClose() : go(step + 1))} />
      </Actions>
    </DialogShell>
  );
}
