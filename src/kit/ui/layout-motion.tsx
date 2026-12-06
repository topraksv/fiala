/**
 * On the web a row or a panel changes without motion. Reanimated's web support
 * runs its layout animations in JavaScript without springs, and pulling it into
 * the entry bundle would cost every visitor the download for a cosmetic gain —
 * the boundary `keyboard-safe.tsx` draws too. The `.native` file animates them.
 */
import type { ReactNode } from "react";

export function RowMotion({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function PanelMotion({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

export function PanelPart({ children }: { children: ReactNode; appears?: boolean }) {
  return <>{children}</>;
}
