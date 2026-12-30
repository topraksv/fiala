/**
 * One person boxes are for (`docs/TASKS.md` F1.20): their name, the colour or
 * photo their boxes are told apart by, their own notice ahead of an expiry,
 * which their boxes take unless a box was given its own, and the allergies
 * and conditions their emergency card shows (F7.7).
 */

import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import HeartPulse from "lucide-react-native/icons/heart-pulse";
import Pencil from "lucide-react-native/icons/pencil";
import Pill from "lucide-react-native/icons/pill";
import Trash from "lucide-react-native/icons/trash";

import { editPerson, renameNamed, setPhoto } from "../../data/cabinet";
import { useCabinet, useHouseholds, usePeople } from "../../data/hooks";
import { PERSON_COLORS } from "../../parts/schema";
import { deleteRows, undoRows } from "../../kit/db/mutations";
import { parseDays, SOON_DAYS, WARN_DAYS_MAX } from "../../domain/boxes";
import { tr } from "../../i18n/tr";
import { Card, ChoiceTile, IconButton, ListRow, Missing, Screen, SectionHeader } from "../../ui/components";
import { appError, appPrompt } from "../../kit/ui/dialog";
import { Carried } from "../../kit/ui/shared-layer";
import { radioGroupKeys } from "../../kit/ui/keys";
import { askHealthConsent, PersonMark, ViewOnly } from "../../ui/named-choices";
import { navigateBack } from "../../kit/ui/navigation";
import { openCabinet } from "../../ui/cabinet-link";
import { PhotoField } from "../../kit/ui/photo-field";
import { TileGrid } from "../../kit/ui/tiles";
import { controlSize, personMark, spacing } from "../../ui/theme";
import { showUndo } from "../../kit/ui/undo";

const COLORS = [null, ...PERSON_COLORS] as const;
// The server's bound on both columns (migration 19).
const HEALTH_MAX = 500;
// "self" is not chosen here: the profile says which person is the one using the app.
const KINDS = ["person", "pet"] as const;

export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const people = usePeople();
  const cabinet = useCabinet();
  const { writes } = useHouseholds();
  const person = people.data.find((each) => each.id === id);

  if (!person) {
    return (
      <Screen back="/names/people" title={tr.names.title.people}>
        <Missing query={people} text={tr.person.notFound} />
      </Screen>
    );
  }
  const boxes = cabinet.data.flatMap((product) => product.boxes).filter((box) => box.personId === person.id && box.disposition == null).length;

  const editable = writes(person.cabinetId);
  const attempt = async (write: () => Promise<unknown>) => {
    try {
      await write();
    } catch {
      await appError(tr.errors.saveFailed);
    }
  };

  const rename = async () => {
    const name = (await appPrompt(tr.names.rename, "", { confirmLabel: tr.common.save, initialValue: person.name, maxLength: 80 }))?.trim();
    if (name && name !== person.name) await attempt(() => renameNamed("people", person.id, name));
  };

  const changeWarn = async () => {
    const typed = (await appPrompt(tr.box.warn, tr.person.warnHint, { confirmLabel: tr.common.save, kind: "amount", examples: ["7", "30", "90"], initialValue: person.warnDays?.toString() ?? "", maxLength: 3, clearable: true }))?.trim();
    if (typed == null) return;
    const warnDays = typed ? parseDays(typed, WARN_DAYS_MAX) : null;
    if (typed && warnDays == null) return void appError(tr.box.warnInvalid);
    await attempt(() => editPerson(person.id, { warnDays }));
  };

  const changeHealth = async (field: "allergies" | "conditions") => {
    const typed = (await appPrompt(tr.person[field], tr.person[`${field}Hint`], { confirmLabel: tr.common.save, initialValue: person[field] ?? "", maxLength: HEALTH_MAX, multiline: true, clearable: true }))?.trim();
    if (typed == null || typed === (person[field] ?? "")) return;
    await attempt(async () => {
      if (!typed || (await askHealthConsent())) await editPerson(person.id, { [field]: typed || null });
    });
  };

  const remove = async () => {
    try {
      const written = await deleteRows("people", [person.id]);
      // A second tap finds them gone, and must not go back once more.
      if (!written) return;
      navigateBack(router, "/names/people");
      showUndo(tr.common.deleted(person.name), () => undoRows(written), "success", { text: tr.names.removed.people });
    } catch {
      await appError(tr.errors.deleteFailed);
    }
  };

  return (
    <Screen
      back="/names/people"
      title={person.name}
      actions={
        editable ? (
          <>
            <IconButton icon={Pencil} label={tr.common.joined(tr.names.rename, person.name)} onPress={() => void rename()} />
            <IconButton icon={Trash} label={tr.common.joined(tr.names.removeConfirm, person.name)} tone="danger" onPress={() => void remove()} />
          </>
        ) : null
      }
    >
      <ViewOnly cabinetId={person.cabinetId} />
      <Card rows>
        <ListRow leading={<Carried id={person.id} lands><PersonMark person={person} size={personMark.large} /></Carried>} title={tr.person.kinds[person.kind]} subtitle={tr.person.boxes(boxes)} />
      </Card>

      <Card rows>
        <ListRow icon={Pill} title={tr.person.showBoxes} chevron onPress={() => openCabinet({ person: person.id })} />
        <ListRow icon={HeartPulse} title={tr.emergency.title} chevron onPress={() => router.push({ pathname: "/emergency/[id]", params: { id: person.id } })} />
      </Card>

      <Card rows>
        <ListRow
          title={tr.box.warn}
          subtitle={person.warnDays == null ? tr.box.warnDefault(tr.box.warnBefore(SOON_DAYS)) : tr.box.warnBefore(person.warnDays)}
          chevron={editable}
          onPress={editable ? () => void changeWarn() : undefined}
        />
        {(["allergies", "conditions"] as const).map((field) => (
          <ListRow key={field} title={tr.person[field]} subtitle={person[field] ?? tr.person.none} chevron={editable} onPress={editable ? () => void changeHealth(field) : undefined} />
        ))}
      </Card>

      {editable ? (
        <>
          <SectionHeader>{tr.person.kindSection}</SectionHeader>
          <Card>
            <View role="radiogroup" {...radioGroupKeys()} accessibilityLabel={tr.person.kindSection} style={{ flexDirection: "row", gap: spacing.sm }}>
              {KINDS.map((kind) => (
                <ChoiceTile key={kind} label={tr.person.kinds[kind]} selected={person.kind === kind} layout="row" minHeight={controlSize.minimumTarget} onPress={() => void attempt(() => editPerson(person.id, { kind }))}>
                  <PersonMark person={{ ...person, kind, thumb: null }} />
                </ChoiceTile>
              ))}
            </View>
          </Card>
          <SectionHeader description={tr.person.colorHint}>{tr.person.colorSection}</SectionHeader>
          <Card>
            <View role="radiogroup" {...radioGroupKeys()} accessibilityLabel={tr.person.colorSection}>
              <TileGrid wanted={3}>
                {COLORS.map((color) => (
                  <ChoiceTile
                    key={color ?? "auto"}
                    label={color ? tr.person.colors[color] : tr.person.colorAuto}
                    selected={person.color === color}
                    minHeight={controlSize.minimumTarget}
                    onPress={() => void attempt(() => editPerson(person.id, { color }))}
                  >
                    <PersonMark person={{ ...person, color, thumb: null }} />
                  </ChoiceTile>
                ))}
              </TileGrid>
            </View>
          </Card>
        </>
      ) : null}

      <PhotoField name={person.name} photoId={person.photoId} thumb={person.thumb} onChange={editable ? (change) => void attempt(() => setPhoto("people", person.id, change)) : undefined} />
    </Screen>
  );
}
