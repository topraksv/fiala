/**
 * The boxes to get rid of (`docs/TASKS.md` F1.23): expired and still at home.
 * Leaving marks a box disposed rather than deleting it, so its record and
 * history stay; the undo bar takes it back. How to get rid of one is the
 * Sıfır Atık guide's, in three lines and a link to it (F7.9).
 */

import { View } from "react-native";
import ExternalLink from "lucide-react-native/icons/external-link";
import PackageCheck from "lucide-react-native/icons/package-check";
import PackageX from "lucide-react-native/icons/package-x";

import { editBoxes, type CabinetBox, type CabinetProduct } from "../data/cabinet";
import { useHouseholds, useLocations, usePeople, useShownCabinet } from "../data/hooks";
import { SOON_DAYS, expiryState, isEmpty, localDay } from "../domain/boxes";
import { undoRows } from "../kit/db/mutations";
import { tr } from "../i18n/tr";
import { Body, Button, Card, EmptyState, FinishCard, Intro, ListRow, ReadFailed, Screen, SectionHeader } from "../ui/components";
import { appError } from "../kit/ui/dialog";
import { boxPill } from "../ui/expiry-pill";
import { openLink } from "../ui/guide";
import { amountLeft, PersonMark } from "../ui/named-choices";
import { spacing, type, useTheme, weight } from "../ui/theme";
import { showUndo } from "../kit/ui/undo";

type Held = { product: CabinetProduct; box: CabinetBox };

/** The ministry's own page on medicine waste: where it goes, and why not the sink. */
const WASTE_GUIDE = "https://sifiratik.gov.tr/sifir-atik/atik-ayirma-kilavuzu/ilac";

/** The ladder's 15-point step, which only the button's role names. */
const step = { ...type.button, fontWeight: weight.regular, fontVariant: ["tabular-nums"] as "tabular-nums"[] };

function HowToDispose() {
  return (
    <>
      <SectionHeader>{tr.toDispose.howTitle}</SectionHeader>
      <Card rows>
        <View style={{ paddingVertical: spacing.md, gap: spacing.sm }}>
          {tr.toDispose.how.map((line, at) => (
            <View key={line} style={{ flexDirection: "row", gap: spacing.sm }}>
              <Body muted style={step}>{`${at + 1}.`}</Body>
              <Body style={[step, { flex: 1 }]}>{line}</Body>
            </View>
          ))}
        </View>
        <ListRow icon={ExternalLink} title={tr.toDispose.guide} subtitle={tr.toDispose.guideSource} onPress={() => void openLink(WASTE_GUIDE)} />
      </Card>
    </>
  );
}

export default function ToDispose() {
  const { palette } = useTheme();
  const cabinet = useShownCabinet();
  const people = usePeople().data;
  const places = useLocations().data;
  const today = localDay();
  // As Durum counts them: an empty box asks for nothing.
  const expired: Held[] = cabinet.data.flatMap((product) =>
    product.boxes
      .filter((box) => box.disposition == null && !isEmpty(box) && expiryState(box.expiresOn, today, box.soonDays ?? SOON_DAYS) === "expired")
      .map((box) => ({ product, box })),
  );
  const nameOf = ({ product, box }: Held) => tr.common.boxName(product, box);
  const { writes } = useHouseholds();
  // A household the person only reads keeps its boxes on the list, for whoever may mark them.
  const theirs = expired.filter(({ box }) => writes(box.cabinetId));

  const dispose = async (held: readonly Held[]) => {
    try {
      const written = await editBoxes(held.map(({ box }) => box.id), { disposition: "disposed" });
      if (written) showUndo(tr.toDispose.doneNotice(held.length), () => undoRows(written));
    } catch {
      await appError(tr.errors.saveFailed);
    }
  };

  if (cabinet.status === "error") {
    return (
      <Screen back="/" title={tr.toDispose.title}>
        <ReadFailed queries={[cabinet]} />
      </Screen>
    );
  }
  return (
    <Screen back="/" title={tr.toDispose.title}>
      {cabinet.status === "loading" ? null : expired.length === 0 ? (
        <EmptyState icon={PackageCheck} title={tr.toDispose.emptyTitle} hint={tr.toDispose.emptyHint} />
      ) : (
        <>
          <Intro>{tr.toDispose.hint}</Intro>
          <View style={{ gap: spacing.md, marginBottom: spacing.md }}>
            {expired.map((held) => {
              const { box } = held;
              const person = people.find((each) => each.id === box.personId);
              return (
                <FinishCard
                  key={box.id}
                  icon={person ? undefined : PackageX}
                  iconColor={palette.error}
                  leading={person ? <PersonMark person={person} /> : undefined}
                  title={nameOf(held)}
                  subtitle={tr.common.joined(
                    person?.name,
                    places.find((each) => each.id === box.locationId)?.name,
                    tr.cabinet.expires(box.expiresOn),
                    amountLeft(box),
                  )}
                  pill={boxPill(box, today)}
                  finish={theirs.includes(held) ? { icon: PackageCheck, label: tr.toDispose.done(nameOf(held)), text: tr.toDispose.doneShort, run: () => void dispose([held]) } : undefined}
                />
              );
            })}
          </View>
          {theirs.length > 1 ? (
            <View style={{ marginBottom: spacing.md }}>
              <Button label={tr.toDispose.all} onPress={() => void dispose(theirs)} />
            </View>
          ) : null}
        </>
      )}
      {cabinet.status === "loading" ? null : <HowToDispose />}
    </Screen>
  );
}
