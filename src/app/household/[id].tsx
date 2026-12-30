/**
 * A household's people (`docs/TASKS.md` F2.3, F2.2): who is in it and as
 * what, for its owner the invitations, a role changed and a member removed,
 * what changed lately, its photo, and last the way out: the owner deletes it,
 * anyone else leaves. Gital's `src/ui/members-sheet.tsx` as a pushed screen,
 * since Fiala reaches it from Ayarlar and from "Hangi Hane?" rather than from
 * a list's header.
 */

import { useCallback, useState } from "react";
import { Text, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import Eye from "lucide-react-native/icons/eye";
import Link from "lucide-react-native/icons/link";
import LogOut from "lucide-react-native/icons/log-out";
import Pencil from "lucide-react-native/icons/pencil";
import Share from "lucide-react-native/icons/share";
import UserMinus from "lucide-react-native/icons/user-minus";

import { removeMember, renameNamed, setMemberRole, setPhoto, type Activity as Entry, type Household, type Member } from "../../data/cabinet";
import { useActivity, useHouseholds, useLocations, useMemberName, usePeople } from "../../data/hooks";
import { setMemberName } from "../../data/settings";
import { deleteRows, undoRows } from "../../kit/db/mutations";
import { tr } from "../../i18n/tr";
import { shareText } from "../../kit/services/share";
import { syncNow } from "../../sync/engine";
import { cancelInvites, createInvite, inviteLink, listOffers, offerCabinet, type InviteRole } from "../../sync/sharing";
import { Body, Button, Card, ChoiceTile, IconButton, ListRow, Notice, ReadFailed, Screen, SectionHeader, TextField } from "../../ui/components";
import { appError, appPrompt } from "../../kit/ui/dialog";
import { selectionTap } from "../../kit/ui/haptics";
import { HoldButton } from "../../kit/ui/hold-button";
import { radioGroupKeys } from "../../kit/ui/keys";
import { RowMotion } from "../../kit/ui/layout-motion";
import { navigateBack } from "../../kit/ui/navigation";
import { changeLines, PersonMark, useWriter } from "../../ui/named-choices";
import { PhotoField } from "../../kit/ui/photo-field";
import { controlSize, personMark, radius, spacing, type, useTheme } from "../../ui/theme";
import { showNotice, showUndo } from "../../kit/ui/undo";

const ROLES: readonly InviteRole[] = ["editor", "viewer"];
const nameOf = (member: Member) => member.name || tr.sharing.unnamed;

export default function HouseholdScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { me, households } = useHouseholds();
  const household = households.data.find((each) => each.id === id);
  if (!household || !me) {
    // Left, removed or deleted since the link was opened: said, not a blank page.
    return (
      <Screen back="/households" title={households.updatedAt == null ? undefined : tr.households.title}>
        {households.status === "error" ? <ReadFailed queries={[households]} /> : households.updatedAt == null || !me ? null : <Notice tone="error" text={tr.households.notFound} />}
      </Screen>
    );
  }
  const owner = household.ownerId === me;
  const mine = household.members.find((member) => member.userId === me);

  const rename = async () => {
    const name = (await appPrompt(tr.sharing.rename, "", { confirmLabel: tr.common.save, initialValue: household.name, maxLength: 60 }))?.trim();
    if (name && name !== household.name) await renameNamed("cabinets", household.id, name).catch(() => appError(tr.errors.saveFailed));
  };
  // Its rows stay under the tombstone for a week, so the undo bar brings the household back whole.
  const remove = async () => {
    try {
      const written = await deleteRows("cabinets", [household.id]);
      navigateBack(router, "/households");
      if (written) showUndo(tr.common.deleted(household.name), () => undoRows(written), "success", { text: tr.sharing.deleteMessage });
    } catch {
      await appError(tr.errors.deleteFailed);
    }
  };
  const leave = async () => {
    if (!mine) return;
    try {
      await removeMember(mine.id);
      showNotice(tr.sharing.left(household.name));
      navigateBack(router, "/households");
    } catch {
      await appError(tr.errors.saveFailed);
    }
  };

  return (
    <Screen
      back="/households"
      title={household.name}
      actions={owner ? <IconButton icon={Pencil} label={tr.sharing.rename} onPress={() => void rename()} /> : null}
    >
      <People household={household} me={me} owner={owner} />
      {owner ? (
        <>
          <Invite household={household} me={me} />
          <Offers household={household} me={me} others={households.data} />
        </>
      ) : null}
      <Activity cabinetId={household.id} />
      <PhotoField name={household.name} photoId={household.photoId} thumb={household.thumb} onChange={owner ? (change) => void setPhoto("cabinets", household.id, change).catch(() => appError(tr.errors.saveFailed)) : undefined} />
      <WayOut name={household.name} onDelete={owner ? () => void remove() : null} onLeave={() => void leave()} />
    </Screen>
  );
}

/** What the household is to the person, then who is in it: none until it is first shared. */
function People({ household, me, owner }: { household: Household; me: string; owner: boolean }) {
  const { members } = household;
  const mine = members.find((member) => member.userId === me);
  const manages = owner && members.some((member) => member.role !== "owner");
  return (
    <>
      <Card rows>
        <ListRow
          leading={<PersonMark person={{ ...household, color: null }} size={personMark.large} />}
          title={members.length > 1 ? tr.sharing.memberCount(members.length) : tr.households.people([])}
          subtitle={owner ? tr.sharing.roles.owner : mine && tr.sharing.roles[mine.role]}
        />
      </Card>
      {members.length > 0 ? (
        <>
          <SectionHeader description={manages ? tr.sharing.removeMessage : undefined}>{tr.sharing.members}</SectionHeader>
          <Card rows>
            {members.map((member) => (
              <RowMotion key={member.id}>
                <MemberRow member={member} me={member.userId === me} manage={owner && member.role !== "owner"} />
              </RowMotion>
            ))}
          </Card>
        </>
      ) : null}
    </>
  );
}

/** Deleting is the owner's and has its undo; leaving has none, so what it costs is read before the hold. */
function WayOut({ name, onDelete, onLeave }: { name: string; onDelete: (() => void) | null; onLeave: () => void }) {
  return (
    <Card style={{ marginTop: spacing.xl }}>
      {onDelete ? (
        <HoldButton label={tr.sharing.deleteConfirm} name={tr.common.joined(tr.sharing.deleteConfirm, name)} asks={{ body: tr.sharing.deleteMessage, confirmLabel: tr.sharing.deleteConfirm }} onDone={onDelete} />
      ) : (
        <>
          <Body muted style={[type.small, { marginBottom: spacing.md }]}>{tr.sharing.leaveMessage}</Body>
          <HoldButton icon={LogOut} label={tr.sharing.leave} name={tr.common.joined(tr.sharing.leave, name)} hint={tr.sharing.leaveHold} asks={{ body: tr.sharing.leaveMessage, confirmLabel: tr.sharing.leaveConfirm }} onDone={onLeave} />
        </>
      )}
    </Card>
  );
}

/** Who moved or changed which box lately (`docs/TASKS.md` F2.8); a row opens the box. */
function Activity({ cabinetId }: { cabinetId: string }) {
  const router = useRouter();
  const activity = useActivity([cabinetId]);
  const writer = useWriter(cabinetId);
  const people = usePeople().data;
  const places = useLocations().data;
  // An edit says what it changed, as the box's own history does.
  const said = (each: Entry) =>
    each.changes ? changeLines(each.changes, tr.units[each.unit], people, places, writer) || tr.box.changed : tr.box.move(each.reason!, each.quantityMilli ?? 0, tr.units[each.unit]);
  return (
    <>
      <SectionHeader>{tr.sharing.activity}</SectionHeader>
      {activity.status === "error" ? (
        <ReadFailed queries={[activity]} />
      ) : activity.status === "loading" ? null : activity.data.length === 0 ? (
        <Card><Body muted>{tr.sharing.noActivity}</Body></Card>
      ) : (
        <Card rows>
          {activity.data.map((each) => (
            <ListRow
              key={each.id}
              title={each.name}
              subtitle={tr.common.joined(said(each), writer(each.by), tr.box.when(each.at))}
              chevron
              onPress={() => router.push(`/box/${each.boxId}`)}
            />
          ))}
        </Card>
      )}
    </>
  );
}

function MemberRow({ member, me, manage }: { member: Member; me: boolean; manage: boolean }) {
  const name = nameOf(member);
  const viewer = member.role === "viewer";
  const act = (work: () => Promise<void>) => work().then(selectionTap, () => appError(tr.errors.saveFailed));
  // The hold has been felt already, so no second touch follows it.
  const remove = () => void removeMember(member.id).catch(() => appError(tr.errors.saveFailed));
  return (
    <ListRow
      leading={<PersonMark person={{ id: member.userId, name, color: null, thumb: null }} />}
      title={me ? tr.sharing.you(name) : name}
      subtitle={tr.sharing.roles[member.role]}
      right={
        manage ? (
          <IconButton icon={viewer ? Pencil : Eye} label={viewer ? tr.sharing.makeEditor(name) : tr.sharing.makeViewer(name)} onPress={() => void act(() => setMemberRole(member.id, viewer ? "editor" : "viewer"))} />
        ) : undefined
      }
      // A line of its own: beside the role's button it would leave a name under 100 points on a narrow phone.
      footer={
        manage ? (
          <View style={{ alignItems: "flex-start", marginTop: spacing.sm }}>
            <HoldButton icon={UserMinus} label={tr.sharing.removeConfirm} name={tr.sharing.remove(name)} hint={tr.sharing.removeHold} asks={{ body: tr.sharing.removeMessage, confirmLabel: tr.sharing.removeConfirm }} onDone={remove} />
          </View>
        ) : undefined
      }
    />
  );
}

/** One link per person, made on the server; the household is sent first when the server has not got it yet. */
function Invite({ household, me }: { household: Household; me: string }) {
  const { palette } = useTheme();
  const known = useMemberName();
  const [typed, setTyped] = useState("");
  const [role, setRole] = useState<InviteRole>("editor");
  const [link, setLink] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const name = known ?? typed.trim();

  const create = async () => {
    if (name === "") return setAttempted(true);
    setBusy(true);
    setRefused(null);
    try {
      if (!known) await setMemberName(me, name);
      const made = await createInvite(household.id, role, name, () => syncNow(me));
      if ("refused" in made) setRefused(made.refused);
      else {
        selectionTap();
        setLink(inviteLink(made.token));
      }
    } catch {
      setRefused(tr.sharing.errGeneric);
    }
    setBusy(false);
  };
  const share = async (url: string) => {
    try {
      if ((await shareText(tr.sharing.inviteText(household.name, url))) === "clipboard") showNotice(tr.sharing.inviteCopied);
    } catch {
      await appError(tr.errors.shareFailed);
    }
  };
  const cancel = async () => {
    const answer = await cancelInvites(household.id).catch(() => ({ refused: tr.sharing.errGeneric }));
    if ("refused" in answer) return setRefused(answer.refused);
    setLink(null);
    showNotice(tr.sharing.cancelled(answer.cancelled));
  };
  const choose = (next: InviteRole) => {
    setRole(next);
    // A link already made carries the role it was made with.
    setLink(null);
  };

  return (
    <>
      <SectionHeader description={tr.sharing.inviteHint}>{tr.sharing.invite}</SectionHeader>
      <Card>
        <View role="radiogroup" {...radioGroupKeys()} accessibilityLabel={tr.sharing.inviteRole} style={{ flexDirection: "row", gap: spacing.sm, marginBottom: spacing.md }}>
          {ROLES.map((choice) => (
            <ChoiceTile key={choice} label={tr.sharing.roles[choice]} selected={role === choice} disabled={busy} minHeight={controlSize.minimumTarget} onPress={() => choose(choice)} />
          ))}
        </View>
        {known ? null : (
          <TextField label={tr.sharing.nameTitle} value={typed} onChangeText={setTyped} maxLength={80} examples={tr.placeholders.person} error={attempted && name === "" ? tr.sharing.nameRequired : null} style={{ marginBottom: spacing.md }} />
        )}
        {refused ? <Notice tone="error" text={refused} /> : null}
        {link ? (
          <>
            <Text selectable numberOfLines={1} ellipsizeMode="middle" style={[type.small, { color: palette.textSecondary, backgroundColor: palette.surfaceAlt, borderRadius: radius.sm, padding: spacing.md, marginBottom: spacing.md }]}>
              {link}
            </Text>
            <Button label={tr.sharing.inviteShare} icon={Share} onPress={() => void share(link)} />
          </>
        ) : (
          <Button label={tr.sharing.inviteCreate} icon={Link} loading={busy} disabled={busy} onPress={() => void create()} />
        )}
        <View style={{ marginTop: spacing.sm }}>
          <Button label={tr.sharing.cancelInvites} variant="ghost" size="sm" onPress={() => void cancel()} />
        </View>
      </Card>
    </>
  );
}

/**
 * The people the owner already shares another household with, offered this
 * one in the app with no link (Gital's offers). The server answers who has an
 * offer waiting; until it has, nobody shows as offered.
 */
function Offers({ household, me, others }: { household: Household; me: string; others: readonly Household[] }) {
  const known = useMemberName();
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(new Set());
  const [refused, setRefused] = useState<string | null>(null);
  const reload = useCallback(() => {
    let current = true;
    void listOffers().then(
      (answer) => {
        if (!current) return;
        if ("refused" in answer) return setRefused(answer.refused);
        setWaiting(new Set(answer.offers.filter((offer) => offer.cabinetId === household.id && offer.to !== me).map((offer) => offer.to)));
      },
      () => current && setRefused(tr.sharing.errGeneric),
    );
    return () => {
      current = false;
    };
  }, [household.id, me]);
  useFocusEffect(reload);

  const inside = new Set(household.members.map((member) => member.userId));
  const people = [
    ...new Map(
      others
        .filter((other) => other.id !== household.id)
        .flatMap((other) => other.members)
        .filter((member) => !inside.has(member.userId) && member.userId !== me)
        .map((member) => [member.userId, member] as const),
    ).values(),
  ];
  if (people.length === 0 || !known) return null;

  const offer = async (person: Member, on: boolean) => {
    setRefused(null);
    const answer = await offerCabinet(household.id, person.userId, on ? "editor" : null, known, () => syncNow(me)).catch(() => ({ refused: tr.sharing.errGeneric }));
    if ("refused" in answer) return setRefused(answer.refused);
    selectionTap();
    reload();
  };

  return (
    <>
      <SectionHeader description={tr.sharing.offerHint}>{tr.sharing.offerSection}</SectionHeader>
      {refused ? <Notice tone="error" text={refused} /> : null}
      <Card rows>
        {people.map((person) => {
          const name = nameOf(person);
          const offered = waiting.has(person.userId);
          return (
            <ListRow
              key={person.userId}
              leading={<PersonMark person={{ id: person.userId, name, color: null, thumb: null }} />}
              title={name}
              subtitle={offered ? tr.sharing.offered : undefined}
              right={
                <Button
                  label={offered ? tr.sharing.withdraw : tr.sharing.offer}
                  variant={offered ? "ghost" : "secondary"}
                  size="sm"
                  onPress={() => void offer(person, !offered)}
                />
              }
            />
          );
        })}
      </Card>
    </>
  );
}
