/** Fiala's write parts: what a tombstone keeps, and what an undo unmakes. */

import { describe, expect, it } from "vitest";

import { scrubTombstone, unmade } from "../../src/db/write-parts";

const ID = "019f6bba-2c65-7ea8-a6c9-96d891155e01";

describe("a tombstone", () => {
  it("keeps no words and no choice, but its ids, parents and file", () => {
    const gone = { id: ID, deletedAt: "2026-10-25T00:00:00.000Z" };
    expect(scrubTombstone("tags", { ...gone, cabinetId: "me", name: "Ağrı" })).toEqual({ ...gone, cabinetId: "me", name: "" });
    expect(scrubTombstone("locations", { ...gone, name: "Annemin evi" })).toEqual({ ...gone, name: "" });
    expect(scrubTombstone("products", { ...gone, photoId: "p", starred: true, wanted: true })).toMatchObject({ photoId: "p", name: "", starred: false, wanted: false });
    expect(scrubTombstone("packages", { ...gone, productId: "x", photoId: "p", unit: "tablet", note: "Mutfak" })).toMatchObject({ productId: "x", photoId: "p", unit: "tablet", note: null, personId: null, checkAskedAt: null });
    expect(scrubTombstone("package_changes", { ...gone, packageId: "b", changes: '{"note":"x"}' })).toEqual({ ...gone, packageId: "b", changes: "{}" });
    expect(scrubTombstone("documents", { ...gone, fileId: "f", title: "Reçete" })).toMatchObject({ fileId: "f", title: "", reference: null });
    expect(scrubTombstone("dose_plans", { ...gone, productId: "x", instructions: "Tok" })).toEqual({ ...gone, productId: "x", instructions: null });
    expect(scrubTombstone("settings", { ...gone, value: "1" }), "a row with no words is left whole").toEqual({ ...gone, value: "1" });
    expect(unmade("tags", { id: ID, name: "Ağrı" }), "only a document an undo unmakes loses its file").toEqual({ id: ID, name: "Ağrı" });
    expect(unmade("documents", { id: ID, fileId: "f", fileType: "pdf", byteSize: 1 })).toEqual({ id: ID, fileId: null, fileType: null, byteSize: null });
    expect(scrubTombstone("tags", { id: ID, deletedAt: null, name: "Ağrı" }), "a live row is left whole").toEqual({ id: ID, deletedAt: null, name: "Ağrı" });
  });
});
