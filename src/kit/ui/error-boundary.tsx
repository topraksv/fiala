/**
 * A screen that throws while drawing would unmount the whole tree to a blank page with no way back. This shows a
 * themed screen (it sits inside the theme) whose retry mounts the routes again. No crash report leaves the device
 * (`docs/PRIVACY.md`): the error reaches the console in development only.
 */

import { Component, type ReactNode } from "react";
import { View } from "react-native";
import TriangleAlert from "lucide-react-native/icons/triangle-alert";

import { tr } from "../../i18n/tr";
import { Button, EmptyState } from "../../ui/components";

/** `onShown` is told once the fallback is laid out: the launch screen leaves for it as it would for the routes.
 *  `onError` is for an app that keeps its own record on the device. */
export class ErrorBoundary extends Component<{ children: ReactNode; onShown?: () => void; onError?: (error: unknown) => void }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    if (__DEV__) console.error("error-boundary", error, info.componentStack);
    this.props.onError?.(error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View accessibilityRole="alert" accessibilityLiveRegion="assertive" style={{ flex: 1 }} onLayout={this.props.onShown}>
        <EmptyState
          icon={TriangleAlert}
          title={tr.errors.appCrashed}
          hint={tr.errors.appCrashedHint}
          action={<Button label={tr.common.retry} onPress={() => this.setState({ failed: false })} />}
        />
      </View>
    );
  }
}
