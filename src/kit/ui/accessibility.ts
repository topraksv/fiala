/** Focus behavior for modal surfaces. */

import { createContext, useContext, useEffect, useRef, type RefObject } from "react";
import { AccessibilityInfo, findNodeHandle, Platform, type ViewInstance } from "react-native";

function moveAccessibilityFocus(target: ViewInstance | null): void {
  if (!target) return;
  if (Platform.OS === "web") {
    (target as unknown as { focus?: () => void }).focus?.();
    return;
  }
  const handle = findNodeHandle(target);
  if (handle != null) AccessibilityInfo.setAccessibilityFocus(handle);
}

function focusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [contenteditable="true"], [role="button"], [role="checkbox"], [role="option"], [role="radio"], [role="slider"], [role="spinbutton"], [role="switch"], [role="tab"]'),
  ).filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.hasAttribute("disabled") &&
      element.getAttribute("aria-disabled") !== "true" &&
      element.getClientRects().length > 0,
  );
}

/**
 * react-native-web holds focus inside a modal for as long as it is drawn, its way out included, and once it is gone
 * gives it to `opener`: what a person typed into the page meanwhile was lost. A leaving modal lets focus go, and
 * what was chosen since is not taken back. The trap listens on the document, which hears a focus after the window.
 */
function letFocusGo(modal: HTMLElement, opener: HTMLElement | null): () => void {
  let chosen: HTMLElement | null = null;
  const hold = (event: FocusEvent) => {
    const { target } = event;
    if (!(target instanceof HTMLElement) || modal.contains(target)) return;
    if (modal.isConnected) {
      chosen = target;
      return event.stopPropagation();
    }
    stop();
    if (chosen !== opener && target === opener) chosen?.focus();
  };
  const stop = () => window.removeEventListener("focus", hold, true);
  window.addEventListener("focus", hold, true);
  return stop;
}

/** What a sheet is told by the `Leave` around it (`dialog.tsx`): that it is on its way out, and whom to tell once it has gone. */
export const Held = createContext<{ leaving: boolean; gone: () => void }>({ leaving: false, gone: () => {} });

/**
 * Moves focus to a modal's heading when it opens, keeps Tab inside it on the
 * web, and gives focus back to what had it when it closes; `open` is false from
 * the moment it starts to leave. `heading` is false for a prompt, whose field
 * takes focus itself; `returnTo` is the control that opened it, which a phone's
 * screen reader has no other way to go back to.
 */
export function useModalAccessibility(shown: boolean, focusKey?: unknown, { heading = true, returnTo }: { heading?: boolean; returnTo?: RefObject<ViewInstance | null> } = {}): RefObject<ViewInstance | null> {
  const open = !useContext(Held).leaving && shown;
  const titleRef = useRef<ViewInstance>(null);
  const stopLetting = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!open) return;
    stopLetting.current?.();
    const web = Platform.OS === "web" && typeof document !== "undefined";
    const opener = returnTo?.current;
    const previous = web ? (document.activeElement as HTMLElement | null) : null;
    const modal = web ? (titleRef.current as unknown as HTMLElement | null)?.closest<HTMLElement>('[aria-modal="true"]') ?? null : null;
    // The web modal exists by the time this runs; a delayed focus would let the
    // browser's own autofocus win and then steal focus back from a quick Tab.
    if (heading && web) moveAccessibilityFocus(titleRef.current);
    const timer = heading && !web ? setTimeout(() => moveAccessibilityFocus(titleRef.current), 40) : undefined;
    const trapFocus = web
      ? (event: KeyboardEvent) => {
          if (event.key !== "Tab" || !modal) return;
          if (Array.from(document.querySelectorAll('[aria-modal="true"]')).at(-1) !== modal) return;
          const focusable = focusableElements(modal);
          const active = document.activeElement as HTMLElement | null;
          const index = active ? focusable.indexOf(active) : -1;
          const leaving = index === focusable.length - 1 || (index === 0 && event.shiftKey);
          const outside = !active || !modal.contains(active) || active === (titleRef.current as unknown as HTMLElement);
          if (!leaving && !outside) return;
          event.preventDefault();
          (event.shiftKey ? focusable.at(-1) : focusable[0])?.focus();
        }
      : null;
    if (trapFocus) document.addEventListener("keydown", trapFocus, true);
    return () => {
      if (timer != null) clearTimeout(timer);
      if (trapFocus) document.removeEventListener("keydown", trapFocus, true);
      if (modal?.isConnected) stopLetting.current = letFocusGo(modal, previous);
      setTimeout(() => {
        // Focus a person already moved elsewhere in the same tick stays where they put it.
        const active = web ? (document.activeElement as HTMLElement | null) : null;
        const moved = active != null && active !== document.body && active !== document.documentElement && !modal?.contains(active);
        if (moved) return;
        if (opener) moveAccessibilityFocus(opener);
        else previous?.focus?.();
      }, 0);
    };
  }, [open, focusKey, heading, returnTo]);

  return titleRef;
}
