import { describe, expect, it } from "vitest";

import { chipColumns, TILE_WIDTH, WEEKDAY_TILE_WIDTH, tabLabelsFit, tileColumns } from "../../src/kit/ui/responsive";

describe("the floating tab bar's labels", () => {
  // Labels must render once to be measured, so "not measured" reads as fits.
  it("draws labels before anything has been measured", () => {
    expect(tabLabelsFit(0, 0)).toBe(true);
    expect(tabLabelsFit(0, 60)).toBe(true);
    expect(tabLabelsFit(48, 0)).toBe(true);
  });

  it("drops labels the moment their average stops clearing the average slot, and brings them back", () => {
    expect(tabLabelsFit(46, 60)).toBe(true);
    expect(tabLabelsFit(47, 60)).toBe(false);
    expect(tabLabelsFit(84, 120)).toBe(true);
  });
});

describe("a row of tiles under a larger system text size", () => {
  it("keeps three tiles on the narrowest phone at size 1 and drops columns as the size grows", () => {
    expect(tileColumns(288, 1, 3)).toBe(3);
    expect(tileColumns(358, 1.3, 3)).toBe(2);
    expect(tileColumns(358, 2, 3)).toBe(1);
  });

  it("never asks for more than it has, nor fewer than one", () => {
    expect(tileColumns(1180, 1, 3)).toBe(3);
    expect(tileColumns(100, 3, 2)).toBe(1);
    // A system that reports below 1 never widens a tile past its wanted count.
    expect(tileColumns(288, 0.8, 3, TILE_WIDTH)).toBe(3);
  });

  it("keeps a week on one row until a weekday's letters would break", () => {
    expect(tileColumns(288, 1, 7, WEEKDAY_TILE_WIDTH)).toBe(7);
    expect(tileColumns(358, 1.3, 7, WEEKDAY_TILE_WIDTH)).toBeLessThan(7);
  });
});

describe("the columns a phone's chips stand in", () => {
  const letters = (...names: string[]) => names.map((name) => name.length);

  it("shares one line alike where the longest name allows it, and else leaves names that fit it their own widths", () => {
    expect(chipColumns(letters("Gider", "Gelir"), 334, 1)).toBe(2);
    expect(chipColumns(letters("1", "5", "10", "15", "25", "28"), 334, 1)).toBe(6);
    expect(chipColumns(letters("7 gün", "30 gün", "1 yıl", "Tümü"), 334, 1)).toBe(4);
    expect(chipColumns(letters("Atanmamış", "Mehmet Ali", "Pamuk"), 334, 1)).toBe(3);
    expect(chipColumns(letters("Tümü", "Kıymetli Maden", "Borsa"), 334, 1)).toBe(0);
    expect(chipColumns(letters("Aylık", "Haftalık", "2 Haftada Bir"), 334, 1)).toBe(0);
  });

  it("fills its rows, and never strands the last choice where another count would not", () => {
    expect(chipColumns(letters("1 Ay", "3 Ay", "6 Ay", "12 Ay", "Yıl", "Özel"), 334, 1)).toBe(3);
    expect(chipColumns(Array(7).fill(4), 334, 1)).toBe(4);
    expect(chipColumns(Array(5).fill(5), 334, 1)).toBe(3);
    expect(chipColumns(Array(4).fill(8), 334, 1)).toBe(2);
  });

  it("gives columns up to a longer name and to a larger text size", () => {
    expect(chipColumns(letters("Kredi Kartı", "Banka Kartı", "Sanal Kart", "Dijital Cüzdan", "Nakit", "Otomatik Talimat", "EFT / Havale"), 334, 1)).toBe(2);
    expect(chipColumns(Array(6).fill(5), 334, 2)).toBe(2);
    expect(chipColumns([30, 4], 334, 1)).toBe(0);
  });
});
