/**
 * Which of Durum's cards show, and in what order (`docs/TASKS.md` F1.26):
 * each is dragged by its grip and hides with its own switch, saved as it
 * changes. Pushed from Durum's header.
 */

import { useEffect, useState } from "react";
import { View } from "react-native";

import { tr } from "../i18n/tr";
import { Body, Card, Divider, ListRow, Screen, Toggle } from "../ui/components";
import { appError } from "../kit/ui/dialog";
import { DraggableList, ReorderGrip } from "../kit/ui/drag-list";
import { layoutFrom, readCardLayout, saveCardLayout, type CardLayout, type StatusCard } from "../ui/status-cards";
import { spacing, type } from "../ui/theme";

/** Each card by the title it has on Durum. */
const NAMES: Record<StatusCard, string> = {
  doses: tr.doses.todaySection,
  lists: tr.status.listsSection,
  expired: tr.status.expiredSection,
  soon: tr.status.soonSection,
  opened: tr.status.openedSection,
  stock: tr.status.stockSection,
  undated: tr.status.undatedSection,
  boxes: tr.status.boxesSection,
  people: tr.status.peopleSection,
  recent: tr.status.recentSection,
};

const keyOf = (card: StatusCard) => card;

export default function StatusCards() {
  const [layout, setLayout] = useState<CardLayout | null>(null);
  const [dragging, setDragging] = useState(false);
  useEffect(() => void readCardLayout().then(setLayout, () => setLayout(layoutFrom(null))), []);
  if (!layout) return <Screen back="/" title={tr.statusCards.title} />;

  const change = (next: CardLayout) => {
    setLayout(next);
    return saveCardLayout(next);
  };
  const show = (card: StatusCard, on: boolean) =>
    void change({ ...layout, hidden: on ? layout.hidden.filter((each) => each !== card) : [...layout.hidden, card] }).catch(() => appError(tr.errors.saveFailed));
  return (
    <Screen back="/" title={tr.statusCards.title} scrollEnabled={!dragging}>
      <Body muted style={[type.small, { marginBottom: spacing.md }]}>{tr.statusCards.hint}</Body>
      <Card rows>
        <DraggableList
          items={layout.order}
          keyOf={keyOf}
          gap={0}
          // The list says a failed write itself.
          onReorder={(order) => change({ ...layout, order: order as StatusCard[] })}
          onDragging={setDragging}
          renderRow={(card, handle, position) => (
            <View>
              <ListRow
                leading={<ReorderGrip handle={handle} label={tr.statusCards.reorder(NAMES[card])} position={position + 1} count={layout.order.length} />}
                title={NAMES[card]}
                right={<Toggle label={tr.statusCards.show(NAMES[card])} value={!layout.hidden.includes(card)} onValueChange={(on) => show(card, on)} />}
              />
              {position < layout.order.length - 1 ? <Divider flush /> : null}
            </View>
          )}
        />
      </Card>
    </Screen>
  );
}
