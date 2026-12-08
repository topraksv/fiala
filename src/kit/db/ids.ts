import * as Crypto from "expo-crypto";

/** One id for a row two devices make alike: SHA-256 of its natural key as a UUID, version 8, apart from v7's. */
export async function deterministicId(naturalKey: string): Promise<string> {
  const h = [...(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, naturalKey)).slice(0, 32)];
  h[12] = h[16] = "8";
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}
