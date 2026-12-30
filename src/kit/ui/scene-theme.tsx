/**
 * The theme as one tab sees it. A tab behind another keeps the look it was last seen in, so a change of theme draws
 * the page in front and no more: with five tabs kept, drawing all of them held the press for a quarter of a second.
 * A tab takes the new look as it comes to the front, or once the change has ended, one tab after another.
 */

import { startTransition, useEffect, useState, type ReactNode } from "react";

import { motion, ThemeContext, useTheme } from "../../ui/theme";

let scenes = 0;
/** Its place in the line of tabs that take the look after the change, as a share of the wait. */
const takeTurn = () => (scenes++ % 5) / 5;

export function SceneTheme({ focused, children }: { focused: boolean; children: ReactNode }) {
  // Out of the React Compiler: two hooks and an element are not worth the memory it would keep of them in every bundle.
  "use no memo";
  const theme = useTheme();
  const [held, setHeld] = useState(theme);
  const [turn] = useState(takeTurn);
  if (focused && held !== theme) setHeld(theme);
  useEffect(() => {
    if (focused || held === theme) return;
    const timer = setTimeout(() => startTransition(() => setHeld(theme)), motion.themeRest * (1 + turn));
    return () => clearTimeout(timer);
  }, [focused, held, theme, turn]);
  return <ThemeContext value={focused ? theme : held}>{children}</ThemeContext>;
}
