/**
 * Whether a pane may show what lies behind it: the system's setting, and the person's own switch for this device.
 * `glass.ts` draws the answer.
 */

import { useSyncExternalStore } from "react";

import { APP } from "../../parts/identity";
import { kvSwitch } from "../services/kv";
import { useSystemReduceTransparency } from "./motion";

const GLASS_KEY = `${APP}.glass`;

/**
 * On means glass is drawn, since a switch starts on and glass is the default. "Saydamlığı azalt" in settings
 * shows the inverse: that row is on when this is off.
 */
export const glassSwitch = kvSwitch(GLASS_KEY);

/** Nothing may show through a pane: the system asks for it, or the person switched the glass off. */
export function useReduceTransparency(): boolean {
  const system = useSystemReduceTransparency();
  const drawn = useSyncExternalStore(glassSwitch.subscribe, glassSwitch.get, glassSwitch.get);
  return system || !drawn;
}
