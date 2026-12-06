/** The parts every tour's drawing is made of: a skeleton line and the screen's frame. */

import type { ReactNode } from "react";
import { View, type DimensionValue } from "react-native";

import { circle, radius, spacing, tour, type Palette } from "../../ui/theme";

/** A skeleton line of text: a width, and the ink it stands for. */
export function Line({ width, color }: { width: DimensionValue; color: string }) {
  return <View style={{ width, height: tour.line, borderRadius: circle(tour.line), backgroundColor: color }} />;
}

export function Frame({ palette, children }: { palette: Palette; children: ReactNode }) {
  return (
    <View
      accessible={false}
      style={{
        height: tour.art,
        overflow: "hidden",
        borderRadius: radius.lg,
        backgroundColor: palette.surfaceAlt,
        padding: spacing.md,
        justifyContent: "center",
        gap: spacing.xs,
        marginBottom: spacing.lg,
      }}
    >
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, height: tour.line, backgroundColor: palette.primary }} />
      {children}
    </View>
  );
}
