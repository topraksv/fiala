/**
 * Which rows grow out of the control that added them. A row also arrives by a sync, an undo or a re-sort, and one
 * of those flying out of the add button would name the wrong cause: only a row that mounts just after `bornHere` does.
 */
import type { RefObject } from "react";
import type { ViewInstance } from "react-native";
import { rowBirth } from "../../ui/theme";

export type Birthplace = RefObject<ViewInstance | null>;

const used = new WeakMap<Birthplace, number>();

/** Called as something is added from `control`, before its row is written. */
export function bornHere(control: Birthplace): void {
  used.set(control, performance.now());
}

export function justUsed(control: Birthplace): boolean {
  return performance.now() - (used.get(control) ?? -Infinity) < rowBirth.within;
}
