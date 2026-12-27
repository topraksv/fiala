/**
 * A document as every list draws it (`docs/TASKS.md` F3.2, F3.4): Belgeler's,
 * and a box's or a product's own, which lists the documents linked to it and
 * adds one already linked.
 */

import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import Archive from "lucide-react-native/icons/archive";
import FileImage from "lucide-react-native/icons/file-image";
import FileText from "lucide-react-native/icons/file-text";
import Plus from "lucide-react-native/icons/plus";

import { archiveDocuments, chosenFor, type CabinetDocument } from "../data/documents";
import type { Leaflet } from "../domain/leaflet";
import { DOCUMENT_KINDS } from "../parts/schema";
import { useDocuments, useHouseholds, usePeople } from "../data/hooks";
import { formatDay } from "../domain/boxes";
import { tr } from "../i18n/tr";
import { undoRows } from "../kit/db/mutations";
import { AddPrompt, Body, Button, Card, ChoiceTile, ListRow, SectionHeader } from "./components";
import { appError } from "../kit/ui/dialog";
import { radioGroupKeys } from "../kit/ui/keys";
import { RowMotion } from "../kit/ui/layout-motion";
import { RowSwipe } from "../kit/ui/row-swipe";
import { TileGrid } from "../kit/ui/tiles";
import { showUndo } from "../kit/ui/undo";
import { controlSize, spacing, type } from "./theme";

export const KINDS = DOCUMENT_KINDS.map((id) => ({ id, name: tr.documents.kinds[id] }));

/** Its title, or its kind where none was given. */
export const documentTitle = (document: Pick<CabinetDocument, "title" | "kind">) => document.title || tr.documents.kinds[document.kind];

/** Into the archive, with the way back in the undo bar, or out of it. */
export async function archiveDocument({ id, archived }: Pick<CabinetDocument, "id" | "archived">): Promise<void> {
  try {
    const written = await archiveDocuments([id], !archived);
    if (!archived) showUndo(tr.documents.archived, () => undoRows(written));
  } catch {
    await appError(tr.errors.saveFailed);
  }
}

export function DocumentRows({ documents, household, swipes = false }: { documents: readonly CabinetDocument[]; household?: { id: string; name: string } | null; /** A swipe archives, which the document's own page does too. */ swipes?: boolean }) {
  const router = useRouter();
  const { me, writes } = useHouseholds();
  const people = usePeople().data;
  return (
    <Card rows>
      {documents.map((document) => {
        const archivable = swipes && !document.archived && writes(document.cabinetId) && chosenFor(document, me);
        return (
          <RowMotion key={document.id}>
            <RowSwipe right={archivable ? { icon: Archive, tone: "secondary", label: tr.documents.archive, run: () => void archiveDocument(document) } : undefined}>
              <ListRow
                icon={document.fileType === "jpeg" ? FileImage : FileText}
                title={documentTitle(document)}
                subtitle={tr.common.joined(
                  document.title ? tr.documents.kinds[document.kind] : undefined,
                  document.issuedOn ? formatDay(document.issuedOn) : undefined,
                  people.find((person) => person.id === document.personId)?.name,
                  // Whose cabinet, once there are two to tell apart.
                  household ? (document.cabinetId === household.id ? household.name : tr.households.private) : undefined,
                  document.archived ? tr.documents.inArchive : undefined,
                  ...document.names,
                )}
                chevron
                onPress={() => router.push({ pathname: "/document/[id]", params: { id: document.id } })}
              />
            </RowSwipe>
          </RowMotion>
        );
      })}
    </Card>
  );
}

/** A box's or a product's documents, and for whoever may change it one more, linked as it is added. */
export function LinkedDocuments({ target, editable }: { target: { package: string } | { product: string }; editable: boolean }) {
  const router = useRouter();
  const linked = useDocuments().data.filter((document) => ("package" in target ? document.packageIds.includes(target.package) : document.productIds.includes(target.product)));
  if (linked.length === 0 && !editable) return null;
  const add = () => router.push({ pathname: "/add-document", params: target });
  return (
    <>
      <SectionHeader>{tr.documents.title}</SectionHeader>
      {linked.length === 0 ? (
        <AddPrompt text={tr.documents.emptyTitle} label={tr.documents.add} onPress={add} />
      ) : (
        <>
          <DocumentRows documents={linked} />
          {editable ? (
            <View style={{ alignItems: "flex-start", marginBottom: spacing.lg }}>
              <Button label={tr.documents.add} icon={Plus} variant="ghost" size="sm" onPress={add} />
            </View>
          ) : null}
        </>
      )}
    </>
  );
}

/** One choice of a few as tiles on a card, `wanted` to a row at most: a long name wraps in a tile, where a chip would run off the edge. */
export function Tiles<T extends string | null>({ label, options, chosen, wanted = 3, onChoose }: { label: string; options: readonly { id: T; name: string }[]; chosen: T; wanted?: number; onChoose: (id: T) => void }) {
  return (
    <Card>
      <View role="radiogroup" {...radioGroupKeys()} accessibilityLabel={label}>
        <TileGrid wanted={wanted}>
          {options.map((option) => (
            <ChoiceTile key={option.id ?? "all"} label={option.name} selected={chosen === option.id} minHeight={controlSize.minimumTarget} onPress={() => onChoose(option.id)} />
          ))}
        </TileGrid>
      </View>
    </Card>
  );
}

/** A leaflet's sections (F5.2), each opened on a tap: one is read at a time, as on paper. */
export function LeafletSections({ leaflet }: { leaflet: Leaflet | null }) {
  const [shown, setShown] = useState<number | null>(null);
  if (!leaflet) return <Body muted style={{ marginBottom: spacing.md }}>{tr.documents.leafletNotFound}</Body>;
  return (
    <>
      <SectionHeader>{tr.documents.leafletSection}</SectionHeader>
      <Card rows>
        {leaflet.sections.map(({ number, paragraphs }) => (
          <View key={number}>
            <ListRow title={`${number}. ${tr.documents.leafletSections[number - 1]}`} chevron={shown !== number} onPress={() => setShown(shown === number ? null : number)} />
            {shown === number ? (
              <View style={{ gap: spacing.sm, paddingBottom: spacing.md }}>
                {paragraphs.map((paragraph, index) => (
                  <Body key={index}>{paragraph}</Body>
                ))}
              </View>
            ) : null}
          </View>
        ))}
      </Card>
      <Body muted style={[type.small, { marginBottom: spacing.md }]}>{tr.documents.leafletSource(leaflet.approvedOn ? formatDay(leaflet.approvedOn) : null)}</Body>
    </>
  );
}
