/**
 * Every width that changes a layout mode, named for what the width buys.
 */

/**
 * The one desktop threshold. A tablet in portrait is on the desktop side:
 * navigation never changes here — one bottom bar at every width.
 */
const DESKTOP_WIDTH = 768;

export function shouldUseWideGutter(viewportWidth: number): boolean {
  return viewportWidth >= DESKTOP_WIDTH;
}

/** Air a tab's name keeps from the round ends of the selection behind it, both sides together. */
const LABEL_BREATHING = 14;

/** Both are the bar's averages: its slots share their air alike. Zero means "not measured yet" and reads as fits: a label must render once to be measured. */
export function tabLabelsFit(labelWidth: number, slotWidth: number): boolean {
  if (labelWidth <= 0 || slotWidth <= 0) return true;
  return labelWidth <= slotWidth - LABEL_BREATHING;
}

/** Whether a browser's visual viewport can be shrunk by a software keyboard. */
export function isMobileViewportWidth(viewportWidth: number): boolean {
  return viewportWidth < DESKTOP_WIDTH;
}

/**
 * The same line the dialog asks about: a phone gets a sheet from the bottom
 * edge its thumb reaches, a pointer gets a centred box.
 */
const SHEET_WIDTH = 640;

export function shouldPresentOptionsAsSheet(viewportWidth: number): boolean {
  return viewportWidth < SHEET_WIDTH;
}

/**
 * The narrowest a tile holding one short word stands at system text size 1,
 * its padding and gap included; a weekday's three letters need less.
 */
export const TILE_WIDTH = 92;
export const WEEKDAY_TILE_WIDTH = 40;

/** A chip's letter at text size 1, and what stands round its name: padding, edge and the gap after it. */
const CHIP_LETTER = 8;
const CHIP_AIR = 38;
/** The same where all stand on one line in equal columns: their names are centred, so the padding gives way first. */
const CHIP_SHARED_AIR = 30;

/**
 * The columns a phone's chips stand in: all of them on one line of `room` when the longest name allows it, else as many
 * as it leaves and not a count that strands the last one. Zero leaves each its own width.
 */
export function chipColumns(letters: readonly number[], room: number, fontScale: number): number {
  const wide = (count: number) => count * CHIP_LETTER * fontScale + CHIP_AIR;
  const longest = wide(Math.max(...letters));
  if (letters.length * (longest - CHIP_AIR + CHIP_SHARED_AIR) <= room) return letters.length;
  if (letters.reduce((sum, count) => sum + wide(count), 0) <= room) return 0;
  const fits = [4, 3, 2].filter((columns) => columns * longest <= room);
  return fits.find((columns) => columns > 2 && letters.length % columns === 0) ?? fits.find((columns) => letters.length % columns !== 1) ?? fits[0] ?? 0;
}

/**
 * How many of `wanted` tiles fit a row once the system text size applies:
 * a larger text size takes columns, never letters (`docs/UI.md` section 22).
 */
export function tileColumns(contentWidth: number, fontScale: number, wanted: number, tileWidth = TILE_WIDTH): number {
  return Math.max(1, Math.min(wanted, Math.floor(contentWidth / Math.max(1, fontScale) / tileWidth)));
}
