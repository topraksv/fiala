/**
 * The settings page every member shares (`docs/UI.md` section 12): its order, its headings and what needs a server
 * are here, and an app fills the slots.
 */

import type { ReactNode } from "react";

import { isSupabaseConfigured } from "../sync/supabase";
import { spacing, type } from "../../ui/theme";
import { tr } from "../../i18n/tr";
import { Card, Screen, SectionHeader } from "./components";
import { Appearance, SyncCard } from "./settings-blocks";
import { Body } from "./states";

export function SettingsPage({ greeting, own, device, account, help, footer }: {
  greeting: ReactNode;
  /** The app's own sections, each with its heading. */
  own?: ReactNode;
  /** Rows for what this device does (reminders, keep awake), drawn in one card; leave it out where none applies. */
  device?: ReactNode;
  /** The cards under "Hesap ve Güvenlik": the account's rows, then signing out in a card of its own. */
  account: ReactNode;
  /** The rows under "Yardım", drawn in one card. */
  help: ReactNode;
  footer: string;
}) {
  return (
    <Screen title={tr.tabs.settings} width="workspace">
      {greeting}
      {own}
      <SectionHeader>{tr.settings.appSection}</SectionHeader>
      <Appearance />
      {device ? <Card rows>{device}</Card> : null}
      {isSupabaseConfigured ? (
        <>
          <SectionHeader>{tr.settings.syncSection}</SectionHeader>
          <SyncCard />
          <SectionHeader>{tr.account.section}</SectionHeader>
          {account}
        </>
      ) : null}
      <SectionHeader>{tr.settings.helpSection}</SectionHeader>
      <Card rows>{help}</Card>
      <Body muted style={{ ...type.small, textAlign: "center", marginTop: spacing.md }}>{footer}</Body>
    </Screen>
  );
}
