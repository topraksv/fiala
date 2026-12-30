/**
 * Where something is typed: the field with its name, its error and what answers it as it is filled (the e-mail's
 * tick and domains, the password's strength), the code's boxes, and the rows a field heads. Apart from
 * `components.tsx`, which re-exports it.
 */

import { type ComponentProps, type ReactNode, type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Animated, Easing, Platform, type PressableStateCallbackType, type StyleProp, StyleSheet, Text, TextInput, type TextInputInstance, type TextInputProps, type TextStyle, useWindowDimensions, View, type ViewStyle } from "react-native";
import { borderWidth, checkMark, chip, circle, codeBox, controlSize, field, fieldTick, iconSize, iconStroke, maxFontScale, motion, offset, type Palette, radius, spacing, strengthMeter, type, useTheme, weight } from "../../ui/theme";
import { chipPill } from "./controls";
import { emailDomains, emailIsWhole, passwordIsShort, passwordStrength, springOver, withEmailDomain } from "./control-rules";
import { FOCUS_BOX } from "./focus-ring";
import { errorNotice, selectionTap, successNotice } from "./haptics";
import { curve, useReducedMotion, useSpringTo } from "./motion";
import { Press } from "./press";
import { alphaHex, interactionSurface } from "./interaction";
import { announce } from "./states";
import Check from "lucide-react-native/icons/check";
import Eye from "lucide-react-native/icons/eye";
import EyeOff from "lucide-react-native/icons/eye-off";
import Search from "lucide-react-native/icons/search";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";
import { tr } from "../../i18n/tr";
import { useRotatingPlaceholder } from "./placeholders";

const ON_UI = Platform.OS !== "web";

/**
 * A field's trailing button: a round-ended target the field's own height less a gap, so the web gets the
 * 44 points `hitSlop` would not give it. The password's eye and the price's calculator share it.
 */
export function fieldAccessoryStyle(palette: Palette, state: PressableStateCallbackType): ViewStyle {
  return {
    position: "absolute",
    right: spacing.xs,
    top: spacing.xs,
    bottom: spacing.xs,
    width: controlSize.minimumTarget,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    ...interactionSurface(palette, state),
  };
}

/** The eye shuts, changes while it is shut, and opens; pressed again meanwhile, it finishes first. */
function PasswordEye({ hidden, onPress }: { hidden: boolean; onPress: () => void }) {
  const { palette } = useTheme();
  const reducedMotion = useReducedMotion();
  const [lid] = useState(() => new Animated.Value(1));
  const shutting = useRef(false);
  const Icon = hidden ? Eye : EyeOff;
  const blink = () => {
    if (reducedMotion) return onPress();
    if (shutting.current) return;
    shutting.current = true;
    const half = (toValue: number, easing: (t: number) => number) => Animated.timing(lid, { toValue, duration: motion.blink.half, easing, useNativeDriver: ON_UI });
    half(motion.blink.squash, Easing.in(Easing.quad)).start(() => {
      shutting.current = false;
      onPress();
      half(1, Easing.out(Easing.quad)).start();
    });
  };
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={hidden ? tr.a11y.showPassword : tr.a11y.hidePassword}
      onPress={blink}
      round
      style={(state) => fieldAccessoryStyle(palette, state)}
    >
      <Animated.View style={{ transform: [{ scaleY: lid }] }}>
        <Icon accessible={false} size={iconSize.control} color={palette.textSecondary} strokeWidth={iconStroke.regular} />
      </Animated.View>
    </Press>
  );
}

function fieldStyle(palette: Palette, { focused, invalid, floats, trailing, editable, multiline, grow }: { focused: boolean; invalid: boolean; floats: boolean; trailing: boolean; editable: boolean; multiline: boolean; grow: number }): TextStyle {
  const edge = focused || invalid ? borderWidth.selected : borderWidth.outline;
  // Its edge comes out of the padding, so the text stays where it is as the edge thickens.
  const box: TextStyle = floats
    ? { minHeight: field.float.height * grow, paddingTop: field.float.padTop * grow - edge, paddingBottom: field.float.padBottom * grow - edge }
    : { minHeight: field.height, paddingVertical: spacing.md - edge };
  return {
    ...box,
    ...(multiline ? { minHeight: field.multiline * grow, textAlignVertical: "top" } : null),
    // One line stands centred in its box; many start at the top, and as far under the name.
    ...(multiline && floats ? { paddingTop: (field.float.padTop + spacing.xs) * grow - edge } : null),
    // A phone ends a placeholder too long for its one line in an ellipsis by itself; a browser cuts it mid-letter.
    ...(ON_UI || multiline ? null : ({ textOverflow: "ellipsis" } as object)),
    // A border rather than the design base's inset shadow, which Android can drop from a TextInput.
    borderWidth: edge,
    borderColor: invalid ? palette.error : focused ? palette.focus : palette.controlBorder,
    borderRadius: field.radius,
    paddingLeft: field.padX - edge,
    paddingRight: (trailing ? controlSize.minimumTarget + spacing.md : field.padX) - edge,
    color: editable ? palette.text : palette.textSecondary,
    backgroundColor: palette.surfaceAlt,
    fontWeight: weight.regular,
    fontSize: type.field.fontSize,
  };
}

/** A name above what it names, where it cannot lie inside: a code's boxes, and the price field, which draws it over its own box. */
export function FieldLabel({ children }: { children: string }) {
  const { palette } = useTheme();
  return <Text style={[type.label, { color: palette.textSecondary, marginBottom: spacing.xs + offset.tight }]}>{children}</Text>;
}

const FLOAT_LABEL = { dataSet: { floatLabel: "true" } } as object;

// A browser that fills a saved address tells the page only once it is touched: until then React holds an empty
// value and the label would lie across the text. The input's own placeholder is gone by then, so CSS answers.
if (!ON_UI && typeof document !== "undefined" && !document.getElementById("kit-float-label")) {
  const style = document.createElement("style");
  style.id = "kit-float-label";
  style.textContent = `:is(input,textarea):not(:placeholder-shown) + [data-float-label]{transform:translateY(${-field.float.lift}px) scale(${field.float.scale}) !important;}`;
  document.head.append(style);
}

/** The field's name: inside it while it is empty and at rest, small along its top edge from then on. The input carries it for a screen reader. */
function FloatingLabel({ text, up, grow, trailing, onRest }: { text: string; up: boolean; grow: number; trailing: boolean; onRest: (up: boolean) => void }) {
  const { palette } = useTheme();
  const reducedMotion = useReducedMotion();
  const [rise] = useState(() => new Animated.Value(up ? 1 : 0));
  const was = useRef(up);
  useEffect(() => {
    const same = was.current === up;
    was.current = up;
    if (reducedMotion) return rise.setValue(up ? 1 : 0);
    if (same) return;
    const animation = Animated.timing(rise, { toValue: up ? 1 : 0, duration: field.float.duration, easing: curve(field.float.ease), useNativeDriver: ON_UI });
    animation.start(({ finished }) => {
      if (finished) onRest(up);
    });
    return () => animation.stop();
  }, [rise, up, reducedMotion, onRest]);
  return (
    <Animated.View
      {...FLOAT_LABEL}
      aria-hidden
      style={{
        position: "absolute",
        left: field.padX,
        right: trailing ? controlSize.minimumTarget + spacing.md : field.padX,
        top: field.float.labelTop * grow,
        pointerEvents: "none",
        transformOrigin: "left top",
        transform: [
          { translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [0, -field.float.lift * grow] }) },
          { scale: rise.interpolate({ inputRange: [0, 1], outputRange: [1, field.float.scale] }) },
        ],
      }}
    >
      <Text numberOfLines={1} style={[type.field, { color: palette.textSecondary }]}>
        {text}
      </Text>
    </Animated.View>
  );
}

/** Shown once the address is whole. The accent, as every check mark. */
function EmailTick({ whole }: { whole: boolean }) {
  const { palette } = useTheme();
  const [arrival] = useState(() => new Animated.Value(whole ? 1 : 0));
  useSpringTo(arrival, whole ? 1 : 0);
  return (
    <View aria-hidden style={{ position: "absolute", right: spacing.md, top: 0, bottom: 0, justifyContent: "center", pointerEvents: "none" }}>
      <Animated.View
        style={{
          width: fieldTick.size,
          height: fieldTick.size,
          borderRadius: circle(fieldTick.size),
          backgroundColor: palette[checkMark.fill],
          alignItems: "center",
          justifyContent: "center",
          opacity: arrival,
          transform: [{ scale: arrival.interpolate({ inputRange: [0, 1], outputRange: [fieldTick.from, 1] }) }],
        }}
      >
        <Check accessible={false} size={iconSize.compact} color={palette[checkMark.ink]} strokeWidth={iconStroke.mark} />
      </Animated.View>
    </View>
  );
}

function DomainChips({ value, onPick }: { value: string; onPick: (address: string) => void }) {
  const { palette } = useTheme();
  const domains = emailDomains(value);
  if (domains.length === 0) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: spacing.xs + offset.tight, marginTop: spacing.xs }}>
      {domains.map((domain) => (
        <Press
          key={domain}
          accessibilityRole="button"
          accessibilityLabel={`@${domain}`}
          onPress={() => {
            selectionTap();
            onPick(withEmailDomain(value, domain));
          }}
          style={{ minHeight: chip.height, justifyContent: "center" }}
        >
          {(state) => (
            <View {...FOCUS_BOX} style={chipPill(palette, state, false)}>
              <Text style={[type.button, { color: palette.textSecondary }]}>{`@${domain}`}</Text>
            </View>
          )}
        </Press>
      ))}
    </View>
  );
}

const SEGMENTS = [0, 1, 2, 3] as const;

/** Four segments filling to the password's strength; the line under them says it in words. */
function StrengthMeter({ value }: { value: string }) {
  const { palette } = useTheme();
  const reducedMotion = useReducedMotion();
  const level = passwordStrength(value);
  const [filled] = useState(() => new Animated.Value(level));
  useEffect(() => {
    if (reducedMotion) return filled.setValue(level);
    const animation = Animated.timing(filled, { toValue: level, duration: strengthMeter.duration, easing: curve(motion.webEase), useNativeDriver: ON_UI });
    animation.start();
    return () => animation.stop();
  }, [filled, level, reducedMotion]);
  const color = level <= 1 ? palette.error : level === 2 ? palette.warning : palette.success;
  return (
    <View aria-hidden style={{ flexDirection: "row", gap: strengthMeter.gap, marginTop: spacing.sm }}>
      {SEGMENTS.map((at) => (
        <View key={at} style={{ flex: 1, height: strengthMeter.height, borderRadius: strengthMeter.radius, backgroundColor: palette.surfaceStrong, overflow: "hidden" }}>
          <Animated.View
            style={{
              height: strengthMeter.height,
              backgroundColor: color,
              transformOrigin: "left",
              transform: [{ scaleX: filled.interpolate({ inputRange: [at, at + 1], outputRange: [0, 1], extrapolate: "clamp" }) }],
            }}
          />
        </View>
      ))}
    </View>
  );
}

function strengthLine(value: string): string {
  const { short, weak, fair, good, strong } = tr.auth.passwordStrength;
  const level = passwordStrength(value);
  if (level === 0) return tr.auth.passwordHint;
  if (passwordIsShort(value)) return short;
  return [weak, fair, good, strong][level - 1]!;
}

function CapsLockLine() {
  const { palette } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs + offset.tight, marginTop: spacing.xs }}>
      <TriangleAlert accessible={false} size={iconSize.compact} color={palette.warningText} strokeWidth={iconStroke.regular} />
      <Text accessibilityLiveRegion="polite" style={[type.small, { color: palette.warningText }]}>
        {tr.auth.capsLock}
      </Text>
    </View>
  );
}

/** A refused field shaking its head: the style to spread on it, and the trigger. Where motion is reduced its edge and its line say it alone. */
export function useShake(): { style: { transform: { translateX: Animated.Value }[] }; shake: () => void } {
  const reducedMotion = useReducedMotion();
  const [aside] = useState(() => new Animated.Value(0));
  const shake = useCallback(() => {
    if (reducedMotion) return;
    aside.setValue(0);
    const duration = motion.settle / motion.shake.length;
    Animated.sequence(motion.shake.map((toValue) => Animated.timing(aside, { toValue, duration, easing: Easing.inOut(Easing.quad), useNativeDriver: ON_UI }))).start();
  }, [aside, reducedMotion]);
  return { style: { transform: [{ translateX: aside }] }, shake };
}

/**
 * Shakes, and is felt, when an error arrives while what is typed stands still: a refused save. One that comes
 * with a keystroke is a form correcting as the person types, and only shows its line.
 */
function useRefusal(error: string | null | undefined, value: string | undefined) {
  const { style, shake } = useShake();
  const last = useRef({ error, value });
  useEffect(() => {
    const before = last.current;
    last.current = { error, value };
    if (!error || before.error || before.value !== value) return;
    errorNotice();
    shake();
  }, [error, value, shake]);
  return style;
}

/**
 * A code an e-mail carries (`otp_length` in `supabase/config.toml`). Offered
 * above the keyboard: iOS reads it from Mail, and Android's autofill from the
 * notification where its service does.
 */
export const CODE_LENGTH = 6;
const CODE_FIELD = {
  autoCapitalize: "none",
  autoCorrect: false,
  keyboardType: "number-pad",
  autoComplete: "one-time-code",
  textContentType: "oneTimeCode",
  maxLength: CODE_LENGTH,
  placeholder: "••••••",
} as const;

/** What an e-mail address field asks of the keyboard and the browser's autofill. */
export const EMAIL_FIELD = {
  autoCapitalize: "none",
  autoCorrect: false,
  keyboardType: "email-address",
  autoComplete: "email",
  textContentType: "emailAddress",
  placeholder: tr.placeholders.email,
} as const;

/** Whether caps lock is on, as a browser's key events tell it, and the handlers that read them. A phone's say nothing, so it stays off there. */
function useCapsLock(asked: boolean, onKeyPress: TextInputProps["onKeyPress"]): { on: boolean; keys: Pick<TextInputProps, "onKeyPress"> } {
  const [on, setOn] = useState(false);
  if (!asked || ON_UI) return { on: false, keys: { onKeyPress } };
  const read = (event: { nativeEvent: unknown }) => setOn((event.nativeEvent as Partial<KeyboardEvent>).getModifierState?.("CapsLock") === true);
  const keys = {
    onKeyPress: (event: Parameters<NonNullable<typeof onKeyPress>>[0]) => {
      read(event);
      onKeyPress?.(event);
    },
    // react-native-web hands it to the element, where a release of the key itself is heard; React Native's types know none.
    onKeyUp: read,
  };
  return { on, keys };
}

type FieldProps = TextInputProps & {
  ref?: Ref<TextInputInstance>;
  label?: string;
  error?: string | null;
  secure?: boolean;
  /** A new password's: a meter and a line under it, and on the web a line while caps lock is on. */
  strength?: boolean;
  /** An address's: a tick once it is whole, and the common domains after its "@". */
  suggest?: "email";
  examples?: readonly string[];
};

/** The placeholder a field shows now: its rotating example or its own, and nothing while its name lies there. */
function usePlaceholder({ examples, placeholder, value = "" }: FieldProps, clear: boolean): string | undefined {
  const sample = useRotatingPlaceholder(examples ?? [], examples != null && value === "" && clear);
  // A blank rather than none: the web's label reads from it whether the field holds anything.
  if (!clear) return " ";
  return examples ? sample : placeholder;
}

/** Refused, or a new password still too short: its line says so in the quiet ink, and only this says it to a screen reader. */
const cannotBeSent = ({ error, strength, value }: FieldProps): boolean => !!error || (!!strength && !!value && passwordIsShort(value));

/** What answers a field from under it: the meter, the error or the strength in words, caps lock, and the domains. */
function FieldFoot({ value, error, strength, suggest, capsLock, onPick }: Pick<FieldProps, "error" | "strength" | "suggest"> & { value: string; capsLock: boolean; onPick: (address: string) => void }) {
  const { palette } = useTheme();
  return (
    <>
      {strength ? <StrengthMeter value={value} /> : null}
      {/* Above the error, which arrives as the field is left: under it they would move from beneath the press that left it. */}
      {suggest ? <DomainChips value={value} onPick={onPick} /> : null}
      {error ? <FieldError text={error} /> : null}
      {strength && !error ? (
        <Text accessibilityLiveRegion="polite" style={[type.small, { color: palette.textSecondary, marginTop: spacing.xs }]}>
          {strengthLine(value)}
        </Text>
      ) : null}
      {capsLock ? <CapsLockLine /> : null}
    </>
  );
}

/**
 * A field: its name inside it, which floats to the top edge once there is text or focus; the quiet fill with an
 * edge that thickens to the focus colour; an error under it read out as it appears; and an eye on a password.
 * `examples` is the rotating placeholder (`placeholders.ts`), shown while the field is empty and, under a
 * floating name, only once that has risen out of its way. A caller's
 * `style` places the field, or the input itself where there is no name, error or anything else around it: pass
 * `error={null}`, not nothing, on a field that may refuse, or the first refusal would remount what is being typed in.
 * `maxLength` counts characters, as `nameFrom`
 * stores them: the input's own counts UTF-16 units, which stopped a name of
 * emoji at half its length, so it only bounds a paste at twice that.
 */
export function TextField(field: FieldProps) {
  const { ref, style, label, error, secure, strength, suggest, examples: _examples, maxLength, onChangeText, ...props } = field;
  const { palette } = useTheme();
  const reducedMotion = useReducedMotion();
  // The label and its room grow with the person's text size, or a large one would lie across what is typed.
  const grow = Math.max(1, useWindowDimensions().fontScale);
  const input = useRef<TextInputInstance>(null);
  useImperativeHandle(ref, () => input.current as TextInputInstance);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(true);
  const { value = "" } = props;
  const floats = label != null;
  const up = focused || value !== "";
  const [risen, setRisen] = useState(up);
  const placeholder = usePlaceholder(field, !floats || (focused && (risen || reducedMotion)));
  const shaken = useRefusal(error, props.value);
  const capsLock = useCapsLock(strength === true, props.onKeyPress);
  const change = (text: string) => onChangeText?.(maxLength == null ? text : Array.from(text).slice(0, maxLength).join(""));
  const trailing = secure === true || suggest != null;
  const wrapped = [floats, error !== undefined, trailing, strength].some(Boolean);
  const drawn = (
    <TextInput
      // It cannot be quieter: on the field's fill over the bare ground it reads 4.65:1 at worst.
      placeholderTextColor={palette.textMuted}
      autoCapitalize="sentences"
      accessibilityLabel={label}
      {...props}
      {...(secure ? { secureTextEntry: hidden } : null)}
      ref={input}
      maxLength={maxLength == null ? undefined : maxLength * 2}
      onChangeText={change}
      placeholder={placeholder}
      aria-invalid={cannotBeSent(field)}
      {...capsLock.keys}
      onFocus={(event) => {
        setFocused(true);
        props.onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        props.onBlur?.(event);
      }}
      style={[fieldStyle(palette, { focused, invalid: !!error, floats, trailing, editable: props.editable !== false, multiline: props.multiline === true, grow }), wrapped ? null : style]}
    />
  );
  if (!wrapped) return drawn;
  return (
    <View style={style as StyleProp<ViewStyle>}>
      <Animated.View style={shaken}>
        {drawn}
        {floats ? <FloatingLabel text={label} up={up} grow={grow} trailing={trailing} onRest={setRisen} /> : null}
        {secure ? <PasswordEye hidden={hidden} onPress={() => setHidden(!hidden)} /> : null}
        {suggest ? <EmailTick whole={emailIsWhole(value)} /> : null}
      </Animated.View>
      <FieldFoot
        value={value}
        error={error}
        strength={strength}
        suggest={suggest}
        capsLock={focused && capsLock.on}
        onPick={(address) => {
          change(address);
          input.current?.focus();
        }}
      />
    </View>
  );
}

/** Under a field, once what it holds cannot be sent. */
export function FieldError({ text }: { text: string }) {
  const { palette } = useTheme();
  useEffect(() => announce(text), [text]);
  return (
    <Text accessibilityLiveRegion="polite" style={[type.small, { color: palette.errorText, marginTop: spacing.xs }]}>
      {text}
    </Text>
  );
}

/** A digit just typed lands from a little larger; one that was there when the field opened stands still. */
function CodeDigit({ digit, lands }: { digit: string; lands: boolean }) {
  const { palette } = useTheme();
  const reducedMotion = useReducedMotion();
  const [landing] = useState(() => new Animated.Value(lands && !reducedMotion ? 0 : 1));
  useEffect(() => {
    const animation = Animated.spring(landing, { toValue: 1, useNativeDriver: ON_UI, ...springOver(codeBox.popMs) });
    animation.start();
    return () => animation.stop();
  }, [landing]);
  return (
    <Animated.View
      style={{
        opacity: landing.interpolate({ inputRange: [0, 1], outputRange: [codeBox.popOpacity, 1] }),
        transform: [{ scale: landing.interpolate({ inputRange: [0, 1], outputRange: [codeBox.pop, 1] }) }],
      }}
    >
      <Text maxFontSizeMultiplier={maxFontScale.measuredBox} style={[type.keypad, { color: palette.text, fontWeight: weight.semibold }]}>
        {digit}
      </Text>
    </Animated.View>
  );
}

const CODE_SLOTS = Array.from({ length: CODE_LENGTH }, (_, at) => at);
const CODE_GAPS = (CODE_LENGTH - 1) * codeBox.gap;

/**
 * The code an e-mail carries, a box a digit, with a ring that travels to the one being typed. One clear input
 * lies over them all, so a paste, the keyboard's offered code and a screen reader each meet a single field. The boxes
 * give up width on a narrow phone rather than run off it.
 */
export function CodeField({ ref, value, onChangeText, label, error, style, ...props }: Omit<TextInputProps, "value" | "onChangeText"> & { ref?: Ref<TextInputInstance>; value: string; onChangeText: (value: string) => void; label?: string; error?: string | null }) {
  const { palette } = useTheme();
  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState(false);
  const [width, setWidth] = useState(0);
  const last = CODE_LENGTH - 1;
  const at = Math.min(value.length, last);
  const [slot] = useState(() => new Animated.Value(at));
  const [ringShown] = useState(() => new Animated.Value(0));
  useSpringTo(slot, at);
  useSpringTo(ringShown, focused && width > 0 ? 1 : 0);
  const shaken = useRefusal(error, value);
  const box = Math.max(0, (width - CODE_GAPS) / CODE_LENGTH);
  return (
    <View style={style as StyleProp<ViewStyle>}>
      {label ? <FieldLabel>{label}</FieldLabel> : null}
      <Animated.View style={[{ width: "100%", maxWidth: CODE_LENGTH * codeBox.width + CODE_GAPS, alignSelf: "center" }, shaken]}>
        <View aria-hidden onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ flexDirection: "row", gap: codeBox.gap }}>
          {CODE_SLOTS.map((slotAt) => (
            <View
              key={slotAt}
              style={{
                flex: 1,
                height: codeBox.height,
                borderRadius: codeBox.radius,
                backgroundColor: palette.surfaceAlt,
                borderWidth: error ? borderWidth.selected : borderWidth.outline,
                borderColor: error ? palette.error : palette.controlBorder,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {value[slotAt] ? <CodeDigit key={value[slotAt]} digit={value[slotAt]} lands={typed && slotAt === value.length - 1} /> : null}
            </View>
          ))}
          <Animated.View
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: box,
              height: codeBox.height,
              borderRadius: codeBox.radius,
              borderWidth: codeBox.ring,
              borderColor: palette.focus,
              boxShadow: `0 0 0 ${codeBox.halo}px ${palette.focus}${alphaHex(codeBox.haloAlpha)}`,
              opacity: ringShown,
              transform: [{ translateX: slot.interpolate({ inputRange: [0, last], outputRange: [0, last * (box + codeBox.gap)] }) }],
            }}
          />
        </View>
        <TextInput
          {...CODE_FIELD}
          {...props}
          ref={ref}
          value={value}
          placeholder={undefined}
          accessibilityLabel={props.accessibilityLabel ?? label ?? tr.auth.code}
          aria-invalid={error ? true : undefined}
          // Room for a code pasted with a space in it; only its digits are kept.
          maxLength={CODE_LENGTH * 2}
          caretHidden
          selectionColor="transparent"
          onChangeText={(text) => {
            const digits = text.replace(/\D/g, "").slice(0, CODE_LENGTH);
            // A seventh digit would send a refused code again.
            if (digits === value) return;
            if (digits.length === CODE_LENGTH && value.length < CODE_LENGTH) successNotice();
            setTyped(true);
            onChangeText(digits);
          }}
          onFocus={(event) => {
            setFocused(true);
            props.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            props.onBlur?.(event);
          }}
          // iOS sends no touch to a view at no opacity, so there only the ink is clear. A browser paints its own autofill over that.
          style={[StyleSheet.absoluteFill, { fontSize: type.field.fontSize, color: "transparent", opacity: ON_UI ? 1 : 0 }]}
        />
      </Animated.View>
      {error ? <FieldError text={error} /> : null}
    </View>
  );
}

/** A text field with a lens inside its leading edge, over the list it filters. */
export function SearchField(props: TextInputProps & { examples?: readonly string[] }) {
  const { palette } = useTheme();
  return (
    <View style={{ marginBottom: spacing.sm }}>
      <TextField {...props} style={{ paddingLeft: field.padX + iconSize.control + spacing.sm }} />
      <View accessible={false} style={{ position: "absolute", left: field.padX, top: 0, bottom: 0, justifyContent: "center", pointerEvents: "none" }}>
        <Search accessible={false} size={iconSize.control} color={palette.textSecondary} strokeWidth={iconStroke.regular} />
      </View>
    </View>
  );
}

/**
 * The add row atop a list: the field takes the width and its buttons follow
 * at its height. Enter adds and keeps the keyboard up; React Native
 * Web reads `blurOnSubmit` and not `submitBehavior`, so the older prop.
 */
export function QuickAddRow({ children, ...field }: ComponentProps<typeof TextField> & { children: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
      <TextField blurOnSubmit={false} returnKeyType="done" style={{ flex: 1, minWidth: 0 }} {...field} />
      {children}
    </View>
  );
}
