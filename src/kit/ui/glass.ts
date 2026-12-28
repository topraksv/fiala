/**
 * A pane of glass as a style: a card, a floating bar, or the thick pane of what opens over the page. Pure, so
 * whoever draws one says whether anything may show through it (`useReduceTransparency` in `glass-state.ts`).
 */

import { Platform, type ViewStyle } from "react-native";

import { alphaHex } from "./interaction";
import { glass, NAV_GLASS, navigationMaterial } from "../../ui/theme";

type Scheme = keyof typeof glass;

/** The one place that knows how a pane's edge is drawn, so it can change for a platform and no caller with it. */
function rim(scheme: Scheme): ViewStyle {
  return { boxShadow: glass[scheme].rim };
}

/**
 * `flat` is the pane where nothing may show through: its solid stand-in, edged as the glass is. Only a browser
 * filters what lies behind a pane; a phone draws the tint alone.
 */
export function pane(scheme: Scheme, kind: "card" | "bar" | "thick", flat: boolean): ViewStyle {
  const { tint, alpha, frost, solid, bar, barTint, thick, overlayFrost } = glass[scheme];
  if (flat) return { backgroundColor: kind === "bar" ? bar : solid, ...rim(scheme) };
  const isWeb = Platform.OS === "web";
  const sheet = kind === "bar" ? barTint : kind === "thick" ? thick : { tint, alpha };
  // Unblurred, what lies under a phone's bar would run through its labels, and the page's own words through a sheet's.
  const phone = kind === "bar" ? navigationMaterial(bar, { glass: true, isWeb }) : kind === "thick" ? solid : null;
  const fill = !isWeb && phone ? phone : sheet.tint + alphaHex(sheet.alpha);
  const filter = kind === "bar" ? NAV_GLASS.blur : kind === "thick" ? overlayFrost : frost;
  const backdrop = isWeb && filter !== "none" ? { backdropFilter: filter, WebkitBackdropFilter: filter } : null;
  return { backgroundColor: fill, ...rim(scheme), ...backdrop } as ViewStyle;
}
