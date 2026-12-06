/**
 * Fiala's parts of a data reset, for the kit's `reset.ts`. A feature that
 * stores the person's data adds its tables to `RESET_PARTS`.
 */

import type { SyncedTableName } from "./schema";
import { inLiveCabinet } from "../data/cabinet";
import type { ResetParts } from "../kit/data/reset";
import { HEALTH_CONSENT } from "../data/settings";

export const RESET_SCOPES = ["cabinet"] as const;
export type ResetScope = (typeof RESET_SCOPES)[number];

/**
 * A cabinet someone else owns is theirs, and so is what is in it: a member who
 * resets lets none of it go, or an editor would empty the household for
 * everyone. Leaving is how a member lets a cabinet go.
 */
const THEIRS = "SELECT cabinet_id FROM cabinet_members WHERE user_id = ? AND role <> 'owner'";

export const RESET_PARTS = {
  // Every box, product, move, edit, tag, document and dose, and the people and places they name: a
  // person left behind would name boxes that are gone. The health-data
  // consent goes with the data it covered, the one setting a reset takes:
  // clearing the cabinet is how that consent is withdrawn.
  cabinet: [
    ["dose_logs", "1"],
    ["dose_plans", "1"],
    ["document_links", "1"],
    ["documents", "1"],
    ["package_moves", "1"],
    ["package_changes", "1"],
    ["product_tags", "1"],
    ["tags", "1"],
    ["packages", "1"],
    ["products", "1"],
    ["people", "1"],
    ["locations", "1"],
    ["settings", `key = '${HEALTH_CONSENT}'`],
  ],
} as const satisfies Record<ResetScope, ResetParts[string]>;

/**
 * Keeps a table's rows to cabinets this person owns and that are live; `?` is
 * the person. Every table a part names is a cabinet's, but for the settings. A
 * deleted household's rows wait for its undo, and the server refuses a write into it.
 */
export function notTheirs(table: SyncedTableName): string {
  return table === "settings" ? "" : ` AND cabinet_id NOT IN (${THEIRS}) AND ${inLiveCabinet("cabinet_id")}`;
}

/** Every part is the person's to reset: a household's cabinet is its owner's, and `notTheirs` keeps it so. */
export async function heldScopes(_me: string): Promise<readonly ResetScope[]> {
  return [];
}

/** What a part this person cannot reset says instead of its own hint: none here. */
export const HELD_HINT: Partial<Record<ResetScope, string>> = {};

export const tombstoneOf = (deletedAt: string) => ({ deletedAt });
