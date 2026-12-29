/**
 * The cabinet's people, its places (`docs/TASKS.md` F1.18) or its tags
 * (F1.17): added, renamed and deleted here, opened from Dolabım's filter bar.
 * A person opens their own page (F1.20), since they have more than a name.
 * A box that named a deleted one reads as unassigned, a product as untagged.
 * Each cabinet shown keeps its own names (F2.4): the household open, then the
 * person's own.
 */

import { useRef, useState } from "react";
import { View, type ViewInstance } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import MapPinPlus from "lucide-react-native/icons/map-pin-plus";
import TagPlus from "lucide-react-native/icons/tag-plus";
import Trash from "lucide-react-native/icons/trash";
import UserPlus from "lucide-react-native/icons/user-plus";

import { addNamed, renameNamed, type NamedTable } from "../../data/cabinet";
import { useHouseholds, useLocations, usePeople, useTags } from "../../data/hooks";
import { deleteRows, undoRows } from "../../kit/db/mutations";
import { tr } from "../../i18n/tr";
import { Body, Card, EmptyState, IconButton, Intro, ListRow, Screen, SectionHeader } from "../../ui/components";
import { appError, appPrompt } from "../../kit/ui/dialog";
import { PersonMark } from "../../ui/named-choices";
import { RowMotion } from "../../kit/ui/layout-motion";
import { MorphPrompt } from "../../kit/ui/morph";
import { bornHere } from "../../kit/ui/row-birth";
import { carry, Carried } from "../../kit/ui/shared-layer";
import { motion, spacing } from "../../ui/theme";
import { showUndo } from "../../kit/ui/undo";

const TABLES: readonly NamedTable[] = ["people", "locations", "tags"];
const ICONS = { people: UserPlus, locations: MapPinPlus, tags: TagPlus };
const EXAMPLES = { people: tr.placeholders.person, locations: tr.placeholders.location, tags: tr.placeholders.tag };

async function write(action: () => Promise<void>, failed: string) {
  try {
    await action();
  } catch {
    await appError(failed);
  }
}

export default function NamesScreen() {
  const asked = useLocalSearchParams<{ table: string }>().table;
  const table = TABLES.find((each) => each === asked) ?? "locations";
  const { me, open } = useHouseholds();
  const cabinets = [...(open ? [{ id: open.id, name: open.name }] : []), ...(me ? [{ id: me, name: tr.households.private }] : [])];
  return (
    <Screen back="/cabinet" title={tr.names.title[table]}>
      {open ? <Intro>{tr.names.hint[table]}</Intro> : null}
      {cabinets.map((cabinet) => (
        <View key={cabinet.id}>
          {open ? <SectionHeader>{cabinet.name}</SectionHeader> : null}
          <Names table={table} cabinetId={cabinet.id} alone={!open} />
        </View>
      ))}
    </Screen>
  );
}

/** One cabinet's names, and for whoever may change them one more. `alone`, they are the whole screen, and none is its empty state. */
function Names({ table, cabinetId, alone }: { table: NamedTable; cabinetId: string; alone: boolean }) {
  const router = useRouter();
  const adder = useRef<ViewInstance>(null);
  const editable = useHouseholds().writes(cabinetId);
  const people = usePeople().data.filter((each) => each.cabinetId === cabinetId);
  const named = { people, locations: useLocations().data, tags: useTags().data }[table].filter((each) => each.cabinetId === cabinetId);

  const add = async (typed: string) => {
    const name = typed.trim();
    if (!name) return;
    bornHere(adder);
    await write(async () => void (await addNamed(table, cabinetId, name)), tr.errors.saveFailed);
  };

  const rename = async (id: string, current: string) => {
    const name = (await appPrompt(tr.names.rename, "", { confirmLabel: tr.common.save, initialValue: current, maxLength: 80 }))?.trim();
    if (name && name !== current) await write(() => renameNamed(table, id, name), tr.errors.saveFailed);
  };

  const [deleting, setDeleting] = useState(false);
  const remove = (id: string, name: string) => {
    // The next row slides under the finger as this one goes: a double tap would take it too.
    if (deleting) return;
    setDeleting(true);
    setTimeout(() => setDeleting(false), motion.settle);
    return write(async () => {
      const written = await deleteRows(table, [id]);
      if (written) showUndo(tr.common.deleted(name), () => undoRows(written), "success", { text: tr.names.removed[table] });
    }, tr.errors.deleteFailed);
  };

  const rows =
    table === "people"
      ? people.map((person) => (
          <RowMotion key={person.id} bornFrom={adder}>
            <ListRow
              leading={<Carried id={person.id}><PersonMark person={person} /></Carried>}
              title={person.name}
              subtitle={person.kind === "pet" ? tr.person.kinds.pet : undefined}
              chevron
              onPress={() => {
                carry(person.id);
                router.push({ pathname: "/person/[id]", params: { id: person.id } });
              }}
            />
          </RowMotion>
        ))
      : named.map(({ id, name }) => (
          <RowMotion key={id} bornFrom={adder}>
            <ListRow
              title={name}
              onPress={editable ? () => void rename(id, name) : undefined}
              right={editable ? <IconButton icon={Trash} label={tr.common.joined(tr.names.removeConfirm, name)} tone="danger" onPress={() => void remove(id, name)} /> : undefined}
            />
          </RowMotion>
        ));
  return (
    <>
      {alone && rows.length > 0 ? <Intro>{tr.names.hint[table]}</Intro> : null}
      {rows.length > 0 ? (
        <Card rows>{rows}</Card>
      ) : alone ? (
        <EmptyState icon={ICONS[table]} title={tr.names.emptyTitle[table]} hint={tr.names.hint[table]} />
      ) : (
        <Card>
          <Body muted>{tr.names.empty[table]}</Body>
        </Card>
      )}
      {editable ? (
        <View ref={adder} collapsable={false} style={alone && rows.length === 0 ? { alignSelf: "center" } : { marginBottom: spacing.md }}>
          <MorphPrompt
            labelled
            icon={ICONS[table]}
            label={tr.names.add[table]}
            title={tr.names.add[table]}
            // The page says it above the list; on an empty page the panel covers it.
            message={alone && rows.length === 0 ? tr.names.hint[table] : undefined}
            examples={EXAMPLES[table]}
            confirmLabel={tr.addBox.add}
            maxLength={80}
            onAnswer={(typed) => void add(typed)}
          />
        </View>
      ) : null}
    </>
  );
}
