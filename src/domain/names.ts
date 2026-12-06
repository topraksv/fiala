/** What a typed name, a tile's face and an address are, apart from where they are stored or drawn. */

/** Long enough for "Haftalık market — Kadıköy", short enough to stay on a card or a row. */
export const NAME_MAX = 60;

/**
 * What a typed name, or a note at its own `limit`, is stored as: whitespace runs folded to one space, ends
 * trimmed, cut at the limit by character rather than by UTF-16 unit, so an
 * emoji at the edge is kept or dropped whole. Half an emoji is dropped: the
 * field's own limit counts UTF-16 units, and a paste cut there can leave one.
 * `null` when nothing is left.
 */
export function nameFrom(input: string, limit = NAME_MAX): string | null {
  const whole = Array.from(input)
    .filter((char) => !/^[\uD800-\uDFFF]$/.test(char))
    .join("");
  const name = whole.replace(/\s+/g, " ").trim();
  if (name === "") return null;
  return Array.from(name).slice(0, limit).join("");
}

/** The letter a tile shows until it has a picture (`docs/UI.md` section 6). */
export function initialOf(name: string): string {
  return (Array.from(name)[0] ?? "").toLocaleUpperCase("tr-TR");
}

/**
 * Which of `count` tones a tile wears, from its record's id, so it holds on
 * every device and every launch until its record is given a colour of its own.
 */
export function tileTone(id: string, count: number): number {
  let sum = 0;
  for (let at = 0; at < id.length; at++) sum += id.charCodeAt(at);
  return sum % count;
}

/**
 * A shape check on an address: enough to catch a slip, and the server
 * decides the rest. The same pattern `send-feedback` holds a signed-out reply
 * address to, so nothing passes here that spends a send and is refused there.
 */
export function isEmail(email: string): boolean {
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email.trim());
}
