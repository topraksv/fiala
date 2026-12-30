/**
 * The cabinet's list of what to buy (`docs/TASKS.md` F1.23): the products
 * marked on their page, and those whose every box at home is running low,
 * offered to be marked. It leaves the app as text, never to Gital: the
 * family excluded that bridge. A swipe ticks a row off, as its button does.
 */

import { View } from "react-native";
import Check from "lucide-react-native/icons/check";
import Plus from "lucide-react-native/icons/plus";
import Share from "lucide-react-native/icons/share";
import ShoppingBasket from "lucide-react-native/icons/shopping-basket";

import { editProduct, type CabinetProduct } from "../data/cabinet";
import { useHouseholds, useShownCabinet } from "../data/hooks";
import { formatAmount, isEmpty, isLow } from "../domain/boxes";
import { tr } from "../i18n/tr";
import { shareText } from "../kit/services/share";
import { Button, Card, EmptyState, FinishCard, IconButton, ListRow, ReadFailed, Screen, SectionHeader } from "../ui/components";
import { appError } from "../kit/ui/dialog";
import { spacing } from "../ui/theme";
import { showNotice, showUndo } from "../kit/ui/undo";

const titleOf = (product: CabinetProduct) => tr.common.joined(product.name, product.strength ?? undefined);
/** Why a product is offered: what is left of each of its boxes at home. */
const leftOf = (product: CabinetProduct) =>
  tr.common.joined(
    ...new Set(product.boxes.filter((box) => box.disposition == null).map((box) => (isEmpty(box) ? tr.status.usedUp : tr.cabinet.remaining(formatAmount(box.remainingMilli), tr.units[box.unit])))),
  );

export default function ToBuy() {
  const cabinet = useShownCabinet();
  const { writes } = useHouseholds();
  const wanted = cabinet.data.filter((product) => product.wanted);
  const running = cabinet.data.filter((product) => {
    const home = product.boxes.filter((box) => box.disposition == null);
    return !product.wanted && home.length > 0 && home.every((box) => isEmpty(box) || isLow(box));
  });

  const mark = async (product: CabinetProduct, on: boolean) => {
    try {
      await editProduct(product.id, { wanted: on });
      if (!on) showUndo(tr.toBuy.boughtNotice(titleOf(product)), () => editProduct(product.id, { wanted: true }));
    } catch {
      await appError(tr.errors.saveFailed);
    }
  };
  const share = async () => {
    try {
      const text = [tr.toBuy.title, ...wanted.map((product) => `• ${titleOf(product)}`)].join("\n");
      if ((await shareText(text)) === "clipboard") showNotice(tr.toBuy.copied);
    } catch {
      await appError(tr.errors.shareFailed);
    }
  };

  if (cabinet.status === "error") {
    return (
      <Screen back="/" title={tr.toBuy.title}>
        <ReadFailed queries={[cabinet]} />
      </Screen>
    );
  }
  return (
    <Screen
      back="/"
      title={tr.toBuy.title}
      actions={wanted.length > 0 ? <IconButton icon={Share} label={tr.toBuy.share} onPress={() => void share()} /> : null}
    >
      {cabinet.status === "loading" ? null : wanted.length === 0 ? (
        <EmptyState icon={ShoppingBasket} title={tr.toBuy.emptyTitle} hint={tr.toBuy.emptyHint} />
      ) : (
        <View style={{ gap: spacing.md }}>
          {wanted.map((product) => (
            <FinishCard
              key={product.id}
              title={titleOf(product)}
              subtitle={tr.common.joined(product.pack ?? undefined, product.brand ?? undefined)}
              finish={writes(product.cabinetId) ? { icon: Check, label: tr.toBuy.bought(titleOf(product)), text: tr.toBuy.boughtShort, run: () => void mark(product, false) } : undefined}
            />
          ))}
        </View>
      )}
      {running.length > 0 ? (
        <View>
          <SectionHeader>{tr.status.stockSection}</SectionHeader>
          <Card rows>
            {running.map((product) => (
              <ListRow
                key={product.id}
                title={titleOf(product)}
                subtitle={leftOf(product)}
                right={writes(product.cabinetId) ? <Button icon={Plus} label={tr.toBuy.addShort} accessibilityLabel={tr.toBuy.add(titleOf(product))} variant="secondary" size="sm" onPress={() => void mark(product, true)} /> : undefined}
              />
            ))}
          </Card>
        </View>
      ) : null}
    </Screen>
  );
}
