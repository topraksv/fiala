/**
 * How a page's form ends, in every app (`docs/UI.md` section 9): the save across the whole width, what else the form
 * can do under it, and the way out last. A sheet and a card that opens inside a page end in `Actions` instead.
 */

import type { ReactNode } from "react";
import { View } from "react-native";
import { router, type Href } from "expo-router";

import { spacing } from "../../ui/theme";
import { tr } from "../../i18n/tr";
import { Button } from "./controls";
import { navigateBack } from "./navigation";

export function FormActions({ label = tr.common.save, onSave, loading, disabled, back, onCancel, testID, children }: {
  label?: string;
  onSave: () => void;
  /** Set on a save that takes time: the button works and answers. */
  loading?: boolean;
  disabled?: boolean;
  /** The page's own `back`, which a form with typed changes answers first. */
  back?: Href;
  /** In place of `back`, where leaving is more than going back. */
  onCancel?: () => void;
  /** The save button's. */
  testID?: string;
  /** A second way to save, between the two. */
  children?: ReactNode;
}) {
  const leave = onCancel ?? (back == null ? null : () => navigateBack(router, back));
  return (
    <View style={{ width: "100%", gap: spacing.sm, marginBottom: spacing.md }}>
      <Button testID={testID} label={label} onPress={onSave} loading={loading} disabled={disabled} />
      {children}
      {leave ? <Button label={tr.common.cancel} variant="ghost" disabled={loading} onPress={leave} /> : null}
    </View>
  );
}
