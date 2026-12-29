import { Fragment, useCallback, useState, type ReactNode } from "react";
import { View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import Archive from "lucide-react-native/icons/archive";
import Bell from "lucide-react-native/icons/bell";
import CalendarX from "lucide-react-native/icons/calendar-x";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import Clock from "lucide-react-native/icons/clock";
import FileUp from "lucide-react-native/icons/file-up";
import History from "lucide-react-native/icons/clock-fading";
import House from "lucide-react-native/icons/house";
import ListFilter from "lucide-react-native/icons/list-filter";
import Package from "lucide-react-native/icons/package";
import PackageMinus from "lucide-react-native/icons/package-minus";
import PackageOpen from "lucide-react-native/icons/package-open";
import PackageX from "lucide-react-native/icons/package-x";
import Pill from "lucide-react-native/icons/pill";
import Plus from "lucide-react-native/icons/plus";
import ScanLine from "lucide-react-native/icons/scan-line";
import Search from "lucide-react-native/icons/search";
import RotateCcwClock from "lucide-react-native/icons/rotate-ccw-clock";
import ShoppingBasket from "lucide-react-native/icons/shopping-basket";
import SlidersHorizontal from "lucide-react-native/icons/sliders-horizontal";

import type { CabinetBox, CabinetProduct } from "../../data/cabinet";
import { useDoseAnswers, useDosePlans, useHouseholds, usePeople, useShownCabinet } from "../../data/hooks";
import { OPENED_SOON_DAYS, SOON_DAYS, expiryState, formatAmount, formatDay, inView, isEmpty, isLow, lastOpenDay, localDay, type BoxView, type ExpiryState } from "../../domain/boxes";
import { dosesOfDay } from "../../domain/doses";
import { tr } from "../../i18n/tr";
import { canScan } from "../../kit/services/barcode-scan";
import { Attention } from "../../ui/attention";
import { openCabinet } from "../../ui/cabinet-link";
import { Body, Button, Card, EmptyState, IconButton, ListRow, Notice, ReadFailed, Screen, SectionHeader } from "../../ui/components";
import { Figure } from "../../kit/ui/figure";
import { usePullSync } from "../../kit/ui/pull-sync";
import { ActionTile, CountTile, TileGrid } from "../../kit/ui/tiles";
import { TiltLight } from "../../kit/ui/tilt";
import { boxPill } from "../../ui/expiry-pill";
import { PersonMark } from "../../ui/named-choices";
import { answerWithUndo } from "../../ui/doses";
import { useNotices } from "../../ui/notices";
import { readCardLayout, layoutFrom, type CardLayout, type StatusCard } from "../../ui/status-cards";
import { controlSize, spacing, type, useTheme, weight } from "../../ui/theme";
import { FirstRunTour } from "../../kit/ui/tour";
import { WorkspaceGrid } from "../../ui/workspace-layout";

type Held = { product: CabinetProduct; box: CabinetBox };

/** How many boxes the last-changed card names. */
const RECENT = 5;

/** The summary of a box's life, each a filter of Dolabım: what is at home was said above. */
const STAGES: readonly [BoxView, typeof Package][] = [
  ["unopened", Package],
  ["open", PackageOpen],
  ["empty", PackageX],
  ["gone", Archive],
];

/** The boxes at home by what they ask for, each list in the order its days arrive. */
function sorted(home: Held[], today: string) {
  const by: Record<ExpiryState, Held[]> = { expired: [], soon: [], ok: [], unknown: [] };
  const opened: Held[] = [];
  const stock: Held[] = [];
  for (const held of home) {
    if (isEmpty(held.box) || isLow(held.box)) stock.push(held);
    // An empty box's days no longer matter.
    if (isEmpty(held.box)) continue;
    by[expiryState(held.box.expiresOn, today, held.box.soonDays ?? SOON_DAYS)].push(held);
    const openState = expiryState(lastOpenDay(held.box.openedOn, held.box.useWithinDays), today, OPENED_SOON_DAYS);
    if (openState === "expired" || openState === "soon") opened.push(held);
  }
  // The cabinet arrives by name, and a card names five: the nearest day leads, or a sixth box hides it.
  const soonest = (list: Held[], day: (box: CabinetBox) => string | null) => list.sort((a, b) => (day(a.box) ?? "").localeCompare(day(b.box) ?? ""));
  soonest(by.expired, (box) => box.expiresOn);
  soonest(by.soon, (box) => box.expiresOn);
  soonest(opened, (box) => lastOpenDay(box.openedOn, box.useWithinDays));
  return { by, opened, stock };
}

/** What the cabinet holds, the lists that ask for a look, the way to add a medicine, and three quick starts. */
function Summary({ products, boxes, counts, onAdd }: { products: number; boxes: number; counts: ReactNode[]; onAdd: () => void }) {
  const router = useRouter();
  const { palette } = useTheme();
  const total = { ...type.keypad, fontWeight: weight.semibold, color: palette.textStrong };
  return (
    <Card>
      <TiltLight />
      <Body muted style={type.small}>{tr.status.summaryHint}</Body>
      {/* Two figures: a roll pairs its columns from the right, so in one the boxes' tenth would move the medicines too. */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: spacing.sm, marginBottom: spacing.md }}>
        <Figure value={`${tr.status.medicines(products)},`} label={tr.status.medicines(products)} style={total} />
        <Figure value={tr.status.boxes(boxes)} label={tr.status.boxes(boxes)} style={total} />
      </View>
      {counts.length > 0 ? (
        <View style={{ marginBottom: spacing.md }}>
          <TileGrid wanted={3}>{counts}</TileGrid>
        </View>
      ) : null}
      <View style={{ gap: spacing.sm }}>
        <Button label={tr.cabinet.add} icon={Plus} onPress={onAdd} />
        {canScan ? <Button label={tr.addBox.scan} icon={ScanLine} variant="secondary" onPress={() => router.push({ pathname: "/add-box", params: { scan: "1" } })} /> : null}
        <TileGrid wanted={3}>
          {[
            <ActionTile key="search" icon={Search} label={tr.catalogue.searchShort} onPress={() => router.push({ pathname: "/add-box", params: { search: "1" } })} />,
            <ActionTile key="dose" icon={CalendarClock} label={tr.doses.quickAdd} onPress={() => router.push("/dose-plan")} />,
            <ActionTile key="prescription" icon={FileUp} label={tr.doses.uploadPrescription} onPress={() => router.push("/add-document")} />,
          ]}
        </TileGrid>
      </View>
    </Card>
  );
}

/**
 * Durum (`docs/TASKS.md` F1.22, F1.23, F1.26): what the cabinet holds, then
 * its cards in the order this device keeps — the boxes whose day has come or
 * is coming, the lists drawn from them, each box's stage, whose they are, and
 * what changed last. A count opens Dolabım's list with its filter set.
 */
export default function Status() {
  const router = useRouter();
  const { palette } = useTheme();
  const cabinet = useShownCabinet();
  const people = usePeople();
  const { shows, writes } = useHouseholds();
  const plans = useDosePlans().data.filter((plan) => shows(plan.cabinetId));
  const answers = useDoseAnswers(localDay(), localDay()).data.filter((answer) => shows(answer.cabinetId));
  const { unread } = useNotices();
  const pull = usePullSync();
  const [layout, setLayout] = useState<CardLayout | null>(null);
  useFocusEffect(useCallback(() => void readCardLayout().then(setLayout, () => setLayout(layoutFrom(null))), []));
  const add = () => router.push("/add-box");

  if (cabinet.status === "error") {
    return (
      <Screen width="workspace" title={tr.tabs.status}>
        <ReadFailed queries={[cabinet]} />
      </Screen>
    );
  }
  if (cabinet.status === "loading") return <Screen width="workspace" title={tr.tabs.status} />;
  if (cabinet.data.length === 0) {
    return (
      <Screen width="workspace" title={tr.tabs.status}>
        <Attention />
        <EmptyState icon={House} title={tr.status.emptyTitle} hint={tr.status.emptyHint} skeleton action={<Button label={tr.cabinet.addFirst} icon={Plus} onPress={add} />} />
        <FirstRunTour />
      </Screen>
    );
  }

  const today = localDay();
  const all = cabinet.data.flatMap((product) => product.boxes.map((box) => ({ product, box })));
  // A box that left the cabinet asks for nothing.
  const home = all.filter(({ box }) => box.disposition == null);
  const { by, opened, stock } = sorted(home, today);
  const products = new Set(home.map(({ product }) => product.id)).size;
  const open = (box: CabinetBox) => router.push({ pathname: "/box/[id]", params: { id: box.id } });
  // How long it has or had is the pill's; the line says which day.
  const printed = (box: CabinetBox) => (box.expiresOn ? tr.cabinet.expires(formatDay(box.expiresOn)) : tr.cabinet.noExpiry);
  const openEnd = (box: CabinetBox) => tr.cabinet.openUntil(formatDay(lastOpenDay(box.openedOn, box.useWithinDays)!));
  const amount = (box: CabinetBox) => (isEmpty(box) ? tr.status.usedUp : tr.cabinet.remaining(formatAmount(box.remainingMilli), tr.units[box.unit]));
  const changed = (box: CabinetBox) => {
    const day = formatDay(localDay(new Date(box.updatedAt)));
    return box.updatedAt === box.createdAt ? tr.status.added(day) : tr.status.edited(day);
  };

  const boxRows = (held: Held[], icon: typeof Clock, tone: "error" | "warning" | null, subtitle: (box: CabinetBox) => string, pilled = true) =>
    held.map(({ product, box }) => (
      <ListRow
        key={box.id}
        icon={icon}
        iconColor={tone ? palette[tone] : undefined}
        title={tr.common.boxName(product, box)}
        subtitle={subtitle(box)}
        pill={pilled ? boxPill(box, today) : null}
        chevron
        onPress={() => open(box)}
      />
    ));
  const card = (title: string, rows: ReactNode[]) =>
    rows.length === 0 ? null : (
      <>
        <SectionHeader>{title}</SectionHeader>
        <Card rows>{rows}</Card>
      </>
    );
  // The first few, soonest first, and a last row to the rest when the card is cut short.
  const listCard = (title: string, held: Held[], view: BoxView, icon: typeof Clock, tone: "error" | "warning" | null, subtitle: (box: CabinetBox) => string) =>
    card(title, [
      ...boxRows(held.slice(0, RECENT), icon, tone, subtitle),
      ...(held.length > RECENT ? [<ListRow key="all" icon={ListFilter} title={tr.status.seeAll} chevron onPress={() => openCabinet({ view })} />] : []),
    ]);

  // As Dolabım's chips count them, and the tile opens that list: a view with nothing in it is no tile.
  const counts = ([["expired", "error"], ["soon", "warning"], ["low", "neutral"]] as const).flatMap(([view, tone]) => {
    const count = home.filter(({ box }) => inView(view, box, today)).length;
    return count === 0 ? [] : [<CountTile key={view} count={count} label={tr.cabinet.views[view]} tone={tone} onPress={() => openCabinet({ view })} />];
  });
  const owned = people.data.flatMap((person) => {
    const count = home.filter(({ box }) => box.personId === person.id).length;
    return count === 0 ? [] : [{ person, count }];
  });
  const doses = dosesOfDay(plans, answers, today, new Date());
  const doseRows = () => {
    // Put off, a dose is still to be answered, as the calendar says.
    const next = doses.find((dose) => dose.state === "due" || dose.state === "upcoming" || dose.state === "snoozed");
    const plan = plans.find((each) => each.id === next?.planId);
    return [
      <ListRow
        key="next"
        icon={Pill}
        iconColor={next?.state === "due" ? palette.warning : undefined}
        title={next ? tr.common.joined(tr.doses.next(next.dueTime, plan?.name ?? ""), next.state === "due" ? tr.doses.states.due : undefined) : tr.doses.allAnswered}
        subtitle={tr.doses.todayCount(doses.filter((dose) => dose.state === "taken").length, doses.length)}
        chevron
        onPress={() => router.push("/doses")}
      />,
      // Its time come, it is answered here in one tap; the calendar keeps the other answers.
      next?.state === "due" && plan && writes(plan.cabinetId) ? (
        <View key="take" style={{ alignItems: "flex-start", marginLeft: controlSize.compact + spacing.md, marginBottom: spacing.md }}>
          <Button label={tr.doses.answers.taken} size="sm" onPress={() => void answerWithUndo(next, "taken", writes)} />
        </View>
      ) : null,
    ];
  };
  const recent = [...all].sort((a, b) => b.box.updatedAt.localeCompare(a.box.updatedAt)).slice(0, RECENT);
  const cards: Record<StatusCard, ReactNode> = {
    doses: doses.length === 0 ? null : card(tr.doses.todaySection, doseRows()),
    lists: card(tr.status.listsSection, [
      <ListRow key="buy" icon={ShoppingBasket} title={tr.toBuy.title} subtitle={tr.toBuy.count(cabinet.data.filter((product) => product.wanted).length)} chevron onPress={() => router.push("/to-buy")} />,
      <ListRow key="history" icon={History} title={tr.history.title} subtitle={tr.history.hint} chevron onPress={() => router.push("/history")} />,
      ...(by.expired.length > 0
        ? [<ListRow key="dispose" icon={PackageX} iconColor={palette.error} title={tr.toDispose.title} subtitle={tr.toDispose.count(by.expired.length)} chevron onPress={() => router.push("/to-dispose")} />]
        : []),
    ]),
    expired: listCard(tr.status.expiredSection, by.expired, "expired", CalendarX, "error", printed),
    soon: listCard(tr.status.soonSection, by.soon, "soon", Clock, "warning", printed),
    opened: listCard(tr.status.openedSection, opened, "open", PackageOpen, "warning", openEnd),
    stock: listCard(tr.status.stockSection, stock, "low", PackageMinus, null, amount),
    undated: listCard(tr.status.undatedSection, by.unknown, "undated", Clock, null, printed),
    boxes: card(
      tr.status.boxesSection,
      STAGES.flatMap(([view, icon]) => {
        const count = all.filter(({ box }) => inView(view, box, today)).length;
        return count === 0 ? [] : [<ListRow key={view} icon={icon} title={tr.cabinet.views[view]} subtitle={tr.status.boxes(count)} chevron onPress={() => openCabinet({ view })} />];
      }),
    ),
    people: card(
      tr.status.peopleSection,
      owned.map(({ person, count }) => (
        <ListRow key={person.id} leading={<PersonMark person={person} />} title={person.name} subtitle={tr.status.boxes(count)} chevron onPress={() => openCabinet({ person: person.id })} />
      )),
    ),
    recent: card(tr.status.recentSection, boxRows(recent, RotateCcwClock, null, changed, false)),
  };

  return (
    <Screen
      title={tr.tabs.status}
      width="workspace"
      onRefresh={pull}
      actions={
        <View style={{ flexDirection: "row", gap: spacing.xs }}>
          <IconButton icon={SlidersHorizontal} label={tr.statusCards.title} onPress={() => router.push("/status-cards")} />
          <IconButton
            icon={Bell}
            label={tr.common.withDetail(tr.notices.title, tr.notices.count(unread))}
            text={unread > 0 ? String(unread) : undefined}
            tone={unread > 0 ? "primary" : "default"}
            onPress={() => router.push("/notices")}
          />
        </View>
      }
    >
      <Attention />
      <Summary products={products} boxes={home.length} counts={counts} onAdd={add} />
      {by.expired.length + by.soon.length + opened.length === 0 ? <Notice tone="success" text={tr.status.allGood} /> : null}
      <WorkspaceGrid>
        {layout?.order.filter((id) => !layout.hidden.includes(id) && cards[id] != null).map((id) => <Fragment key={id}>{cards[id]}</Fragment>)}
      </WorkspaceGrid>
      <FirstRunTour />
    </Screen>
  );
}

