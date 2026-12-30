/** Both viewers' window, in a file of its own: inside `photo-viewer.native.tsx`, `./photo-viewer` resolves to that file itself. */
import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import X from "lucide-react-native/icons/x";

import { tr } from "../../i18n/tr";
import { FadeModal } from "./dialog";
import { Press } from "./press";
import { circle, controlSize, iconSize, iconStroke, photoViewer, spacing } from "../../ui/theme";

export interface PhotoViewerProps {
  uri: string;
  /** What the photo is, said by a screen reader. */
  label: string;
  onClose: () => void;
}

/**
 * The black window and its close button. A Modal, so Escape and the phone's
 * back both reach `onClose`.
 */
export function PhotoViewerFrame({ label, onClose, children }: Omit<PhotoViewerProps, "uri"> & { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <FadeModal aria-label={label} onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: photoViewer.backdrop }}>
        {children}
        <View style={{ position: "absolute", top: insets.top + spacing.sm, right: Math.max(insets.right, spacing.sm) }}>
          <Press
            accessibilityRole="button"
            accessibilityLabel={tr.common.close}
            onPress={onClose}
            style={{
              width: controlSize.minimumTarget,
              height: controlSize.minimumTarget,
              borderRadius: circle(controlSize.minimumTarget),
              backgroundColor: photoViewer.chip,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <X accessible={false} size={iconSize.headerBack} color={photoViewer.ink} strokeWidth={iconStroke.regular} />
          </Press>
        </View>
      </View>
    </FadeModal>
  );
}
