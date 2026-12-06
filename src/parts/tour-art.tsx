/** Fiala's tour drawings (`docs/TASKS.md` F1.3), one per slide, and whether this account's cabinet already holds boxes. */

import { View, type DimensionValue } from "react-native";

import { readCabinet } from "../data/cabinet";
import { circle, personColors, radius, spacing, tour, useTheme, type Palette } from "../ui/theme";
import { Frame, Line } from "../kit/ui/tour-frame";

/** An account whose cabinet already holds boxes is not new. */
export async function holdsData(): Promise<boolean> {
  return (await readCabinet()).length > 0;
}

/** A box as Dolabım draws it: the product's tile, its name and what is left, and whose it is. */
function Box({ palette, owner, width, flag }: { palette: Palette; owner: string; width: DimensionValue; flag?: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.xs, borderRadius: radius.sm, backgroundColor: palette.surface }}>
      <View style={{ width: tour.block, height: tour.block, borderRadius: radius.sm, backgroundColor: palette.primarySoft }} />
      <View style={{ flex: 1, gap: spacing.xs }}>
        <Line width={width} color={palette.textSecondary} />
        {flag ? <Line width="30%" color={flag} /> : null}
      </View>
      <View style={{ width: tour.block, height: tour.block, borderRadius: circle(tour.block), backgroundColor: owner }} />
    </View>
  );
}


/** The scanner's corners around a code: four L marks, the code a grid of blocks. */
function Scan({ palette }: { palette: Palette }) {
  const corner = (top: boolean, left: boolean) => ({
    position: "absolute" as const,
    width: spacing.md,
    height: spacing.md,
    [top ? "top" : "bottom"]: 0,
    [left ? "left" : "right"]: 0,
    borderColor: palette.primary,
    [top ? "borderTopWidth" : "borderBottomWidth"]: tour.line / 2,
    [left ? "borderLeftWidth" : "borderRightWidth"]: tour.line / 2,
  });
  return (
    <View style={{ width: tour.art / 2, height: tour.art / 2, alignItems: "center", justifyContent: "center" }}>
      {[corner(true, true), corner(true, false), corner(false, true), corner(false, false)].map((style, at) => (
        <View key={at} style={style} />
      ))}
      <View style={{ flexDirection: "row", flexWrap: "wrap", width: tour.block * 2, gap: spacing.xs / 2 }}>
        {[1, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 0, 0, 1, 0, 1].map((on, at) => (
          <View key={at} style={{ width: (tour.block * 2 - spacing.xs * 1.5) / 4, aspectRatio: 1, borderRadius: spacing.xs / 4, backgroundColor: on ? palette.textStrong : palette.surface }} />
        ))}
      </View>
    </View>
  );
}

export function Artwork({ step, palette }: { step: number; palette: Palette }) {
  const people = Object.values(personColors[useTheme().scheme]);
  if (step === 0) {
    // Dolabım: boxes, each with its owner's colour.
    return (
      <Frame palette={palette}>
        <Box palette={palette} owner={people[4]!} width="55%" />
        <Box palette={palette} owner={people[0]!} width="40%" />
        <Box palette={palette} owner={people[6]!} width="65%" />
      </Frame>
    );
  }
  if (step === 1) {
    // The code read, and the fields it filled.
    return (
      <Frame palette={palette}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
          <Scan palette={palette} />
          <View style={{ flex: 1, gap: spacing.sm }}>
            {["70%", "45%", "55%"].map((width) => (
              <View key={width} style={{ padding: spacing.xs, borderRadius: radius.sm, backgroundColor: palette.surface }}>
                <Line width={width as DimensionValue} color={palette.textSecondary} />
              </View>
            ))}
          </View>
        </View>
      </Frame>
    );
  }
  if (step === 2) {
    // Durum: what has passed, what is coming, what is running low.
    return (
      <Frame palette={palette}>
        <Box palette={palette} owner={people[4]!} width="50%" flag={palette.error} />
        <Box palette={palette} owner={people[0]!} width="60%" flag={palette.warning} />
        <Box palette={palette} owner={people[6]!} width="35%" flag={palette.textMuted} />
      </Frame>
    );
  }
  // The household: its people, and the boxes they share.
  return (
    <Frame palette={palette}>
      <View style={{ flexDirection: "row", alignSelf: "center", marginBottom: spacing.xs }}>
        {[people[4]!, people[0]!, people[6]!].map((color, at) => (
          <View key={color} style={{ width: tour.mark, height: tour.mark, borderRadius: circle(tour.mark), marginLeft: at === 0 ? 0 : -spacing.sm, borderWidth: tour.line / 2, borderColor: palette.surfaceAlt, backgroundColor: color }} />
        ))}
      </View>
      <View style={{ gap: spacing.xs, padding: spacing.sm, borderRadius: radius.md, backgroundColor: palette.surface }}>
        <Line width="60%" color={palette.textStrong} />
        <Line width="40%" color={palette.textSecondary} />
      </View>
    </Frame>
  );
}
