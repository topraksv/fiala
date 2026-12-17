/** What the family's shared code reads that is this app's own: a value changes here, never in a kit file. */

/** The app's name as the shared code spells it in this device's keys, files and channels: changing it loses them. */
export const APP = "fiala";

/** The name a person reads: the home screen's and a shared link's. */
export const NAME = "Fiala";

/**
 * What the phone's scanner reads (`src/kit/services/barcode-scan.native.ts`): a box's karekod and its barcode. The list
 * is iOS's alone: Android's scanner reads every format, and `readBoxCode` refuses what is not a medicine's.
 */
export const SCAN_CODES = ["datamatrix", "ean13"] as const;

/** A shared link's large card, served from `public/` (Expo renames what it copies from `assets/`): the lockup and `tr.meta.social` on the ground, as Gital's and Helix's are. */
export const SOCIAL_CARD: string | null = "og-cover.jpg";

/** The one account of a build with no Supabase, which runs on the device alone. */
export const LOCAL_USER_ID = "local";

/** The key of the app lock's on/off choice, as stored on phones today: changing it turns every lock off. */
export const LOCK_KEY = "fiala.lock";

/** The key of the reminders' on/off choice, as stored on phones today: changing it turns every phone's reminders off. */
export const REMINDERS_KEY = "fiala.reminders.on";
