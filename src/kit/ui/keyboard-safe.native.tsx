/** Native half of the keyboard contract; web deliberately resolves keyboard-safe.tsx. */

import { useImperativeHandle, useRef, type ReactNode, type Ref } from "react";
import { StyleSheet, type ScrollViewInstance } from "react-native";
import { KeyboardAwareScrollView, KeyboardProvider, type KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import type { KeyboardSafeScrollViewProps } from "./keyboard-safe";
import { Scroller } from "./reveal";

/**
 * The controller follows the keyboard frame and the focused input, rather
 * than every form keeping its own KeyboardAvoidingView inset — which Android's
 * edge-to-edge layout no longer resizes for.
 */
export function KeyboardSafeScrollView({ ref, ...props }: KeyboardSafeScrollViewProps) {
  const view = useRef<ScrollViewInstance>(null);
  useImperativeHandle(ref, () => view.current!);
  // The focused field stays where the person was reading after the keyboard
  // closes; snapping the whole form back down is disorienting. The ref is
  // `ScrollView`'s, which `Screen` also gives `useScrollToTop`: the
  // controller's is a ScrollView with one method more, and only TypeScript's
  // invariance on a mutable ref refuses it.
  return (
    <Scroller value={{ view, room: Number(StyleSheet.flatten(props.contentContainerStyle)?.paddingBottom ?? 0) }}>
      <KeyboardAwareScrollView ref={view as Ref<KeyboardAwareScrollViewRef>} disableScrollOnKeyboardHide {...props} />
    </Scroller>
  );
}

/** Preloading can flash a keyboard on cold launch, so focus remains on demand. */
export function KeyboardSafeRoot({ children }: { children: ReactNode }) {
  return <KeyboardProvider preload={false}>{children}</KeyboardProvider>;
}
