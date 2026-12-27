/** A rolling figure's arithmetic, apart from React Native so it can be tested (`src/kit/ui/figure.tsx`). */

/** What a strip of digits holds, top to bottom: 0-9 twice, and one more so a roll that overshoots its end still shows a digit. */
export const DIGIT_STRIP = "012345678901234567890";

export const isDigit = (char: string): boolean => /^\d$/.test(char);

/**
 * The columns `after` is drawn in, left to right, each with the index of the column of `before` it continues, or
 * `null` when it is new; `gone` are the columns of `before` nothing continues. Paired from the right, so the ones
 * place stays the ones place when the figure grows or shrinks. A digit continues a digit; a sign only itself.
 */
export function pairColumns(before: string, after: string): { columns: { char: string; from: number | null }[]; gone: number[] } {
  const old = [...before];
  const chars = [...after];
  const shift = old.length - chars.length;
  const columns = chars.map((char, index) => {
    const was = old[index + shift];
    const goesOn = was != null && (was === char || (isDigit(was) && isDigit(char)));
    return { char, from: goesOn ? index + shift : null };
  });
  const kept = new Set(columns.map(({ from }) => from));
  return { columns, gone: old.flatMap((_, index) => (kept.has(index) ? [] : [index])) };
}

/**
 * The places on `DIGIT_STRIP` a roll runs between, from `at`, where the strip now stands, to the next `digit` that
 * way. The start is first moved a whole block, which draws the same digit, so the roll never leaves the strip.
 */
export function rollTo(at: number, digit: number, up: boolean): { from: number; to: number } {
  const from = up ? at % 10 : (at % 10) + 10;
  let to = up ? Math.ceil(from) : Math.floor(from);
  while (to % 10 !== digit) to += up ? 1 : -1;
  return { from, to };
}

/** The amount a formatted figure says: a point or comma before exactly three digits groups them, any other is the decimal one. */
function amountOf(figure: string): number {
  const amount = Number(figure.replace(/[^\d.,]/g, "").replace(/[.,](?=\d{3}(?!\d))/g, "").replace(",", "."));
  return /[-−]/.test(figure) ? -amount : amount;
}

/** Whether the figure went up, which is the way its digits roll. */
export function rose(before: string, after: string): boolean {
  return amountOf(after) > amountOf(before);
}
