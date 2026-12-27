/**
 * One medicine as the cabinet knows it (`docs/TASKS.md` F1.19): its fields,
 * note and photo, its star and tags (F1.17), whether it is on the list to buy
 * (F1.23), what is left across its boxes, each box apart, and its dose plans
 * (F3.7). What is set once — tags, photo, the fields — waits behind "Düzenle"
 * (F7.14): the page opens on what is left and where.
 * A change here is the product's; a box keeps its own days and amount.
 */

import { useRef, useState } from "react";
import { Text, View, type ViewInstance } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import BookOpen from "lucide-react-native/icons/book-open";
import Flag from "lucide-react-native/icons/flag";
import Info from "lucide-react-native/icons/info";
import Package from "lucide-react-native/icons/package";
import Pencil from "lucide-react-native/icons/pencil";
import Plus from "lucide-react-native/icons/plus";
import Star from "lucide-react-native/icons/star";
import Tag from "lucide-react-native/icons/tag";
import TagPlus from "lucide-react-native/icons/tag-plus";

import { addNamed, editProduct, setPhoto, tagProduct, type CabinetBox, type Named, type ProductFields } from "../../data/cabinet";
import { useCabinet, useHouseholds, useTags } from "../../data/hooks";
import { formatAmount, formatDay, localDay, printedGtin } from "../../domain/boxes";
import type { NewPhoto } from "../../kit/data/photos";
import { tr } from "../../i18n/tr";
import { catalogueByGtin } from "../../services/guide";
import { Button, Card, Divider, IconButton, ListRow, Missing, Screen, SectionHeader, StatusPill, ToggleRow } from "../../ui/components";
import { appError, appPrompt } from "../../kit/ui/dialog";
import { LinkedDocuments } from "../../ui/documents";
import { ProductPlans } from "../../ui/doses";
import { Figure } from "../../kit/ui/figure";
import { RowMotion } from "../../kit/ui/layout-motion";
import { bornHere } from "../../kit/ui/row-birth";
import { productPill } from "../../ui/expiry-pill";
import { ViewOnly } from "../../ui/named-choices";
import { PhotoField } from "../../kit/ui/photo-field";
import { StockBar } from "../../ui/stock-bar";
import { spacing, type, useTheme } from "../../ui/theme";

type Editable = keyof Omit<ProductFields, "gtin">;

/** Each field, its label and the server's ceiling, so a refusal is said here rather than set aside by sync. */
const FIELDS: readonly [Editable, string, number][] = [
  ["name", tr.addBox.name, 200],
  ["activeSubstance", tr.addBox.substance, 500],
  ["strength", tr.addBox.strength, 100],
  ["form", tr.addBox.form, 100],
  ["pack", tr.addBox.pack, 100],
  ["brand", tr.addBox.brand, 200],
  ["manufacturer", tr.addBox.manufacturer, 200],
];

/** What the counted boxes hold, unit by unit: two units never add up. */
function totals(boxes: readonly CabinetBox[]): string | undefined {
  const byUnit = new Map<CabinetBox["unit"], number>();
  for (const box of boxes) if (box.counted) byUnit.set(box.unit, (byUnit.get(box.unit) ?? 0) + box.remainingMilli);
  return byUnit.size ? [...byUnit].map(([unit, milli]) => `${formatAmount(milli)} ${tr.units[unit]}`).join(", ") : undefined;
}

export default function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  // The barcode is the one key the cabinet and the list share; a name can match the wrong strength.
  async function openInGuide(gtin: string) {
    const found = await catalogueByGtin(gtin);
    if (!found) return appError(tr.product.guideUnreachable);
    if (!found[0]) return appError(tr.product.notInGuide);
    router.push({ pathname: "/medicine/[id]", params: { id: found[0].id } });
  }
  const cabinet = useCabinet();
  const [more, setMore] = useState(false);
  const newTag = useRef<ViewInstance>(null);
  const allTags = useTags();
  const { writes } = useHouseholds();
  const product = cabinet.data.find((each) => each.id === id);
  const tags = allTags.data.filter((tag) => tag.cabinetId === product?.cabinetId);

  if (!product) {
    return (
      <Screen back="/cabinet" title={tr.tabs.cabinet}>
        <Missing query={cabinet} text={tr.product.notFound} />
      </Screen>
    );
  }

  const editable = writes(product.cabinetId);
  // What only someone who may change the product is given.
  const changing = <T,>(control: T) => (editable ? control : undefined);
  const attempt = async (write: () => Promise<unknown>) => {
    try {
      await write();
    } catch {
      await appError(tr.errors.saveFailed);
    }
  };
  const change = async (field: Editable | "note", label: string, maxLength: number) => {
    const typed = await appPrompt(label, field === "note" ? tr.product.noteMessage : "", {
      confirmLabel: tr.common.save,
      initialValue: product[field] ?? "",
      examples: field === "note" ? tr.product.noteExamples : undefined,
      multiline: field === "note",
      maxLength,
      clearable: field !== "name",
    });
    // The prompt never confirms an empty name (not clearable); any other field emptied is no longer known.
    if (typed == null) return;
    await attempt(() => editProduct(product.id, { [field]: typed.trim() || null }));
  };

  const addTag = async () => {
    const name = (await appPrompt(tr.names.add.tags, tr.names.hint.tags, { confirmLabel: tr.addBox.add, examples: tr.placeholders.tag, maxLength: 80 }))?.trim();
    if (!name) return;
    bornHere(newTag);
    await attempt(async () => tagProduct(product.id, await addNamed("tags", product.cabinetId, name), true));
  };

  // What is left is what is at home: a box lost, thrown away or archived keeps its record, not its count.
  const home = product.boxes.filter((box) => box.disposition == null);

  // What is set once waits behind one control in the header, open under the summary where it was asked for.
  const details = (
    <IconButton icon={editable ? Pencil : Info} label={editable ? tr.product.edit : tr.product.detailsSection} on={more} expanded={more} onPress={() => setMore(!more)} />
  );

  return (
    <Screen
      back="/cabinet"
      title={product.name}
      actions={
        <>
          {changing(<IconButton icon={Star} label={tr.product.star} on={product.starred} onPress={() => void attempt(() => editProduct(product.id, { starred: !product.starred }))} />)}
          {details}
        </>
      }
    >
      <ViewOnly cabinetId={product.cabinetId} />
      <Summary boxes={home} wanted={editable ? product.wanted : null} onWanted={(wanted) => void attempt(() => editProduct(product.id, { wanted }))} />

      {more ? (
        <>
          {editable ? (
            <>
              <SectionHeader>{tr.product.tagsSection}</SectionHeader>
              {tags.length > 0 ? (
                <Card rows>
                  {tags.map((tag) => {
                    const on = product.tagIds.includes(tag.id);
                    return (
                      <RowMotion key={tag.id} bornFrom={newTag}>
                        <ListRow icon={Tag} title={tag.name} selected={on} onPress={() => void attempt(() => tagProduct(product.id, tag.id, !on))} />
                      </RowMotion>
                    );
                  })}
                </Card>
              ) : null}
              <View ref={newTag} collapsable={false} style={{ alignSelf: "flex-start", marginBottom: spacing.lg }}>
                <Button label={tr.names.add.tags} icon={TagPlus} variant="ghost" size="sm" onPress={() => void addTag()} />
              </View>
            </>
          ) : (
            <ReadTags tags={tags.filter((tag) => product.tagIds.includes(tag.id))} />
          )}

          <PhotoField name={product.name} photoId={product.photoId} thumb={product.thumb} onChange={changing((photo: NewPhoto | null) => void attempt(() => setPhoto("products", product.id, photo)))} />

          <SectionHeader>{tr.product.detailsSection}</SectionHeader>
          <Card rows>
            {FIELDS.map(([field, label, maxLength]) => (
              <ListRow key={field} title={label} subtitle={product[field] ?? tr.box.unknown} chevron={editable} onPress={changing(() => void change(field, label, maxLength))} />
            ))}
            {product.gtin ? <ListRow title={tr.addBox.barcode} subtitle={printedGtin(product.gtin)} /> : null}
            <ListRow title={tr.product.note} subtitle={product.note ?? tr.product.noteEmpty} chevron={editable} onPress={changing(() => void change("note", tr.product.note, 2000))} />
          </Card>
        </>
      ) : null}

      <SectionHeader>{tr.product.boxesSection}</SectionHeader>
      <Card rows>
        {product.boxes.map((box) => (
          <ListRow
            key={box.id}
            icon={Package}
            title={box.expiresOn ? tr.cabinet.expires(formatDay(box.expiresOn)) : tr.cabinet.noExpiry}
            subtitle={tr.common.joined(
              box.nickname ?? undefined,
              box.disposition ? tr.cabinet.dispositions[box.disposition] : undefined,
              box.counted ? tr.cabinet.remaining(formatAmount(box.remainingMilli), tr.units[box.unit]) : tr.cabinet.uncounted,
            )}
            footer={home.length > 1 && !box.disposition ? <StockBar box={box} /> : undefined}
            chevron
            onPress={() => router.push({ pathname: "/box/[id]", params: { id: box.id } })}
          />
        ))}
        {editable ? (
          <View style={{ paddingVertical: spacing.sm }}>
            <Button label={tr.product.addBox} icon={Plus} variant="secondary" onPress={() => router.push({ pathname: "/add-box", params: { product: product.id } })} />
          </View>
        ) : null}
      </Card>

      <ProductPlans productId={product.id} editable={editable} />
      <LinkedDocuments target={{ product: product.id }} editable={editable} />

      {product.gtin ? (
        <Card rows>
          <ListRow icon={BookOpen} title={tr.product.inGuide} chevron onPress={() => void openInGuide(product.gtin!)} />
          <ListRow
            icon={Flag}
            title={tr.catalogue.report}
            chevron
            onPress={() => router.push({ pathname: "/feedback", params: { category: "data", message: tr.catalogue.reportMessage(product.name, printedGtin(product.gtin!)) } })}
          />
        </Card>
      ) : null}
    </Screen>
  );
}

/** What is left across the boxes at home, how near the worst of their days is, and for whoever may change it the switch onto the list to buy. */
function Summary({ boxes, wanted, onWanted }: { boxes: readonly CabinetBox[]; wanted: boolean | null; onWanted: (wanted: boolean) => void }) {
  const { palette } = useTheme();
  const pill = productPill(boxes, localDay());
  const total = totals(boxes);
  return (
    <Card>
      <View style={{ gap: spacing.md }}>
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: spacing.md }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[type.small, { color: palette.textSecondary }]}>{tr.product.totalSection}</Text>
            {total ? (
              // The ladder's 24-point step, which only the calculator's role names.
              <Figure value={total} label={total} style={{ ...type.figure, color: palette.textStrong }} />
            ) : (
              <Text style={[type.sectionTitle, { color: palette.textStrong }]}>{tr.cabinet.uncounted}</Text>
            )}
          </View>
          {pill ? <StatusPill {...pill} /> : null}
        </View>
        {boxes.length === 1 ? <StockBar box={boxes[0]!} tall /> : null}
        {wanted == null ? null : (
          <>
            <Divider flush />
            <ToggleRow title={tr.product.wanted} value={wanted} onValueChange={onWanted} />
          </>
        )}
      </View>
    </Card>
  );
}

/** Read, a product's tags are the ones it has: every tag is listed only to be put on. */
function ReadTags({ tags }: { tags: readonly Named[] }) {
  if (tags.length === 0) return null;
  return (
    <>
      <SectionHeader>{tr.product.tagsSection}</SectionHeader>
      <Card rows>
        {tags.map((tag) => (
          <ListRow key={tag.id} icon={Tag} title={tag.name} />
        ))}
      </Card>
    </>
  );
}
