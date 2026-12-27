/**
 * iOS plays its feedback generators and Android the system's own haptic constants; the web is a no-op.
 * Notification feedback is for an outcome, never for the press that started it.
 */

import * as Haptics from "expo-haptics";
import { Platform } from "react-native";

export type HapticKind = "none" | "light" | "selection" | "medium" | "success" | "warning" | "error";
type Played = Exclude<HapticKind, "none">;

// Native feedback is an enhancement: unsupported hardware must not turn a valid action into an unhandled rejection.
function feel(play: () => Promise<void>): void {
  void Promise.resolve().then(play).catch(() => {});
}

const PLAY: Record<Played, () => Promise<void>> = {
  light: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  medium: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
  selection: () => Haptics.selectionAsync(),
  success: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success),
  warning: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning),
  error: () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
};

/** The API levels that add a constant (`addedInSdk` in expo-haptics' `HapticsTypes.kt`): asked for below its level, it rejects. */
const ANDROID_11 = 30;
const ANDROID_14 = 34;

/**
 * The system constant Android plays for a kind, or `null`: where the constant is younger than the phone, and for a
 * warning, which the system has no constant for. Never `impactAsync` there: it drives the vibrator with a pattern
 * of expo's own.
 */
export function androidHaptic(kind: Played, apiLevel: number): Haptics.AndroidHaptics | null {
  const { Clock_Tick, Confirm, Gesture_Start, Long_Press, Reject, Segment_Tick } = Haptics.AndroidHaptics;
  switch (kind) {
    case "selection":
      return apiLevel >= ANDROID_14 ? Segment_Tick : Clock_Tick;
    case "success":
      return apiLevel >= ANDROID_11 ? Confirm : null;
    case "error":
      return apiLevel >= ANDROID_11 ? Reject : null;
    case "light":
      return apiLevel >= ANDROID_11 ? Gesture_Start : null;
    case "medium":
      return Long_Press;
    case "warning":
      return null;
  }
}

export function haptic(kind: HapticKind): void {
  if (kind === "none") return;
  if (Platform.OS === "ios") return feel(PLAY[kind]);
  if (Platform.OS !== "android") return;
  const constant = androidHaptic(kind, Platform.Version);
  if (constant != null) feel(() => Haptics.performAndroidHapticsAsync(constant));
}

export function lightTap(): void {
  haptic("light");
}

export function selectionTap(): void {
  haptic("selection");
}

export function mediumTap(): void {
  haptic("medium");
}

export function selectionTapIfChanged(previous: string | null | undefined, next: string): void {
  if (previous !== next) selectionTap();
}

export function successNotice(): void {
  haptic("success");
}

export function warningNotice(): void {
  haptic("warning");
}

export function errorNotice(): void {
  haptic("error");
}
