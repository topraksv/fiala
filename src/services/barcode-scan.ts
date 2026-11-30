/**
 * The web has no scanner: a browser's camera needs a decoding library in the
 * page, which the phone app, where the code is read, does not need.
 * `barcode-scan.native.ts` is the phone's.
 */

export const canScan = false;

export function onScanned(_read: (code: string) => void): () => void {
  return () => {};
}

export async function launchScanner(): Promise<boolean> {
  return false;
}
