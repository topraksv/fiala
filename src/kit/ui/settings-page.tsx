/**
 * The settings page every member shares (`docs/UI.md` section 12): its order, its headings, and every row the apps
 * have in common are here, so the three read alike; an app fills the slots with what only it has.
 */

import { useEffect, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";
import BookOpen from "lucide-react-native/icons/book-open";
import KeyRound from "lucide-react-native/icons/key-round";
import LogOut from "lucide-react-native/icons/log-out";
import MessageSquare from "lucide-react-native/icons/message-square";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import UserRoundPen from "lucide-react-native/icons/user-round-pen";

import { partOfDay } from "../domain/dates";
import { NAME_MAX } from "../domain/names";
import { isSupabaseConfigured } from "../sync/supabase";
import { authHero, spacing, type, useTheme } from "../../ui/theme";
import { tr } from "../../i18n/tr";
import { BrandMark } from "../../ui/brand";
import { Card, ListRow, Screen, SectionHeader } from "../../ui/components";
import { appError, appPrompt, Leave } from "./dialog";
import { Appearance, SyncCard } from "./settings-blocks";
import { Body } from "./states";
import { Tour, whenTourReady } from "./tour";

export interface PersonName {
  /** What the person goes by, `null` until they said. */
  name: string | null;
  /** Said again unchanged too: the name shown may be one a household or an older device holds. */
  onRename: (name: string) => Promise<unknown>;
}

export function SettingsPage({ person, picture, own, device, waiting, accountRows, signOut, localAccount, footer }: {
  person: Omit<PersonName, "onRename"> & Partial<PersonName>;
  /** In the mark's place beside the greeting: the person's own photo. */
  picture?: ReactNode;
  /** The app's own sections, each with its heading. */
  own?: ReactNode;
  /** Rows for what this device does (reminders, keep awake, the lock), drawn in one card; leave it out where none applies. */
  device?: ReactNode;
  /** `SyncCard`'s. */
  waiting?: number;
  /** Under the name and "Hesap Güvenliği". */
  accountRows?: ReactNode;
  /** `running` stands under the row while it works. */
  signOut: { onPress: () => void; description: string; busy?: ReactNode; running?: ReactNode };
  /** What ends a workspace that has no account behind it; without it such a device has no account section. */
  localAccount?: ReactNode;
  footer: string;
}) {
  const [touring, setTouring] = useState(false);
  return (
    <Screen title={tr.tabs.settings} width="workspace">
      <Greeting name={person.name} picture={picture} />
      {own}
      <SectionHeader>{tr.settings.appSection}</SectionHeader>
      <Appearance />
      {device ? <Card rows>{device}</Card> : null}
      {isSupabaseConfigured || localAccount ? (
        <>
          <SectionHeader>{tr.account.section}</SectionHeader>
          {isSupabaseConfigured ? <SyncCard waiting={waiting} /> : null}
          <Card rows>
            {person.onRename ? <NameRow name={person.name} onRename={person.onRename} /> : null}
            {isSupabaseConfigured ? <ListRow icon={KeyRound} title={tr.account.security} subtitle={tr.account.securityDesc} chevron onPress={() => router.push("/account-security")} /> : null}
            {accountRows}
          </Card>
          <Card rows testID="account-sign-out-card">
            <View testID="account-sign-out-action">
              <ListRow icon={LogOut} title={tr.account.signOut} subtitle={signOut.description} chevron={!signOut.busy} right={signOut.busy} onPress={signOut.busy ? undefined : signOut.onPress} />
            </View>
            {signOut.running}
          </Card>
          {isSupabaseConfigured ? null : localAccount}
        </>
      ) : null}
      <SectionHeader>{tr.settings.helpSection}</SectionHeader>
      <Card rows testID="settings-feedback">
        <ListRow icon={BookOpen} title={tr.tour.replay} subtitle={tr.tour.replayDesc} chevron onPress={() => whenTourReady(() => setTouring(true))} />
        <ListRow icon={ShieldCheck} title={tr.legal.title} subtitle={tr.legal.subtitle} chevron onPress={() => router.push("/privacy")} />
        <ListRow icon={MessageSquare} title={tr.feedback.title} subtitle={tr.feedback.settingsDesc} chevron onPress={() => router.push("/feedback")} />
      </Card>
      <Body muted style={{ ...type.small, textAlign: "center", marginTop: spacing.md }}>{footer}</Body>
      <Leave>{touring ? <Tour onClose={() => setTouring(false)} /> : null}</Leave>
    </Screen>
  );
}

/** Under the page's own title, so the tabs keep one title line. The tab stays mounted, so the hour is read again on the hour. */
function Greeting({ name, picture }: { name: string | null; picture?: ReactNode }) {
  const { palette } = useTheme();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const next = new Date(now);
    next.setHours(now.getHours() + 1, 0, 0, 0);
    const timer = setTimeout(() => setNow(new Date()), next.getTime() - now.getTime());
    return () => clearTimeout(timer);
  }, [now]);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.md }}>
      {picture ?? <BrandMark height={authHero.mark} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text accessibilityRole="header" aria-level={2} style={[type.heading, { color: palette.textStrong }]}>
          {tr.settings.greeting[partOfDay(now)]}
        </Text>
        <Body muted style={type.small}>{name ? tr.settings.welcomeName(name) : tr.settings.welcome}</Body>
      </View>
    </View>
  );
}

/** What the person goes by, put right wherever it stands: here, and on an app's own page about them. */
export function NameRow({ name, onRename }: PersonName) {
  const rename = async () => {
    const typed = await appPrompt(tr.settings.name, tr.settings.nameMessage, { confirmLabel: tr.common.save, initialValue: name ?? "", maxLength: NAME_MAX });
    if (typed != null) await onRename(typed).catch(() => appError(tr.errors.saveFailed));
  };
  return <ListRow icon={UserRoundPen} title={tr.settings.name} subtitle={name ?? tr.settings.nameMissing} chevron onPress={() => void rename()} />;
}
