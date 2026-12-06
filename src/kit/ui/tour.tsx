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
import { Text, View } from "react-native";

import { tr } from "../../i18n/tr";
import { APP } from "../../parts/identity";
import { kv } from "../services/kv";
import { useModalAccessibility } from "./accessibility";
import { Button, SlideUp, usePulledOnce } from "../../ui/components";
import { Actions, DialogShell } from "./dialog";
import { useLaunched } from "./launch";
import { circle, font, motion, spacing, tour, type, useTheme } from "../../ui/theme";
import { Artwork, holdsData } from "../../parts/tour-art";

const SEEN_KEY = `${APP}.tour.seen`;
const SLIDES = tr.tour.slides;

/** Mounted on the first tab: the one screen every first open reaches. */
export function FirstRunTour() {
  const launched = useLaunched();
  const settled = usePulledOnce() && launched;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!settled) return;
    void (async () => {
      if ((await kv.get(SEEN_KEY)) === "true") return;
      // Remembered, so emptying it later does not make the account new.
      if (await holdsData()) return void kv.set(SEEN_KEY, "true");
      setOpen(true);
    })().catch(() => {});
  }, [settled]);
  if (!open) return null;
  return (
    <TourModal
      onClose={() => {
        setOpen(false);
        void kv.set(SEEN_KEY, "true");
      }}
    />
  );
}

export function TourModal({ onClose }: { onClose: () => void }) {
  const { palette } = useTheme();
  const [step, setStep] = useState(0);
  const titleRef = useModalAccessibility(true, step);
  const slide = SLIDES[step]!;
  const last = step === SLIDES.length - 1;
  return (
    <DialogShell
      title={slide.title}
      titleRef={titleRef}
      onDismiss={onClose}
      lead={
        <SlideUp key={step} distance={motion.travel.rise}>
          <Artwork step={step} palette={palette} />
        </SlideUp>
      }
    >
      <View accessible accessibilityLabel={`${tr.tour.step(step + 1, SLIDES.length, slide.title)}. ${slide.body}`} accessibilityLiveRegion="polite" style={{ minHeight: tour.text }}>
        <Text style={[type.body, { color: palette.textSecondary }]}>{slide.body}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.lg }}>
        <Text style={[type.small, { color: palette.textSecondary, fontFamily: font.semibold }]}>{`${step + 1} / ${SLIDES.length}`}</Text>
        <View accessible={false} style={{ flexDirection: "row", gap: spacing.xs }}>
          {SLIDES.map((_, at) => (
            <View
              key={at}
              style={{
                width: at === step ? tour.dot.active : tour.dot.width,
                height: tour.line,
                borderRadius: circle(tour.line),
                backgroundColor: at === step ? palette.primary : palette.border,
              }}
            />
          ))}
        </View>
      </View>
      <Actions>
        {step > 0 ? <Button label={tr.tour.back} variant="ghost" size="sm" onPress={() => setStep(step - 1)} /> : null}
        {last ? null : <Button label={tr.tour.skip} variant="ghost" size="sm" onPress={onClose} />}
        <Button label={last ? tr.tour.start : tr.tour.next} size="sm" onPress={() => (last ? onClose() : setStep(step + 1))} />
      </Actions>
    </DialogShell>
  );
}
