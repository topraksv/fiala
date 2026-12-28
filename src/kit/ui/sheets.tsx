/**
 * The two sheets a screen opens over itself: one only read, and one filled in and saved. Apart from `dialog.tsx`,
 * whose confirm the draft's guard asks with.
 */

import type { ReactNode } from "react";
import { Text, View } from "react-native";
import { tr } from "../../i18n/tr";
import { controlSize, pillButton, spacing, type, useTheme } from "../../ui/theme";
import { useModalAccessibility } from "./accessibility";
import { Button } from "./controls";
import { Actions, DialogShell } from "./dialog";
import { confirmDiscard } from "./dirty-exit";
import { interactionSurface } from "./interaction";
import { Press } from "./press";

/** What is only read, its way out in words beside the title. `detents` rests it at half height on a phone, for a long list. */
export function ReadSheet({ visible, ...sheetProps }: { title: string; visible: boolean; onClose: () => void; detents?: boolean; children: ReactNode }) {
  return visible ? <ReadPanel {...sheetProps} /> : null;
}

/** The way out of what is only read: the word, in the accent, at the end of the title's row. */
export function CloseWord({ onPress }: { onPress: () => void }) {
  const { palette } = useTheme();
  return (
    <Press
      accessibilityRole="button"
      accessibilityLabel={tr.common.close}
      onPress={onPress}
      style={(state) => ({
        ...interactionSurface(palette, state),
        minHeight: controlSize.minimumTarget,
        justifyContent: "center",
        paddingHorizontal: spacing.sm,
        // The words end where the panel's own do, and the target reaches past the row it stands in.
        marginVertical: -spacing.xs,
        marginRight: -spacing.sm,
        borderRadius: pillButton.radius,
      })}
    >
      <Text style={[type.heading, { color: palette.accentText }]}>{tr.common.close}</Text>
    </Press>
  );
}

function ReadPanel({ title, onClose, detents, children }: { title: string; onClose: () => void; detents?: boolean; children: ReactNode }) {
  const titleRef = useModalAccessibility(true);
  return (
    <DialogShell title={title} titleRef={titleRef} onDismiss={onClose} action={<CloseWord onPress={onClose} />} detents={detents}>
      {children}
    </DialogShell>
  );
}

interface FormSheetProps {
  title: string;
  /** One line under the title, for what the fields alone leave open. */
  message?: string;
  /** Beside the title: a control on the whole record, a product's star. */
  action?: ReactNode;
  /** The draft differs from what is saved: leaving asks first, whichever way. */
  dirty: boolean;
  onClose: () => void;
  onSave: () => void;
  saveLabel?: string;
  /** The save is running: the button shows it, and the sheet stays until it has answered. */
  saving?: boolean;
  /** Ahead of the row's other two: a red `IconButton`, or a `HoldButton`, which takes a line of its own. */
  deleteAction?: ReactNode;
  children: ReactNode;
}

/** What is filled in and saved: the delete, Vazgeç and Kaydet in one row, and a draft never lost without asking. */
export function FormSheet({ visible, ...form }: FormSheetProps & { visible: boolean }) {
  return visible ? <FormPanel {...form} /> : null;
}

function FormPanel({ title, message, action, dirty, onClose, onSave, saveLabel = tr.common.save, saving = false, deleteAction, children }: FormSheetProps) {
  const titleRef = useModalAccessibility(true);
  const close = () => {
    if (!saving) confirmDiscard(dirty, onClose);
  };
  return (
    <DialogShell title={title} message={message} action={action} titleRef={titleRef} onDismiss={close} dirty={dirty || saving}>
      {children}
      <Actions>
        {deleteAction ? <View style={{ marginRight: "auto" }}>{deleteAction}</View> : null}
        {/* The two stay together when a long delete takes the line. */}
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", flexShrink: 1, gap: spacing.sm }}>
          <Button label={tr.common.cancel} variant="ghost" disabled={saving} onPress={close} />
          <Button label={saveLabel} loading={saving} onPress={onSave} />
        </View>
      </Actions>
    </DialogShell>
  );
}
