import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import BriefcaseMedical from "lucide-react-native/icons/briefcase-medical";
import Archive from "lucide-react-native/icons/archive";
import FileText from "lucide-react-native/icons/file-text";
import FileUp from "lucide-react-native/icons/file-up";
import LayoutList from "lucide-react-native/icons/layout-list";
import FolderInput from "lucide-react-native/icons/folder-input";
import House from "lucide-react-native/icons/house";
import Package from "lucide-react-native/icons/package";
import Pill from "lucide-react-native/icons/pill";
import Plus from "lucide-react-native/icons/plus";
import SlidersHorizontal from "lucide-react-native/icons/sliders-horizontal";
import Trash from "lucide-react-native/icons/trash";
import X from "lucide-react-native/icons/x";

import { boxesIn, deleteBoxes, editBoxes, type CabinetBox, type CabinetProduct, type Household, type Named, type NamedTable } from "../../data/cabinet";
import { useDocuments, useHouseholds, useLocations, usePeople, useShownCabinet, useTags } from "../../data/hooks";
import { BOX_VIEWS, SOON_DAYS, boxExpiry, expiryState, formatAmount, formatDay, inView, lastOpenDay, localDay, matchesSearch, sortProducts, type BoxView } from "../../domain/boxes";
import { tr } from "../../i18n/tr";
import { Body, Button, Card, CompactCard, EmptyState, IconButton, ListRow, ReadFailed, Screen, SearchField } from "../../ui/components";
import { Chips } from "../../kit/ui/tiles";
import { productPill } from "../../ui/expiry-pill";
import { undoRows } from "../../kit/db/mutations";
import { takeCabinetFilter } from "../../ui/cabinet-link";
import { appError } from "../../kit/ui/dialog";
import { RowMotion } from "../../kit/ui/layout-motion";
import { usePullSync } from "../../kit/ui/pull-sync";
import { RowSwipe } from "../../kit/ui/row-swipe";
import { useSelection } from "../../kit/ui/selection";
import { kv } from "../../kit/services/kv";
import { StockBar } from "../../ui/stock-bar";
import { showUndo } from "../../kit/ui/undo";
import { controlSize, spacing, type, useTheme } from "../../ui/theme";

type Sort = keyof typeof tr.cabinet.sorts;
const SORTS = Object.keys(tr.cabinet.sorts) as Sort[];

/** This device's choice of the short list: a view, not the cabinet's data. */
const COMPACT_KEY = "cabinet_compact";

/** The tag filter's chips for starred products and those a document is linked to; a tag's id is a uuid, so these name none. */
const STARRED = "starred";
const LINKED = "linked";

interface Shown {
  query: string;
  sort: Sort;
  view: BoxView;
  person: string | null;
  place: string | null;
  /** A tag's id, `STARRED`, `LINKED`, or none. */
  tag: string | null;
  /** The products and boxes a live document names (F1.15, F3.4). */
  linked: ReadonlySet<string>;
  today: string;
  ownerOf: (personId: string | null) => string | undefined;
}

/** The products with a box that fits, each with only those boxes; a search finds a product by its names or a box by its nickname. */
function visible(products: readonly CabinetProduct[], { query, sort, view, person, place, tag, linked, today, ownerOf }: Shown): CabinetProduct[] {
  const fits = (box: CabinetBox) => inView(view, box, today) && (person == null || box.personId === person) && (place == null || box.locationId === place);
  const found = products
    .filter((product) => tag == null || tag === LINKED || (tag === STARRED ? product.starred : product.tagIds.includes(tag)))
    .map((product) => {
      const named = matchesSearch([product.name, product.brand, product.activeSubstance, product.strength, product.manufacturer, product.gtin], query);
      // A document linked to the product is for each of its boxes.
      const papered = (box: CabinetBox) => tag !== LINKED || linked.has(product.id) || linked.has(box.id);
      return { ...product, boxes: product.boxes.filter((box) => fits(box) && papered(box) && (named || matchesSearch([box.nickname], query))) };
    })
    .filter((product) => product.boxes.length > 0);
  return sortProducts(found, sort, ownerOf);
}

/** Dolabım: the boxes at home, grouped under their product, soonest to expire first. */
export default function Cabinet() {
  const router = useRouter();
  const { palette } = useTheme();
  const cabinet = useShownCabinet();
  const { open, shows, writes } = useHouseholds();
  const pull = usePullSync();
  const people = usePeople().data.filter((each) => shows(each.cabinetId));
  const locations = useLocations().data.filter((each) => shows(each.cabinetId));
  const tags = useTags().data.filter((each) => shows(each.cabinetId));
  const documents = useDocuments().data.filter((each) => shows(each.cabinetId));
  const linked = new Set(documents.filter((each) => !each.archived).flatMap((each) => [...each.productIds, ...each.packageIds]));
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("expiry");
  const [whose, setWhose] = useState<string | null>(null);
  const [where, setWhere] = useState<string | null>(null);
  const [filed, setFiled] = useState<string | null>(null);
  const [view, setView] = useState<BoxView>("home");
  const [compact, setCompact] = useState(false);
  // Sorting and the filters fold under one button, so the boxes start near the top; it counts what is chosen.
  const [sifting, setSifting] = useState(false);
  // A Durum card's list: its filter alone, nothing left over from the last look.
  useFocusEffect(
    useCallback(() => {
      const filter = takeCabinetFilter();
      if (!filter) return;
      setQuery("");
      setView(filter.view);
      setWhose(filter.person);
      setWhere(null);
      setFiled(null);
    }, []),
  );
  useEffect(() => void kv.get(COMPACT_KEY).then((stored) => setCompact(stored === "true")), []);
  const toggleCompact = () => {
    setCompact(!compact);
    void kv.set(COMPACT_KEY, String(!compact));
  };
  const add = () => router.push("/add-box");
  const today = localDay();
  const nameOf = (named: readonly { id: string; name: string }[], id: string | null) => named.find((row) => row.id === id)?.name;

  // The icon warns of either end of the worst box at home; the title's word is the printed day's alone.
  const warning = (boxes: readonly CabinetBox[]) => {
    const states = boxes.map((box) => (box.disposition ? "ok" : boxExpiry(box, today)));
    return states.includes("expired") ? palette.error : states.includes("soon") ? palette.warning : undefined;
  };

  const subtitle = (box: CabinetBox) => {
    const openUntil = box.disposition ? null : lastOpenDay(box.openedOn, box.useWithinDays);
    return tr.common.joined(
      box.nickname ?? undefined,
      box.disposition ? tr.cabinet.dispositions[box.disposition] : undefined,
      openUntil ? tr.cabinet.openUntil(formatDay(openUntil)) : undefined,
      box.counted ? tr.cabinet.remaining(formatAmount(box.remainingMilli), tr.units[box.unit]) : tr.cabinet.uncounted,
      nameOf(people, box.personId),
      nameOf(locations, box.locationId),
    );
  };

  // The day of a box still good is said once: on the box, and in the short list, which draws none, in the product's line.
  const soonest = ({ boxes }: CabinetProduct) => (boxes[0]?.expiresOn ? tr.cabinet.expires(formatDay(boxes[0].expiresOn)) : undefined);
  const worst = (product: CabinetProduct) => {
    const pill = productPill(product.boxes, today);
    return pill?.tone === "ok" && (!compact || pill.label === soonest(product)) ? null : pill;
  };

  // A name deleted since it was chosen filters nothing.
  const person = people.some((each) => each.id === whose) ? whose : null;
  const place = locations.some((each) => each.id === where) ? where : null;
  const anyStarred = cabinet.data.some((product) => product.starred);
  // A product only on the to-buy list has nothing to show here.
  const holding = cabinet.data.some((product) => product.boxes.length > 0);
  // Each chip before the tags only while it would find something.
  const first = [...(anyStarred ? [{ id: STARRED, name: tr.cabinet.starred }] : []), ...(linked.size > 0 ? [{ id: LINKED, name: tr.documents.linked }] : [])];
  const tag = [...first, ...tags].some((each) => each.id === filed) ? filed : null;
  const chosenCount = [sort !== "expiry", view !== "home", person, place, tag].filter(Boolean).length;
  const filters = { query, sort, person, place, tag, linked, today, ownerOf: (id: string | null) => nameOf(people, id) };
  const shown = visible(cabinet.data, { ...filters, view });
  // How many boxes each chip would show, as Durum's tiles count them, with whatever else is chosen applied.
  const chips = (["home", "expired", "soon", "low"] as const).map((id) => ({
    id: id as BoxView,
    name: tr.cabinet.views[id],
    count: visible(cabinet.data, { ...filters, view: id }).reduce((boxes, product) => boxes + product.boxes.length, 0),
  }));
  // A box of a household the person only reads is never chosen: everything chosen is changed.
  const selection = useSelection(shown.flatMap((product) => product.boxes).filter((box) => writes(box.cabinetId)));
  const chosenIds = () => selection.chosen.map((box) => box.id);

  // Both leave the boxes' rows to the undo bar: the selection ends as they go.
  const archive = async (ids: readonly string[]) => {
    selection.clear();
    try {
      const written = await editBoxes(ids, { disposition: "archived" });
      if (written) showUndo(tr.selection.archived(boxesIn(written)), () => undoRows(written));
    } catch {
      await appError(tr.errors.saveFailed);
    }
  };
  const remove = async (ids: readonly string[]) => {
    selection.clear();
    try {
      const written = await deleteBoxes(ids);
      if (written) showUndo(tr.selection.deleted(boxesIn(written)), () => undoRows(written));
    } catch {
      await appError(tr.errors.deleteFailed);
    }
  };
  const header = selection.active
    ? {
        title: tr.selection.title(selection.count),
        actions: (
          <View style={{ flexDirection: "row", gap: spacing.xs }}>
            <IconButton icon={FolderInput} label={tr.selection.edit} onPress={() => router.push({ pathname: "/boxes", params: { ids: chosenIds().join(",") } })} />
            <IconButton icon={Archive} label={tr.selection.archive} onPress={() => void archive(chosenIds())} />
            <IconButton icon={Trash} label={tr.selection.delete} tone="danger" onPress={() => void remove(chosenIds())} />
            <IconButton icon={X} label={tr.selection.cancel} onPress={selection.clear} />
          </View>
        ),
      }
    : {
        title: tr.tabs.cabinet,
        actions:
          holding ? (
            <View style={{ flexDirection: "row", gap: spacing.xs }}>
              <SiftButton chosen={chosenCount} open={sifting} onPress={() => setSifting(!sifting)} />
              <IconButton icon={LayoutList} label={tr.cabinet.compact} on={compact} onPress={toggleCompact} />
              <IconButton icon={Plus} label={tr.cabinet.add} onPress={add} />
            </View>
          ) : null,
      };

  if (cabinet.status === "error") {
    return (
      <Screen width="workspace" title={tr.tabs.cabinet}>
        <ReadFailed queries={[cabinet]} />
      </Screen>
    );
  }
  // Rendering "empty" before the first read answers would flash the wrong screen.
  if (cabinet.status === "loading") return <Screen width="workspace" title={tr.tabs.cabinet} />;

  const pair = <Shelves household={open} documents={documents.length} />;

  return (
    <Screen width="workspace" title={header.title} actions={header.actions} onRefresh={pull}>
      {!holding ? (
        <>
          {pair}
          <EmptyState
            icon={BriefcaseMedical}
            title={tr.cabinet.emptyTitle}
            hint={tr.cabinet.emptyHint}
            skeleton
            action={
              <View style={{ gap: spacing.sm, alignItems: "center" }}>
                <Button label={tr.cabinet.addFirst} icon={Plus} onPress={add} />
                <Button label={tr.importFile.title} icon={FileUp} variant="ghost" size="sm" onPress={() => router.push("/import")} />
              </View>
            }
          />
        </>
      ) : (
        <>
          <SearchField
            accessibilityLabel={tr.cabinet.search}
            value={query}
            onChangeText={setQuery}
            examples={tr.cabinet.searchExamples}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={80}
          />
          {sifting ? null : <ViewChips options={chips} chosen={view} onChoose={setView} />}
          {sifting ? (
            <Card style={{ paddingVertical: 0 }}>
              <Sift label={tr.cabinet.sortBy} options={SORTS.map((id) => ({ id, name: tr.cabinet.sorts[id] }))} chosen={sort} onChoose={setSort} />
              <Sift label={tr.cabinet.viewBy} options={BOX_VIEWS.map((id) => ({ id, name: tr.cabinet.views[id] }))} chosen={view} onChoose={setView} />
              <Filter table="people" named={people} chosen={person} onChoose={setWhose} />
              <Filter table="locations" named={locations} chosen={place} onChoose={setWhere} />
              <Filter table="tags" named={tags} first={first} chosen={tag} onChoose={setFiled} />
            </Card>
          ) : null}
          {pair}
          {shown.length === 0 ? <Body muted>{query.trim() ? tr.cabinet.noMatch(query.trim()) : tr.cabinet.noFiltered}</Body> : null}
          {shown.map((product) => (
            <RowMotion key={product.id}>
              <Card rows>
                <ListRow
                  icon={Pill}
                  iconColor={warning(product.boxes)}
                  pill={worst(product)}
                  title={tr.common.joined(product.name, product.strength ?? undefined)}
                  subtitle={tr.common.joined(
                    // Whose cabinet, once there are two to tell apart.
                    open ? (product.cabinetId === open.id ? open.name : tr.households.private) : undefined,
                    tr.cabinet.boxes(product.boxes.length),
                    compact ? soonest(product) : undefined,
                    ...new Set(product.boxes.map((box) => nameOf(people, box.personId))),
                    product.activeSubstance ?? undefined,
                  )}
                  chevron
                  onPress={() => router.push({ pathname: "/product/[id]", params: { id: product.id } })}
                />
                {compact ? null : product.boxes.map((box) => {
                  const choosable = writes(box.cabinetId);
                  // A swipe is one box's; while several are being chosen it is held still.
                  const swipes = choosable && !selection.active;
                  // Of a single box, the product's pill has said how near its day is.
                  const said = product.boxes.length === 1 && worst(product) != null;
                  return (
                    <RowMotion key={box.id}>
                      <RowSwipe
                        // One already out of the cabinet keeps the way it left.
                        right={swipes && box.disposition == null ? { icon: Archive, tone: "secondary", label: tr.selection.archive, run: () => void archive([box.id]) } : undefined}
                        left={swipes ? { icon: Trash, tone: "destructive", label: tr.selection.delete, run: () => void remove([box.id]) } : undefined}
                      >
                        <ListRow
                          icon={Package}
                          iconColor={warning([box])}
                          title={box.expiresOn ? tr.common.joined(tr.cabinet.expires(formatDay(box.expiresOn)), said ? undefined : tr.cabinet.expiryStates[expiryState(box.expiresOn, today, box.soonDays ?? SOON_DAYS)]) : tr.cabinet.noExpiry}
                          subtitle={subtitle(box)}
                          footer={box.disposition ? undefined : <StockBar box={box} />}
                          chevron
                          onPress={() => (selection.active && choosable ? selection.toggle(box.id) : router.push({ pathname: "/box/[id]", params: { id: box.id } }))}
                          onLongPress={choosable ? () => selection.begin(box.id) : undefined}
                          selected={selection.active && choosable ? selection.has(box.id) : undefined}
                        />
                      </RowSwipe>
                    </RowMotion>
                  );
                })}
              </Card>
            </RowMotion>
          ))}
        </>
      )}
    </Screen>
  );
}

/** The views that have boxes, and the one chosen, as chips; with nothing to choose between there is no row. */
function ViewChips({ options, chosen, onChoose }: { options: readonly { id: BoxView; name: string; count: number }[]; chosen: BoxView; onChoose: (view: BoxView) => void }) {
  const shown = options.filter((option) => option.count > 0 || option.id === chosen);
  return shown.length > 1 ? <Chips label={tr.cabinet.viewBy} options={shown} chosen={chosen} onChoose={onChoose} /> : null;
}

/** Sorting and the filters fold under this header button; it counts what is chosen, and it says whether they are open. */
function SiftButton({ chosen, open, onPress }: { chosen: number; open: boolean; onPress: () => void }) {
  return <IconButton icon={SlidersHorizontal} text={chosen > 0 ? String(chosen) : undefined} label={chosen > 0 ? tr.cabinet.siftChosen(chosen) : tr.cabinet.sift} tone={chosen > 0 ? "primary" : "default"} expanded={open} onPress={onPress} />;
}

/** The household shown beside the person's own boxes and the way to another (F2.4), and the documents: two small cards, not two full rows. */
function Shelves({ household, documents }: { household: Household | null; documents: number }) {
  const router = useRouter();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.md }}>
      <CompactCard icon={House} title={household?.name ?? tr.households.none} subtitle={household ? tr.households.people(household.members) : tr.households.noneHint} onPress={() => router.push("/households")} />
      <CompactCard icon={FileText} title={tr.documents.title} subtitle={tr.documents.count(documents)} onPress={() => router.push("/documents")} />
    </View>
  );
}

/** One question of the sift panel: its name, a control beside it, and its answers. */
function Sift<T extends string | null>({ label, action, options, chosen, onChoose }: { label: string; action?: ReactNode; options: readonly { id: T; name: string }[]; chosen: T; onChoose: (id: T) => void }) {
  const { palette } = useTheme();
  return (
    <>
      {/* One height with a control beside the name or without. */}
      <View style={{ minHeight: controlSize.minimumTarget, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm }}>
        <Text style={[type.label, { color: palette.textSecondary }]}>{label}</Text>
        {action}
      </View>
      <Chips label={label} options={options} chosen={chosen} onChoose={onChoose} />
    </>
  );
}

/** Whose boxes, where, or which kind: "everyone" first, then each name, and the way to edit the names. Absent until there is a name to choose. */
function Filter({
  table,
  named,
  first = [],
  chosen,
  onChoose,
}: {
  table: NamedTable;
  named: readonly Named[];
  /** Chips before the names, that no name edit reaches. */
  first?: readonly Pick<Named, "id" | "name">[];
  chosen: string | null;
  onChoose: (id: string | null) => void;
}) {
  const router = useRouter();
  if (named.length + first.length === 0) return null;
  return (
    <Sift
      label={tr.names.title[table]}
      action={<Button label={tr.cabinet.editNames[table]} variant="ghost" size="sm" onPress={() => router.push({ pathname: "/names/[table]", params: { table } })} />}
      options={[{ id: null, name: tr.cabinet.everyone[table] }, ...first, ...named]}
      chosen={chosen}
      onChoose={onChoose}
    />
  );
}
