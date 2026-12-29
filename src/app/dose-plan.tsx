/**
 * A dose plan (`docs/TASKS.md` F3.7, F3.10): a medicine, the box its doses
 * come out of, how much, at what times on which days, from when to when, for
 * whom and how it is taken. With `id` the plan's own page: changed, paused or
 * deleted by whoever may change its cabinet, and for everyone the switch that
 * says whether this phone rings for it. From a product's page or a box's the
 * medicine is chosen already.
 */

import { useEffect, useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import Pause from "lucide-react-native/icons/pause";
import Pill from "lucide-react-native/icons/pill";
import Play from "lucide-react-native/icons/play";
import Plus from "lucide-react-native/icons/plus";
import Save from "lucide-react-native/icons/save";
import Trash from "lucide-react-native/icons/trash";
import X from "lucide-react-native/icons/x";

import { addNamed, type CabinetBox, type CabinetProduct } from "../data/cabinet";
import { addDosePlan, deleteDosePlans, editDosePlan, type CabinetDosePlan } from "../data/doses";
import { useCabinet, useDosePlans, useHouseholds, usePeople } from "../data/hooks";
import { undoRows } from "../kit/db/mutations";
import { DateField } from "../kit/ui/date-field";
import { formatAmount, formatDay, localDay, parseAmount } from "../domain/boxes";
import { EVERY_DAY, isTime, TIMES_MAX, timesOf } from "../domain/doses";
import { tr } from "../i18n/tr";
import { readDoseRinging, ringsHere, saveDoseRinging } from "../services/reminder-preferences";
import { AddPrompt, Button, Card, FieldCard, IconButton, ListRow, Missing, Notice, QuietButton, Screen, SectionHeader, TextField, ToggleRow } from "../ui/components";
import { appError } from "../kit/ui/dialog";
import { confirmDiscard, useDirtyExitGuard } from "../kit/ui/dirty-exit";
import { daysOf, doseAmount, WeekChips } from "../ui/doses";
import { askHealthConsent, NamedChoices, ViewOnly } from "../ui/named-choices";
import { navigateBack } from "../kit/ui/navigation";
import { field, spacing } from "../ui/theme";
import { showNotice, showUndo } from "../kit/ui/undo";

/** `8:30` and `08.30` are 08:30: a phone's keypad offers the one or the other. */
function typedTime(text: string): string | null {
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(text.trim());
  const time = match ? `${match[1]!.padStart(2, "0")}:${match[2]}` : "";
  return isTime(time) ? time : null;
}

export default function DosePlanScreen() {
  const { id, product: productParam, package: packageParam } = useLocalSearchParams<{ id?: string; product?: string; package?: string }>();
  const plans = useDosePlans();
  const cabinet = useCabinet();
  const plan = id ? plans.data.find((each) => each.id === id) : undefined;
  if (id && !plan) {
    return (
      <Screen back="/doses" title={tr.doses.plan}>
        <Missing query={plans} text={tr.doses.notFound} />
      </Screen>
    );
  }
  if (cabinet.status === "loading") return <Screen back="/doses" title={plan ? tr.doses.plan : tr.doses.add} />;
  if (plan) return <PlanPage key={plan.id} plan={plan} products={cabinet.data} />;
  const fromBox = cabinet.data.find((each) => each.boxes.some((box) => box.id === packageParam));
  return <PlanForm key="new" title={tr.doses.add} products={cabinet.data} productId={fromBox?.id ?? productParam ?? null} packageId={packageParam ?? null} />;
}

/** The form's fields as a plan has them, or as a new plan starts. */
function fieldsOf(plan: CabinetDosePlan | undefined) {
  if (!plan) return { amount: "1", times: ["09:00"], weekdays: EVERY_DAY, starts: localDay(), ends: null as string | null, instructions: "", personId: null as string | null };
  return {
    amount: formatAmount(plan.amountMilli),
    times: timesOf(plan.times),
    weekdays: plan.weekdays,
    starts: plan.startsOn,
    ends: plan.endsOn,
    instructions: plan.instructions ?? "",
    personId: plan.personId,
  };
}

type PlanFields = ReturnType<typeof fieldsOf>;

const changed = (now: unknown, was: unknown) => JSON.stringify(now) !== JSON.stringify(was);

/** What the fields say, read, and what is wrong with each. */
function readFields(fields: PlanFields) {
  const amountMilli = parseAmount(fields.amount);
  const errors = {
    amount: amountMilli && amountMilli > 0 ? null : tr.doses.amountInvalid,
    days: fields.weekdays === 0 ? tr.doses.daysMissing : null,
    ends: fields.ends && fields.ends < fields.starts ? tr.doses.endsBeforeStart : null,
  };
  return { amountMilli, times: fields.times.map(typedTime), errors };
}

const NO_ERRORS: ReturnType<typeof readFields>["errors"] = { amount: null, days: null, ends: null };

/** A plan as one who only reads its cabinet sees it. */
function PlanFacts({ plan }: { plan: CabinetDosePlan }) {
  return (
    <Card rows>
      <ListRow title={tr.doses.amountLabel(null)} subtitle={doseAmount(plan)} />
      <ListRow title={tr.doses.timesSection} subtitle={timesOf(plan.times).join(", ")} />
      <ListRow title={tr.doses.daysSection} subtitle={daysOf(plan.weekdays)} />
      <ListRow title={tr.doses.startsOn} subtitle={tr.common.joined(formatDay(plan.startsOn), plan.endsOn ? formatDay(plan.endsOn) : undefined)} />
      {plan.instructions ? <ListRow title={tr.doses.instructions} subtitle={plan.instructions} /> : null}
      {plan.paused ? <ListRow title={tr.doses.paused} /> : null}
    </Card>
  );
}

/** The medicine: named when it was given, else chosen among those the person may plan. */
function MedicinePick(props: { fixed: boolean; fallback?: string; product: CabinetProduct | undefined; offered: readonly CabinetProduct[]; missing: boolean; onPick: (id: string) => void }) {
  return (
    <>
      <SectionHeader flush>{tr.doses.medicineSection}</SectionHeader>
      <MedicineRows {...props} />
      {props.missing ? <Notice tone="error" text={props.offered.length > 0 ? tr.doses.chooseMedicine : tr.doses.noMedicine} /> : null}
    </>
  );
}

function MedicineRows({ fixed, fallback, product, offered, onPick }: { fixed: boolean; fallback?: string; product: CabinetProduct | undefined; offered: readonly CabinetProduct[]; onPick: (id: string) => void }) {
  const router = useRouter();
  if (fixed) {
    return (
      <Card rows>
        <ListRow icon={Pill} title={product ? tr.common.joined(product.name, product.strength ?? undefined) : (fallback ?? "")} />
      </Card>
    );
  }
  if (offered.length === 0) return <AddPrompt text={tr.doses.noMedicine} label={tr.cabinet.add} onPress={() => router.push("/add-box")} />;
  return (
    <Card rows>
      {offered.map((each) => (
        <ListRow key={each.id} icon={Pill} title={tr.common.joined(each.name, each.strength ?? undefined)} selected={each.id === product?.id} onPress={() => onPick(each.id)} />
      ))}
    </Card>
  );
}

/** The box at home the doses come out of, or none. */
function BoxPick({ home, packageId, onPick }: { home: readonly CabinetBox[]; packageId: string | null; onPick: (id: string | null) => void }) {
  return (
    <>
      <SectionHeader description={tr.doses.boxHint}>{tr.doses.boxSection}</SectionHeader>
      <Card rows>
        <ListRow title={tr.doses.noBox} selected={packageId == null} onPress={() => onPick(null)} />
        {home.map((each) => (
          <ListRow
            key={each.id}
            title={each.nickname ?? (each.expiresOn ? tr.cabinet.expires(formatDay(each.expiresOn)) : tr.cabinet.noExpiry)}
            subtitle={each.counted ? tr.cabinet.remaining(formatAmount(each.remainingMilli), tr.units[each.unit]) : tr.cabinet.uncounted}
            selected={each.id === packageId}
            onPress={() => onPick(each.id)}
          />
        ))}
      </Card>
    </>
  );
}

/** The times of day, one field each, up to `TIMES_MAX`. */
function TimesField({ times, read, attempted, onChange }: { times: readonly string[]; read: readonly (string | null)[]; attempted: boolean; onChange: (times: string[]) => void }) {
  return (
    <>
      <SectionHeader>{tr.doses.timesSection}</SectionHeader>
      <FieldCard>
        {times.map((time, at) => (
          <View key={at} style={{ flexDirection: "row", alignItems: "flex-start", gap: spacing.sm }}>
            <View style={{ flex: 1 }}>
              <TextField
                label={tr.doses.timeLabel(at + 1)}
                value={time}
                onChangeText={(text) => onChange(times.map((each, which) => (which === at ? text : each)))}
                keyboardType="numbers-and-punctuation"
                maxLength={5}
                error={attempted && read[at] == null ? tr.doses.timeInvalid : null}
              />
            </View>
            {times.length > 1 ? (
              // As tall as the field, whose name stands inside it: the button is centred on the box, not on an error under it.
              <View style={{ height: field.float.height, justifyContent: "center" }}>
                <IconButton icon={X} field="float" label={tr.doses.removeTime(time)} onPress={() => onChange(times.filter((_, which) => which !== at))} />
              </View>
            ) : null}
          </View>
        ))}
        {times.length < TIMES_MAX ? (
          <Button label={tr.doses.addTime} icon={Plus} variant="secondary" onPress={() => onChange([...times, ""])} />
        ) : null}
      </FieldCard>
    </>
  );
}

/** The weekdays the plan asks on. */
function DaysField({ weekdays, error, onChange }: { weekdays: number; error: string | null; onChange: (weekdays: number) => void }) {
  return (
    <>
      <SectionHeader>{tr.doses.daysSection}</SectionHeader>
      <Card bleed>
        <View style={{ paddingVertical: spacing.sm }}>
          <WeekChips
            label={tr.doses.daysSection}
            days={tr.doses.weekdayNames.map((said, at) => ({ said, on: (weekdays & (1 << at)) !== 0, onPress: () => onChange(weekdays ^ (1 << at)) }))}
          />
        </View>
      </Card>
      {error ? <Notice tone="error" text={error} /> : null}
    </>
  );
}

/** From when to when; with no end the plan goes on. */
function Period({ starts, ends, error, onStarts, onEnds }: { starts: string; ends: string | null; error: string | null; onStarts: (day: string) => void; onEnds: (day: string | null) => void }) {
  return (
    <>
      <DateField label={tr.doses.startsOn} value={starts} onChange={onStarts} />
      <DateField label={tr.doses.endsOn} value={ends} min={starts} onChange={onEnds} onClear={() => onEnds(null)} error={error} />
    </>
  );
}

/** Whether this phone rings for the plan: the person's choice here, kept on the device. */
function RingsHere({ plan }: { plan: CabinetDosePlan }) {
  const { me } = useHouseholds();
  const [ringing, setRinging] = useState<Record<string, boolean> | null>(null);
  useEffect(() => void readDoseRinging().then(setRinging, () => setRinging({})), []);
  if (!ringing) return null;
  const ring = (on: boolean) => {
    setRinging({ ...ringing, [plan.id]: on });
    void saveDoseRinging(plan.id, on).catch(() => appError(tr.errors.saveFailed));
  };
  return (
    <Card rows>
      <ToggleRow title={tr.doses.ringsHere} subtitle={tr.doses.ringsHereHint} value={ringsHere(plan, me, ringing)} onValueChange={ring} />
    </Card>
  );
}

/** A plan's page for one who only reads its cabinet; whoever may change it gets the form. */
function PlanPage({ plan, products }: { plan: CabinetDosePlan; products: readonly CabinetProduct[] }) {
  const { writes } = useHouseholds();
  const title = products.find((each) => each.id === plan.productId)?.name ?? plan.name;
  if (writes(plan.cabinetId)) return <PlanForm title={title} plan={plan} products={products} productId={plan.productId} packageId={plan.packageId} />;
  return (
    <Screen back="/doses" title={title} width="form">
      <ViewOnly cabinetId={plan.cabinetId} />
      <RingsHere plan={plan} />
      <PlanFacts plan={plan} />
    </Screen>
  );
}

/** Pause a plan or take it up again, undone. */
function PausePlan({ plan }: { plan: CabinetDosePlan }) {
  const pause = async () => {
    try {
      const written = await editDosePlan(plan.id, { paused: !plan.paused });
      showUndo(plan.paused ? tr.doses.resumedNotice : tr.doses.pausedNotice, () => undoRows(written));
    } catch {
      await appError(tr.errors.saveFailed);
    }
  };
  return <Button label={plan.paused ? tr.doses.resume : tr.doses.pause} icon={plan.paused ? Play : Pause} variant="secondary" onPress={() => void pause()} />;
}

/** Deletes at once: the undo brings the plan back whole, but not what was typed and never saved, so that is asked about. */
function DeletePlan({ plan, dirty, onDeleted }: { plan: CabinetDosePlan; dirty: boolean; onDeleted: () => void }) {
  const remove = async () => {
    try {
      const written = await deleteDosePlans([plan.id]);
      onDeleted();
      if (written) showUndo(tr.doses.deleted, () => undoRows(written), "success", { text: tr.doses.deletedDetail });
    } catch {
      await appError(tr.errors.deleteFailed);
    }
  };
  return <IconButton icon={Trash} tone="danger" label={tr.doses.delete} onPress={() => confirmDiscard(dirty, () => void remove())} />;
}

/**
 * The box chosen: the one asked for, else the only one at home, since a plan
 * with one box to take from takes from it. `undefined` until one is chosen.
 */
function useBoxChoice(product: CabinetProduct | undefined, asked: string | null, fixed: boolean) {
  const home = product?.boxes.filter((box) => box.disposition == null) ?? [];
  const [choice, setChoice] = useState<string | null | undefined>(fixed || asked ? asked : undefined);
  const only = home.length === 1 ? home[0]!.id : null;
  const packageId = choice === undefined ? only : choice;
  const box = product?.boxes.find((each) => each.id === packageId);
  return { home, choice, setChoice, packageId, box };
}

function PlanForm({ title, plan, products, productId: given, packageId: givenBox }: { title: string; plan?: CabinetDosePlan; products: readonly CabinetProduct[]; productId: string | null; packageId: string | null }) {
  const router = useRouter();
  const { writes, shows } = useHouseholds();
  const offered = products.filter((each) => shows(each.cabinetId) && writes(each.cabinetId));
  const [productId, setProductId] = useState(given);
  const product = products.find((each) => each.id === productId);
  const { home, choice, setChoice, packageId, box } = useBoxChoice(product, givenBox, plan != null);
  const people = usePeople().data.filter((each) => each.cabinetId === product?.cabinetId);
  const [initial] = useState(() => fieldsOf(plan));
  const [fields, setFields] = useState(initial);
  const set = <K extends keyof PlanFields>(key: K, value: PlanFields[K]) => setFields((current) => ({ ...current, [key]: value }));
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const dirty = changed(fields, initial) || productId !== given || changed(choice ?? givenBox, givenBox);
  const { allowExit } = useDirtyExitGuard(dirty);
  const leave = () => allowExit(() => navigateBack(router, "/doses"));
  const { amountMilli, times, errors } = readFields(fields);
  // Said only once a save is tried.
  const shown = attempted ? errors : NO_ERRORS;

  const save = async () => {
    setAttempted(true);
    setFailure(null);
    if (!product || times.some((time) => time == null) || Object.values(errors).some((error) => error != null)) return;
    const written = { packageId, personId: fields.personId, amountMilli: amountMilli!, times: times as string[], weekdays: fields.weekdays, startsOn: fields.starts, endsOn: fields.ends, instructions: fields.instructions.trim() || null };
    // Before the consent is read: a second press while it is would write the plan twice.
    setBusy(true);
    try {
      if (await askHealthConsent()) {
        if (plan) await editDosePlan(plan.id, written);
        else await addDosePlan({ productId: product.id, ...written });
        showNotice(tr.doses.saved);
        // Still busy as the page leaves: pressed again, it would write the plan twice.
        return leave();
      } else setFailure(tr.addBox.consentRequired);
    } catch {
      setFailure(tr.doses.failed);
    }
    setBusy(false);
  };

  const field = (key: "amount" | "instructions", label: string, error: string | null, props: Partial<Parameters<typeof TextField>[0]> = {}) => (
    <TextField label={label} value={fields[key]} onChangeText={(text) => set(key, text)} error={error} {...props} />
  );

  return (
    <Screen back="/doses" title={title} width="form" actions={plan ? <DeletePlan plan={plan} dirty={dirty} onDeleted={leave} /> : null}>
      {plan ? <RingsHere plan={plan} /> : null}
      <MedicinePick
        fixed={given != null}
        fallback={plan?.name}
        product={product}
        offered={offered}
        missing={attempted && !product}
        onPick={(id) => {
          setProductId(id);
          setChoice(undefined);
          set("personId", null);
        }}
      />

      {product && home.length > 0 ? <BoxPick home={home} packageId={packageId} onPick={setChoice} /> : null}

      <FieldCard>{field("amount", tr.doses.amountLabel(box ? tr.units[box.unit] : null), shown.amount, { keyboardType: "decimal-pad", maxLength: 11 })}</FieldCard>

      <TimesField times={fields.times} read={times} attempted={attempted} onChange={(each) => set("times", each)} />
      <DaysField weekdays={fields.weekdays} error={shown.days} onChange={(each) => set("weekdays", each)} />

      <FieldCard>
        <Period starts={fields.starts} ends={fields.ends} error={shown.ends} onStarts={(day) => set("starts", day)} onEnds={(day) => set("ends", day)} />
        {field("instructions", tr.doses.instructions, null, { examples: tr.doses.instructionsExamples, multiline: true, maxLength: 500 })}
      </FieldCard>

      {product ? (
        <NamedChoices
          table="people"
          title={tr.doses.whoseSection}
          named={people}
          chosen={fields.personId}
          onChoose={(personId) => set("personId", personId)}
          onAdd={async (name) => set("personId", await addNamed("people", product.cabinetId, name))}
        />
      ) : null}

      {failure ? <Notice tone="error" text={failure} /> : null}
      <View style={{ gap: spacing.sm }}>
        <QuietButton label={tr.legal.open} onPress={() => router.push("/privacy")} />
        <Button label={tr.doses.save} icon={Save} loading={busy} disabled={busy} onPress={() => void save()} />
        {plan ? <PausePlan plan={plan} /> : null}
      </View>
    </Screen>
  );
}
