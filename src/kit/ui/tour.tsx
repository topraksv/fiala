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
import { useIsFocused } from "expo-router";

import { kv, TOUR_SEEN_KEY } from "../services/kv";
import { usePulledOnce } from "../../ui/components";
import { tr } from "../../i18n/tr";
import { Leave, appError } from "./dialog";
import { useLaunched } from "./launch";
import { lazyArt } from "./mark-parts";

// The app's art and its question come with the panel, which is asked for once in an app's life.
const { preload, useArt } = lazyArt(async () => {
  const [modal, art] = await Promise.all([import("./tour-modal"), import("../../parts/tour-art")]);
  return { ...modal, holdsData: art.holdsData };
});

/** Runs `open` once the tour can be shown, or says that the connection is what is missing. */
export const whenTourReady = (open: () => void) => void preload().then(open, () => appError(tr.errors.openFailed));

/** Nothing until its chunk is here. */
export function Tour(props: { onClose: () => void }) {
  const chunk = useArt();
  return chunk ? <chunk.TourModal {...props} /> : null;
}

/** Mounted on the first tab: the one screen every first open reaches. */
export function FirstRunTour() {
  const focused = useIsFocused();
  const launched = useLaunched();
  const settled = usePulledOnce() && launched;
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!settled) return;
    void (async () => {
      if ((await kv.get(TOUR_SEEN_KEY)) === "true") return;
      // Remembered, so emptying it later does not make the account new.
      if (await (await preload()).holdsData()) return void kv.set(TOUR_SEEN_KEY, "true");
      setOpen(true);
    })().catch(() => {});
  }, [settled]);
  return (
    <Leave>
      {/* The download may end after the person has gone on to something else: it then waits for them to come back. */}
      {open && focused ? (
        <Tour
          onClose={() => {
            setOpen(false);
            void kv.set(TOUR_SEEN_KEY, "true");
          }}
        />
      ) : null}
    </Leave>
  );
}
