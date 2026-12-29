/**
 * Two to four views of one screen on a single track, the chosen one under the
 * tab bar's own knob: a tap sends it there, a drag carries it.
 */

import { useRef, useState } from "react";
import { StyleSheet, Text, View, type ViewInstance } from "react-native";

import { radioChoice } from "./controls";
import { FOCUS_BOX } from "./focus-ring";
import { selectionTap } from "./haptics";
import { interactionSurface } from "./interaction";
import { radioGroupKeys } from "./keys";
import { Press } from "./press";
import { slotsFor } from "./stretch";
import { Knob, KNOB_TRACK, useKnob } from "./tab-bar";
import { borderWidth, glass, segmented, spacing, type, useTheme } from "../../ui/theme";

// The touch target is taller than what is drawn, and both grow with a name that wraps.
const KNOB_INSET = (segmented.minHeight - segmented.knob.height) / 2;
const TRACK_INSET = KNOB_INSET - segmented.padding;

export function Segmented<T extends string>({ label, options, chosen, onChoose, disabled = false }: {
  label: string;
  options: readonly { id: T; name: string }[];
  chosen: T;
  onChoose: (id: T) => void;
  disabled?: boolean;
}) {
  const { palette, scheme } = useTheme();
  const dark = scheme === "dark";
  const view = useRef<ViewInstance>(null);
  const [width, setWidth] = useState(0);
  const track = Math.max(0, width - segmented.padding * 2);
  const slot = track / options.length;
  const slots = slotsFor(options.map(() => 0), track);
  const index = options.findIndex((option) => option.id === chosen);
  const { knob, over } = useKnob({
    view,
    padding: segmented.padding,
    chosen: index,
    centres: slots.centres,
    slot,
    drop: (at) => {
      const next = options[at];
      if (!next || next.id === chosen) return;
      selectionTap();
      onChoose(next.id);
    },
  });
  return (
    <View
      ref={view}
      role="radiogroup"
      accessibilityLabel={label}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      {...radioGroupKeys()}
      {...(disabled ? null : knob.panHandlers)}
      style={[{ flexDirection: "row", minHeight: segmented.minHeight, paddingHorizontal: segmented.padding }, KNOB_TRACK]}
    >
      <View
        style={{
          position: "absolute",
          top: TRACK_INSET,
          bottom: TRACK_INSET,
          left: 0,
          right: 0,
          borderRadius: segmented.radius,
          borderCurve: "continuous",
          borderWidth: borderWidth.outline,
          borderColor: palette.controlBorder,
          backgroundColor: dark ? segmented.trackDark : palette.surfaceAlt,
        }}
      />
      {slot > 0 && index >= 0 ? (
        <Knob
          knob={knob}
          slots={slots}
          at={over ?? index}
          inset={KNOB_INSET}
          left={segmented.padding}
          corner={segmented.knob.radius}
          white={segmented.knobAlpha}
          solid={{ backgroundColor: dark ? segmented.knobSolidDark : glass.light.solid }}
        />
      ) : null}
      {options.map((option, at) => {
        const selected = option.id === chosen;
        const lit = (over ?? index) === at;
        const { onPress, ...radio } = radioChoice({ label: option.name, selected, disabled, onPress: () => onChoose(option.id) });
        return (
          <Press
            key={option.id}
            {...radio}
            onPress={() => knob.press(onPress)}
            onPressIn={() => selected && knob.hold(true)}
            onPressOut={() => knob.hold(false)}
            style={{ flex: 1, minWidth: 0, justifyContent: "center", paddingHorizontal: segmented.padding, paddingVertical: KNOB_INSET + spacing.xs }}
          >
            {(state) => (
              <>
                <View
                  {...FOCUS_BOX}
                  style={[StyleSheet.absoluteFill, { top: KNOB_INSET, bottom: KNOB_INSET, borderRadius: segmented.knob.radius, borderCurve: "continuous" }, interactionSurface(palette, state, { enabled: !disabled && !lit })]}
                />
                <Text style={[type.button, { textAlign: "center", color: !disabled && (lit || state.hovered || state.pressed) ? palette.text : palette.textSecondary }]}>{option.name}</Text>
              </>
            )}
          </Press>
        );
      })}
    </View>
  );
}
