/** The page's ground before the bundle has loaded, for the document's own head (`src/app/+html.tsx`). */

import { DEFAULT_PALETTE_ID, PALETTES } from "../../ui/theme";
import { APPEARANCE_KEYS } from "../services/kv";

const { light, dark } = PALETTES[DEFAULT_PALETTE_ID];

// Runs in every browser, so it is ES5 and swallows its own errors. Storage has a try of its own: a browser that
// blocks site data throws on reading `localStorage`, and should still get the system's scheme. Every palette stands
// on one body, so the scheme alone picks the ground.
export const PAINT_GROUND = [
  `try{var t;try{t=localStorage.getItem(${JSON.stringify(APPEARANCE_KEYS.theme)})}catch(e){}`,
  `var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches),r=document.documentElement;`,
  `r.style.background=d?${JSON.stringify(dark.background)}:${JSON.stringify(light.background)};`,
  `r.style.colorScheme=d?"dark":"light"}catch(e){}`,
].join("");
