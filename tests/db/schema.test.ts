import { getTableColumns, getTableName } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";

import { outbox, SYNCED_TABLES } from "../../src/parts/schema";
import { migratedDatabase } from "../helpers";

/**
 * `schema.ts` is what the code writes; the migrations are what a phone has.
 * Editing the one without running `npm run db:generate` compiles, passes every
 * other test, and fails on the first write on a device.
 */
describe("the schema and the migrations", () => {
  it.each([...Object.values(SYNCED_TABLES), outbox].map((table) => [getTableName(table), table] as const))(
    "agree on every column and index of %s",
    (name, table) => {
      const db = migratedDatabase();
      const onDisk = (db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map((column) => column.name);
      // Indexes made by CREATE INDEX, as drizzle-kit writes one for a unique column too.
      const config = getTableConfig(table);
      const indexes = (db.prepare(`PRAGMA index_list(${name})`).all() as { name: string; origin: string }[]).filter((index) => index.origin === "c").map((index) => index.name);
      db.close();
      expect(onDisk.sort()).toEqual(Object.values(getTableColumns(table)).map((column) => column.name).sort());
      expect(indexes.sort(), "an index the schema names and no migration made").toEqual(
        [...config.indexes.map((index) => index.config.name), ...config.columns.filter((column) => column.isUnique).map((column) => column.uniqueName)].sort(),
      );
    },
  );

  it("registers every synced table under its own name", () => {
    for (const [key, table] of Object.entries(SYNCED_TABLES)) expect(getTableName(table)).toBe(key);
  });
});
