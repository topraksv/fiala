import { useCallback, useEffect, useState } from "react";
import { Platform, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import * as LocalAuthentication from "expo-local-authentication";
import Bell from "lucide-react-native/icons/bell";
import BookOpen from "lucide-react-native/icons/book-open";
import CircleQuestionMark from "lucide-react-native/icons/circle-question-mark";
import CircleUserRound from "lucide-react-native/icons/circle-user-round";
import DatabaseBackup from "lucide-react-native/icons/database-backup";
import House from "lucide-react-native/icons/house";
import KeyRound from "lucide-react-native/icons/key-round";
import LocateFixed from "lucide-react-native/icons/locate-fixed";
import LogOut from "lucide-react-native/icons/log-out";
import MapPin from "lucide-react-native/icons/map-pin";
import MessageSquare from "lucide-react-native/icons/message-square";
import ShieldCheck from "lucide-react-native/icons/shield-check";
import EyeOff from "lucide-react-native/icons/eye-off";
import ScanFace from "lucide-react-native/icons/scan-face";

import { useSession } from "../../kit/auth/session";
import { useHouseholds, usePeople, useSettings } from "../../data/hooks";
import { profileChoice } from "../../data/settings";
import { partOfDay } from "../../kit/domain/dates";
import { tr } from "../../i18n/tr";
import { REMINDER_DEFAULTS, REMINDER_HOURS, readReminderPreferences, saveReminderHour, saveReminderMuted, saveReminderNames, type ReminderPreferences } from "../../services/reminder-preferences";
import { REMINDER_GROUPS, type ReminderGroup } from "../../domain/reminders";
import { disableReminders, enableReminders, remindersAvailable, replanReminders, savePrivacy } from "../../kit/services/reminders";
import { forgetPlace, readLocationOn, readPlace, saveLocationOn } from "../../services/guide";
import { kv } from "../../kit/services/kv";
import { isSupabaseConfigured } from "../../kit/sync/supabase";
import { lockName } from "../../kit/services/app-lock";
import { LOCK_KEY } from "../../parts/identity";
import { BrandMark } from "../../ui/brand";
import { PersonMark } from "../../ui/named-choices";
import { Body, Card, ChoiceTile, ListRow, Screen, SectionHeader, ToggleRow } from "../../ui/components";
import { appError } from "../../kit/ui/dialog";
import { authHero, controlSize, spacing, type, useTheme } from "../../ui/theme";
import { radioGroupKeys } from "../../kit/ui/keys";
import { leaveAccount } from "../../kit/ui/operation-wait";
import { TourModal } from "../../kit/ui/tour";
import { Appearance, SyncCard } from "../../kit/ui/settings-blocks";

/** Cards of rows, each a mark, a name, a line and its control at the trailing edge (`docs/UI.md`
 *  section 1); what changes the account lives a row away, on Hesap Güvenliği. */
export default function SettingsScreen() {
  const settings = useSettings();
  const people = usePeople();
  // The account is greeted as its own cabinet knows it.
  const own = useHouseholds().me;
  const me = people.data.find((person) => person.id === profileChoice(settings.data, "me", own, people.data));
  const [touring, setTouring] = useState(false);
  return (
    <Screen title={tr.tabs.settings} width="workspace">
      <Greeting me={me} />
      <Card rows>
        <ListRow icon={CircleUserRound} title={tr.profile.title} subtitle={tr.profile.row} chevron onPress={() => router.push("/profile")} />
        <ListRow icon={House} title={tr.households.row} subtitle={tr.households.rowHint} chevron onPress={() => router.push("/households")} />
      </Card>
      <SectionHeader>{tr.settings.appSection}</SectionHeader>
      <Appearance />
      {remindersAvailable ? <Reminders /> : null}
      <PharmacyPreferences />
      {isSupabaseConfigured ? (
        <>
          <SectionHeader>{tr.settings.syncSection}</SectionHeader>
          <SyncCard />
        </>
      ) : null}
      <Card rows>
        <ListRow icon={DatabaseBackup} title={tr.dataPrivacy.title} subtitle={tr.dataPrivacy.row} chevron onPress={() => router.push("/data-privacy")} />
        <ListRow icon={ShieldCheck} title={tr.legal.title} subtitle={tr.legal.subtitle} chevron onPress={() => router.push("/privacy")} />
      </Card>
      {isSupabaseConfigured ? (
        <>
          <SectionHeader>{tr.account.section}</SectionHeader>
          <Card rows>
            <ListRow icon={KeyRound} title={tr.account.security} subtitle={tr.account.securityDesc} chevron onPress={() => router.push("/account-security")} />
            {Platform.OS === "web" ? null : <AppLock />}
          </Card>
          <Card rows>
            <ListRow icon={LogOut} title={tr.account.signOut} subtitle={tr.account.signOutDescription} chevron onPress={() => void leaveAccount()} />
          </Card>
        </>
      ) : null}
      {/* Last: the rows here that change nothing, and a person looking for
          them is looking for the bottom of the page. */}
      <SectionHeader>{tr.help.title}</SectionHeader>
      <Card rows>
        <ListRow icon={CircleQuestionMark} title={tr.help.title} subtitle={tr.help.row} chevron onPress={() => router.push("/help")} />
        <ListRow icon={BookOpen} title={tr.tour.replay} subtitle={tr.tour.replayDesc} chevron onPress={() => setTouring(true)} />
        <ListRow icon={MessageSquare} title={tr.feedback.title} subtitle={tr.feedback.settingsDesc} chevron onPress={() => router.push("/feedback")} />
      </Card>
      <Body muted style={{ fontSize: type.small.fontSize, textAlign: "center", marginTop: spacing.md }}>{tr.settings.footer}</Body>
      {touring ? <TourModal onClose={() => setTouring(false)} /> : null}
    </Screen>
  );
}

/**
 * The phone's own reminders (`docs/TASKS.md` F1.24, F1.29): the permission is
 * asked from the first switch alone; the rest shows once it is on.
 */
function Reminders() {
  const me = useSession((s) => s.userId);
  const [preferences, setPreferences] = useState<ReminderPreferences | null>(null);
  useEffect(() => void readReminderPreferences().then(setPreferences, () => setPreferences(REMINDER_DEFAULTS)), []);
  if (!preferences) return null;
  const { on, hour, muted } = preferences;
  // A failure shows what is stored again.
  const failed = () => {
    void readReminderPreferences().then(setPreferences, () => {});
    void appError(tr.errors.saveFailed);
  };
  // Drawn at once, and put back to what the phone ended with: refused, or failed.
  const turn = (next: boolean) => {
    setPreferences({ ...preferences, on: next });
    (next ? enableReminders(me) : disableReminders().then(() => false)).then(
      (allowed) => {
        if (next && !allowed) {
          setPreferences({ ...preferences, on: false });
          void appError(tr.reminders.denied);
        }
      },
      failed,
    );
  };
  const change = (next: Partial<ReminderPreferences>, save: Promise<void>) => {
    setPreferences({ ...preferences, ...next });
    save.then(() => replanReminders(me)).catch(failed);
  };
  const mute = (group: ReminderGroup) => (said: boolean) => {
    const next = said ? muted.filter((each) => each !== group) : [...muted, group];
    change({ muted: next }, saveReminderMuted(next));
  };
  return (
    <>
      <SectionHeader>{tr.reminders.title}</SectionHeader>
      <Card rows>
        <ToggleRow icon={Bell} title={tr.reminders.title} subtitle={tr.reminders.hint} value={on} onValueChange={turn} />
        {on ? (
          <>
            <ToggleRow icon={EyeOff} title={tr.reminders.names} subtitle={tr.reminders.namesHint} value={preferences.names} onValueChange={(names) => change({ names }, savePrivacy(!names, () => saveReminderNames(names)))} />
            {(Object.keys(REMINDER_GROUPS) as ReminderGroup[]).map((group) => (
              <ToggleRow key={group} title={tr.reminders.groups[group]} value={!muted.includes(group)} onValueChange={mute(group)} />
            ))}
          </>
        ) : null}
      </Card>
      {on ? (
        <Card>
          <Body style={{ marginBottom: spacing.sm }}>{tr.reminders.hour}</Body>
          <View role="radiogroup" {...radioGroupKeys()} accessibilityLabel={tr.reminders.hour} style={{ flexDirection: "row", gap: spacing.sm }}>
            {REMINDER_HOURS.map((offered) => (
              <ChoiceTile key={offered} label={tr.reminders.at(offered)} selected={hour === offered} minHeight={controlSize.minimumTarget} onPress={() => change({ hour: offered }, saveReminderHour(offered))} />
            ))}
          </View>
        </Card>
      ) : null}
    </>
  );
}

/**
 * The app lock (`docs/TASKS.md` F1.30), named for the sensor the phone has; the
 * neutral name covers the frame before the hardware answers. On this device
 * only, as Helix keeps it.
 */
function AppLock() {
  const [label, setLabel] = useState<string>(tr.lock.name);
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void kv.get(LOCK_KEY).then((value) => alive && setOn(value === "true"), () => alive && setOn(false));
    void LocalAuthentication.supportedAuthenticationTypesAsync().then(
      (types) =>
        alive &&
        setLabel(
          lockName({
            ios: Platform.OS === "ios",
            facial: types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION),
            fingerprint: types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT),
          }),
        ),
      // An unreadable sensor list keeps the neutral name, already right.
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);
  const turn = (next: boolean) => {
    setOn(next);
    kv.set(LOCK_KEY, String(next)).catch(() => {
      setOn(!next);
      void appError(tr.errors.saveFailed);
    });
  };
  return <ToggleRow icon={ScanFace} title={label} subtitle={tr.lock.hint} value={on === true} disabled={on === null} onValueChange={turn} />;
}

/** Under the page's own title, so the tabs keep one title line. The tab stays mounted, so the
 *  hour is read again on the hour. The account's person, once chosen (F1.28), is greeted by
 *  name, their picture in place of the mark. */
function Greeting({ me }: { me?: Parameters<typeof PersonMark>[0]["person"] }) {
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
      {me ? <PersonMark person={me} size={authHero.mark} /> : <BrandMark height={authHero.mark} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text accessibilityRole="header" aria-level={2} style={[type.heading, { color: palette.textStrong }]}>
          {me ? tr.settings.named(tr.settings.greeting[partOfDay(now)], me.name) : tr.settings.greeting[partOfDay(now)]}
        </Text>
        <Body muted>{tr.settings.welcome}</Body>
      </View>
    </View>
  );
}

/** F5.10: the place is the one last chosen on Eczaneler, read again each time the tab comes back. */
function PharmacyPreferences() {
  const [locationOn, setLocationOn] = useState(true);
  const [place, setPlace] = useState<{ province: string; district: string | null } | null>(null);
  useFocusEffect(
    useCallback(() => {
      let live = true;
      void Promise.all([readLocationOn(), readPlace()]).then(([on, saved]) => {
        if (!live) return;
        setLocationOn(on);
        setPlace(saved);
      });
      return () => {
        live = false;
      };
    }, []),
  );
  return (
    <>
      <SectionHeader>{tr.settings.pharmacySection}</SectionHeader>
      <Card rows>
        <ToggleRow
          icon={LocateFixed}
          title={tr.settings.useLocation}
          subtitle={tr.settings.useLocationHint}
          value={locationOn}
          onValueChange={(on) => {
            setLocationOn(on);
            void saveLocationOn(on);
          }}
        />
        <ListRow
          icon={MapPin}
          title={tr.settings.defaultPlace}
          subtitle={place ? `${place.province} · ${place.district ?? tr.pharmacies.noDistrict}` : tr.settings.noDefaultPlace}
          chevron
          onPress={() => router.push("/pharmacies")}
        />
        {place ? (
          <ListRow
            title={tr.settings.forgetPlace}
            onPress={() => {
              setPlace(null);
              void forgetPlace();
            }}
          />
        ) : null}
      </Card>
    </>
  );
}
