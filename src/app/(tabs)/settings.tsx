import { useCallback, useEffect, useState } from "react";
import { Platform, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import * as LocalAuthentication from "expo-local-authentication";
import Bell from "lucide-react-native/icons/bell";
import CircleUserRound from "lucide-react-native/icons/circle-user-round";
import DatabaseBackup from "lucide-react-native/icons/database-backup";
import House from "lucide-react-native/icons/house";
import LocateFixed from "lucide-react-native/icons/locate-fixed";
import MapPin from "lucide-react-native/icons/map-pin";
import EyeOff from "lucide-react-native/icons/eye-off";
import ScanFace from "lucide-react-native/icons/scan-face";

import { useSession } from "../../kit/auth/session";
import { useHouseholds, useMemberName, usePeople, useSettings } from "../../data/hooks";
import { profileChoice } from "../../data/settings";
import { tr } from "../../i18n/tr";
import { REMINDER_DEFAULTS, REMINDER_HOURS, readReminderPreferences, saveReminderHour, saveReminderMuted, saveReminderNames, type ReminderPreferences } from "../../services/reminder-preferences";
import { REMINDER_GROUPS, type ReminderGroup } from "../../domain/reminders";
import { disableReminders, enableReminders, remindersAvailable, replanReminders, savePrivacy } from "../../kit/services/reminders";
import { forgetPlace, readLocationOn, readPlace, saveLocationOn } from "../../services/guide";
import { kv } from "../../kit/services/kv";
import { isSupabaseConfigured } from "../../kit/sync/supabase";
import { lockName } from "../../kit/services/app-lock";
import { LOCK_KEY } from "../../parts/identity";
import { PersonMark } from "../../ui/named-choices";
import { Body, Card, ListRow, SectionHeader, ToggleRow } from "../../ui/components";
import { appError } from "../../kit/ui/dialog";
import { authHero, spacing } from "../../ui/theme";
import { leaveAccount } from "../../kit/ui/operation-wait";
import { SettingsPage } from "../../kit/ui/settings-page";
import { useWaitingRecords } from "../../kit/ui/waiting-records";
import { Chips } from "../../kit/ui/tiles";

/** The family's settings page, with Fiala's sections and rows in it (`docs/UI.md` section 12). */
export default function SettingsScreen() {
  const settings = useSettings();
  const people = usePeople();
  // The account is pictured as its own cabinet knows it.
  const own = useHouseholds().me;
  const me = people.data.find((person) => person.id === profileChoice(settings.data, "me", own, people.data));
  const dataRow = <ListRow icon={DatabaseBackup} title={tr.dataPrivacy.title} subtitle={tr.dataPrivacy.row} chevron onPress={() => router.push("/data-privacy")} />;
  return (
    <SettingsPage
      // Changed on Profil, the page about the person, and nowhere else.
      person={{ name: useMemberName() }}
      picture={me ? <PersonMark person={me} size={authHero.mark} /> : undefined}
      own={
        <>
          <Card rows>
            <ListRow icon={CircleUserRound} title={tr.profile.title} subtitle={tr.profile.row} chevron onPress={() => router.push("/profile")} />
            <ListRow icon={House} title={tr.households.row} subtitle={tr.households.rowHint} chevron onPress={() => router.push("/households")} />
            {/* A device with no account has no account section to hold it. */}
            {isSupabaseConfigured ? null : dataRow}
          </Card>
          <PharmacyPreferences />
        </>
      }
      device={
        Platform.OS === "web" && !remindersAvailable ? undefined : (
          <>
            {Platform.OS === "web" ? null : <AppLock />}
            {remindersAvailable ? <Reminders /> : null}
          </>
        )
      }
      accountRows={dataRow}
      waiting={useWaitingRecords()}
      signOut={{ onPress: () => void leaveAccount(), description: tr.account.signOutDescription }}
      footer={tr.settings.footer}
    />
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
    <View>
      <ToggleRow icon={Bell} title={tr.reminders.title} subtitle={tr.reminders.hint} value={on} onValueChange={turn} />
      {on ? (
        <>
          <ToggleRow icon={EyeOff} title={tr.reminders.names} subtitle={tr.reminders.namesHint} value={preferences.names} onValueChange={(names) => change({ names }, savePrivacy(!names, () => saveReminderNames(names)))} />
          {(Object.keys(REMINDER_GROUPS) as ReminderGroup[]).map((group) => (
            <ToggleRow key={group} title={tr.reminders.groups[group]} value={!muted.includes(group)} onValueChange={mute(group)} />
          ))}
          <View style={{ gap: spacing.sm, paddingBottom: spacing.md }}>
            <Body>{tr.reminders.hour}</Body>
            <Chips
              label={tr.reminders.hour}
              options={REMINDER_HOURS.map((offered) => ({ id: offered, name: tr.reminders.at(offered) }))}
              chosen={hour as (typeof REMINDER_HOURS)[number]}
              onChoose={(offered) => change({ hour: offered }, saveReminderHour(offered))}
            />
          </View>
        </>
      ) : null}
    </View>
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
