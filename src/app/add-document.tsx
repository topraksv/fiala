/**
 * Adding a document (`docs/TASKS.md` F3.2, F3.3, F3.5): its file — a photo
 * taken or chosen, or a PDF — its kind, and what is written on it. It goes to
 * the household open, as a box does (F0.3), after saying the household will
 * read it; "Özel" keeps it to the person. From a box's or a product's page it
 * is linked to it as it is saved.
 */

import { useState } from "react";
import { Image, Platform, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import Camera from "lucide-react-native/icons/camera";
import FileText from "lucide-react-native/icons/file-text";
import ImagePlus from "lucide-react-native/icons/image-plus";
import X from "lucide-react-native/icons/x";
import type { LucideIcon } from "lucide-react-native";

import { addNamed } from "../data/cabinet";
import { addDocument, byteSizeOf, DOCUMENT_BYTES, fileTypeOf, type NewDocumentFile } from "../data/documents";
import { usePeople, useSettings } from "../data/hooks";
import { profileChoice } from "../data/settings";
import type { DocumentKind } from "../parts/schema";
import { tr } from "../i18n/tr";
import { UserFacingError } from "../kit/domain/user-error";
import { readPickedBytes } from "../kit/services/picked-file";
import { base64Of } from "../kit/sync/photos";
import { Body, Card, FieldCard, IconButton, ListRow, Notice, QuietButton, Screen, SectionHeader, TextField } from "../ui/components";
import { KINDS } from "../ui/documents";
import { DateField } from "../kit/ui/date-field";
import { appConfirm, appError } from "../kit/ui/dialog";
import { useDirtyExitGuard } from "../kit/ui/dirty-exit";
import { FormActions } from "../kit/ui/form-actions";
import { askHealthConsent, CabinetChoice, NamedChoices, useCabinetChoice } from "../ui/named-choices";
import { navigateBack } from "../kit/ui/navigation";
import { Source } from "../kit/ui/photo-field";
import { Chips, TileGrid } from "../kit/ui/tiles";
import { photoPreview, radius, spacing, type, useTheme } from "../ui/theme";
import { showNotice } from "../kit/ui/undo";

/** A page's print still reads at this edge, and the file stays far below Storage's 10 MB. */
const DOCUMENT_EDGE = 2000;

const EMPTY = { title: "", reference: "", note: "" };
type Fields = typeof EMPTY;
/** What the server holds at most (migration 14). */
const MAX: Readonly<Record<keyof Fields, number>> = { title: 120, reference: 40, note: 2000 };

const orNull = (text: string) => text.trim() || null;

/** What was chosen, and what the person knows a PDF by: its own name, which the document does not keep. */
type Chosen = NewDocumentFile & { name?: string };
type Take = () => Promise<Chosen | "cancelled" | "denied">;

async function photoFile(from: "camera" | "library"): Promise<NewDocumentFile | "cancelled" | "denied"> {
  const takePhoto = (await import("../kit/ui/photo-take")).default;
  const taken = await takePhoto(from, DOCUMENT_EDGE);
  if (typeof taken === "string") return taken;
  return { base64: taken.data.slice(taken.data.indexOf(",") + 1), type: "jpeg" };
}

async function pdfFile(): Promise<Chosen | "cancelled"> {
  const picked = await DocumentPicker.getDocumentAsync({ type: ["application/pdf"], copyToCacheDirectory: true });
  const asset = picked.canceled ? null : picked.assets[0];
  if (!asset) return "cancelled";
  const base64 = base64Of(await readPickedBytes(asset, DOCUMENT_BYTES, tr.documents.tooLarge));
  // What the picker calls a PDF is kept only when its bytes say so.
  if (fileTypeOf(base64) !== "pdf") throw new UserFacingError(tr.documents.unreadable);
  return { base64, type: "pdf", name: asset.name };
}

export default function AddDocumentScreen() {
  const router = useRouter();
  const { package: packageId, product: productId } = useLocalSearchParams<{ package?: string; product?: string }>();
  const { palette } = useTheme();
  const target = useCabinetChoice();
  const cabinetId = target.cabinetId;
  const settings = useSettings();
  const people = usePeople().data.filter((each) => each.cabinetId === cabinetId);
  const [file, setFile] = useState<Chosen | null>(null);
  const [kind, setKind] = useState<DocumentKind>("prescription");
  const [fields, setFields] = useState(EMPTY);
  const [issuedOn, setIssuedOn] = useState<string | null>(null);
  const [personChoice, setPersonId] = useState<string | null>();
  const personId = personChoice === undefined ? profileChoice(settings.data, "owner", cabinetId, people) : personChoice;
  const [failure, setFailure] = useState<string | null>(null);
  // Said where the file is chosen, at the top; a refused save is said by its button.
  const [unread, setUnread] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const { allowExit } = useDirtyExitGuard(file != null || issuedOn != null || Object.values(fields).some((value) => value.trim() !== ""));
  const refusal = unread ?? (attempted && !file ? tr.documents.fileMissing : null);

  const chooseOwn = (to: boolean) => {
    target.setOwn(to);
    setPersonId(undefined);
  };

  const take = async (pick: Take) => {
    setUnread(null);
    try {
      const picked = await pick();
      if (picked === "denied") return void appError(tr.photos.denied);
      if (picked !== "cancelled") setFile(picked);
    } catch (error) {
      setUnread(error instanceof UserFacingError ? error.message : tr.documents.unreadable);
    }
  };
  // A phone's browser offers its camera from the file picker itself, as a photo's field says.
  const sources: (readonly [LucideIcon, string, Take])[] = [
    ...(Platform.OS === "web"
      ? [[ImagePlus, tr.documents.image, () => photoFile("library")] as const]
      : [[Camera, tr.photos.camera, () => photoFile("camera")] as const, [ImagePlus, tr.photos.library, () => photoFile("library")] as const]),
    [FileText, tr.documents.pdf, pdfFile],
  ];

  /** Others may see it before any undo, so a household is asked about first. */
  const sharingAccepted = async () => target.own || !target.open || appConfirm(tr.documents.shareTitle, tr.documents.shareBody(target.open.name), tr.documents.shareConfirm);

  const save = async () => {
    setAttempted(true);
    setFailure(null);
    if (!cabinetId || !file) return;
    const document = { kind, title: fields.title.trim(), personId, issuedOn, note: orNull(fields.note), reference: orNull(fields.reference) };
    const link = packageId ? { packageId } : productId ? { productId } : undefined;
    // Before the consent is read: a second press while it is would write the document twice.
    setBusy(true);
    try {
      if (!(await askHealthConsent())) setFailure(tr.addBox.consentRequired);
      else if (await sharingAccepted()) {
        await addDocument(cabinetId, document, file, link);
        showNotice(tr.documents.saved);
        // Still busy as the page leaves: pressed again, it would write the document twice.
        return allowExit(() => navigateBack(router, "/documents"));
      }
    } catch {
      setFailure(tr.documents.failed);
    }
    setBusy(false);
  };

  const field = (key: keyof Fields, label: string, props: Partial<Parameters<typeof TextField>[0]> = {}) => (
    <TextField
      label={label}
      value={fields[key]}
      onChangeText={(text) => setFields((current) => ({ ...current, [key]: text }))}
      maxLength={MAX[key]}
      {...props}
    />
  );

  return (
    <Screen back="/documents" title={tr.documents.add} width="form">
      <SectionHeader flush>{tr.documents.fileSection}</SectionHeader>
      {file?.type === "pdf" ? (
        <Card rows>
          <ListRow icon={FileText} title={file.name ?? tr.documents.pdf} subtitle={tr.documents.pdfOf(tr.documents.size(byteSizeOf(file.base64)))} right={<IconButton icon={X} label={tr.documents.removeFile} onPress={() => setFile(null)} />} />
        </Card>
      ) : (
        <Card>
          {file ? (
            <View>
              <Image
                source={{ uri: `data:image/jpeg;base64,${file.base64}` }}
                accessibilityLabel={tr.documents.imageOf(tr.documents.size(byteSizeOf(file.base64)))}
                resizeMode="contain"
                style={{ width: "100%", height: photoPreview.height, borderRadius: radius.md, backgroundColor: palette.surfaceAlt }}
              />
              <View style={{ position: "absolute", top: spacing.xs, right: spacing.xs }}>
                <IconButton icon={X} label={tr.documents.removeFile} onPress={() => setFile(null)} />
              </View>
            </View>
          ) : (
            <TileGrid wanted={3}>
              {sources.map(([icon, label, pick]) => (
                <Source key={label} icon={icon} label={label} onPress={() => void take(pick)} />
              ))}
            </TileGrid>
          )}
        </Card>
      )}
      {refusal ? <Notice tone="error" text={refusal} /> : null}

      <CabinetChoice household={target.open} own={target.own} onChoose={chooseOwn} title={tr.documents.targetSection} />

      <SectionHeader>{tr.documents.kindSection}</SectionHeader>
      <Card style={{ paddingTop: spacing.sm, paddingBottom: 0 }}>
        <Chips label={tr.documents.kindSection} options={KINDS} chosen={kind} onChoose={setKind} />
      </Card>

      <FieldCard>
        {field("title", tr.documents.titleLabel, { examples: tr.documents.titleExamples })}
        <DateField label={tr.documents.issuedOn} value={issuedOn} onChange={setIssuedOn} onClear={() => setIssuedOn(null)} />
        <Body muted style={type.small}>{tr.documents.issuedHint}</Body>
        {field("reference", tr.documents.reference, { examples: tr.documents.referenceExamples, autoCapitalize: "characters" })}
        {field("note", tr.documents.note, { examples: tr.documents.noteExamples, multiline: true })}
      </FieldCard>

      <NamedChoices
        table="people"
        title={tr.documents.whoseSection}
        named={people}
        chosen={personId}
        onChoose={setPersonId}
        onAdd={async (name) => cabinetId && setPersonId(await addNamed("people", cabinetId, name))}
      />

      {failure ? <Notice tone="error" text={failure} /> : null}
      <QuietButton gap={spacing.sm} label={tr.legal.open} onPress={() => router.push("/privacy")} />
      <FormActions loading={busy} onSave={() => void save()} back="/documents" />
    </Screen>
  );
}
