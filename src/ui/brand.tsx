/** Fiala's mark, the thread wound round a staff that ends in a flower. The drawing and its timeline are `brand-art.ts`; what plays them is the kit's. */

import { brandOf } from "../kit/ui/brand-mark";

export const { BrandMark, LAUNCH_HEIGHT, preloadBrandMark } = brandOf({ launch: 150, aspect: { large: 0.5324, small: 0.5755 }, load: () => import("./brand-art") });
