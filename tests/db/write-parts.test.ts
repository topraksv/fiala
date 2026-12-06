/** Fiala's write parts: what a tombstone keeps, and what an undo unmakes. */

import { describe, expect, it } from "vitest";

import { asStored, unmade } from "../../src/parts/write-parts";

const ID = "019f6bba-2c65-7ea8-a6c9-96d891155e01";

describe("a tombstone", () => {
  it("keeps no words and no choice, but its ids, parents and file", () => {
    const gone = { id: ID, deletedAt: "2026-10-25T00:00:00.000Z" };
    expect(asStored("tags", { ...gone, cabinetId: "me", name: "Ağrı" })).toEqual({ ...gone, cabinetId: "me", name: "" });
    expect(asStored("locations", { ...gone, name: "Annemin evi" })).toEqual({ ...gone, name: "" });
    expect(asStored("products", { ...gone, photoId: "p", starred: true, wanted: true })).toMatchObject({ photoId: "p", name: "", starred: false, wanted: false });
    expect(asStored("packages", { ...gone, productId: "x", photoId: "p", unit: "tablet", note: "Mutfak" })).toMatchObject({ productId: "x", photoId: "p", unit: "tablet", note: null, personId: null, checkAskedAt: null });
    expect(asStored("package_changes", { ...gone, packageId: "b", changes: '{"note":"x"}' })).toEqual({ ...gone, packageId: "b", changes: "{}" });
    expect(asStored("documents", { ...gone, fileId: "f", title: "Reçete" })).toMatchObject({ fileId: "f", title: "", reference: null });
    expect(asStored("dose_plans", { ...gone, productId: "x", instructions: "Tok" })).toEqual({ ...gone, productId: "x", instructions: null });
    expect(asStored("settings", { ...gone, value: "1" }), "a row with no words is left whole").toEqual({ ...gone, value: "1" });
    expect(unmade("tags", { id: ID, name: "Ağrı" }), "only a document an undo unmakes loses its file").toEqual({ id: ID, name: "Ağrı" });
    expect(unmade("documents", { id: ID, fileId: "f", fileType: "pdf", byteSize: 1 })).toEqual({ id: ID, fileId: null, fileType: null, byteSize: null });
    expect(asStored("tags", { id: ID, deletedAt: null, name: "Ağrı" }), "a live row is left whole").toEqual({ id: ID, deletedAt: null, name: "Ağrı" });
  });
});
