/**
 * A dose plan as every list draws it (`docs/TASKS.md` F3.7, F3.9): the
 * calendar's, and a product's own, which adds one for that medicine; the
 * seven days of a week; and answering a dose, from the calendar or from Durum.
 */

import { Text, View } from "react-native";
import { useRouter } from "expo-router";
import Pill from "lucide-react-native/icons/pill";
import Plus from "lucide-react-native/icons/plus";

import { answerDose, type CabinetDosePlan, type Writes } from "../data/doses";
import { useDosePlans, usePeople } from "../data/hooks";
import { formatAmount, formatDay, localDay } from "../domain/boxes";
import { EVERY_DAY, timesOf, type DoseStatus } from "../domain/doses";
import { tr } from "../i18n/tr";
import { undoRows } from "../kit/db/mutations";
import { AddPrompt, Button, Card, chipPill, ListRow, radioChoice, rowsOf, SectionHeader, useTileColumns } from "./components";
import { askHealthConsent } from "./named-choices";
import { appError } from "../kit/ui/dialog";
import { FOCUS_BOX } from "../kit/ui/focus-ring";
import { selectionTap } from "../kit/ui/haptics";
import { radioGroupKeys, webKeys } from "../kit/ui/keys";
import { Press } from "../kit/ui/press";
import { WEEKDAY_TILE_WIDTH } from "../kit/ui/responsive";
import { showUndo } from "../kit/ui/undo";
import { controlSize, offset, radius, spacing, type, useTheme } from "./theme";

interface WeekDay {
  /** What a screen reader hears, where the chip's name is short for the eye. */
  said: string;
  /** Under its name, the day of the month. */
  date?: string;
  on: boolean;
  onPress: () => void;
}

/**
 * The seven days, Monday first, in one row at 360 wide: the chips' boxes touch, so each is still a full target, and
 * the air between them is inside. For a `Card bleed`, whose padding would take that width. A larger text size splits
 * them four and three, never six and one. `one` is a day chosen of the week; without it each is on or off by itself.
 */
export function WeekChips({ label, days, one = false }: { label: string; days: readonly WeekDay[]; one?: boolean }) {
  // Its callers build `days` as they render, so the compiler's cache would never be hit.
  "use no memo";
  const { palette } = useTheme();
  const columns = useTileColumns(days.length, WEEKDAY_TILE_WIDTH) < days.length ? 4 : days.length;
  const control = ({ said, on, onPress }: WeekDay) => {
    if (one) return radioChoice({ label: said, selected: on, onPress });
    const flip = () => {
      selectionTap();
      onPress();
    };
    return { accessibilityRole: "checkbox", accessibilityLabel: said, "aria-checked": on, accessibilityState: { checked: on }, onPress: flip, ...webKeys({ " ": flip }, { repeats: false }) } as const;
  };
  return (
    <View role={one ? "radiogroup" : "group"} accessibilityLabel={label} {...(one ? radioGroupKeys() : null)} style={{ paddingHorizontal: spacing.xs }}>
      {rowsOf(days, columns).map((row, line) => (
        <View key={line} style={{ flexDirection: "row" }}>
          {row.map((day, at) => {
            const color = day.on ? palette.onPrimary : palette.textSecondary;
            return (
              <Press key={at} {...control(day)} style={{ flex: 1, minWidth: 0, minHeight: controlSize.minimumTarget, justifyContent: "center", padding: offset.tight }}>
                {(state) => (
                  <View {...FOCUS_BOX} style={{ ...chipPill(palette, state, day.on), paddingHorizontal: 0, paddingVertical: spacing.xs, flexDirection: "column", gap: 0, borderRadius: radius.lg }}>
                    <Text style={[day.date ? type.small : type.button, { color }]}>{tr.doses.weekdays[line * columns + at]}</Text>
                    {day.date ? <Text style={[type.button, { color }]}>{day.date}</Text> : null}
                  </View>
                )}
              </Press>
            );
          })}
          {/* An empty cell keeps the short row's days as wide as the long row's. */}
          {Array.from({ length: columns - row.length }, (_, cell) => (
            <View key={`empty${cell}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** A plan's days as a reader says them: every day, or the days by name. */
export const daysOf = (weekdays: number) => (weekdays === EVERY_DAY ? tr.doses.everyDay : tr.common.joined(...tr.doses.weekdays.filter((_, at) => (weekdays & (1 << at)) !== 0)));

/** How much a dose is, in its box's unit while it names a live one. */
export const doseAmount = (plan: Pick<CabinetDosePlan, "amountMilli" | "unit">) => tr.doses.amount(formatAmount(plan.amountMilli), plan.unit ? tr.units[plan.unit] : null);

/** A plan that asks for no dose any more, and why: run out, or stopped by hand, which is amber since it can go on. */
export const planPill = (plan: Pick<CabinetDosePlan, "endsOn" | "paused">): { tone: "muted" | "warning"; label: string } | null =>
  plan.endsOn && plan.endsOn < localDay() ? { tone: "muted", label: tr.doses.ended } : plan.paused ? { tone: "warning", label: tr.doses.paused } : null;

export function PlanRows({ plans, onAdd }: { plans: readonly CabinetDosePlan[]; /** Ends the card with a button for one more. */ onAdd?: () => void }) {
  const router = useRouter();
  const people = usePeople().data;
  return (
    <Card rows>
      {plans.map((plan) => (
        <ListRow
          key={plan.id}
          icon={Pill}
          title={tr.common.joined(plan.name, plan.strength ?? undefined)}
          subtitle={tr.common.joined(
            doseAmount(plan),
            tr.doses.times(timesOf(plan.times)),
            daysOf(plan.weekdays),
            people.find((person) => person.id === plan.personId)?.name,
            plan.endsOn ? formatDay(plan.endsOn) : undefined,
          )}
          pill={planPill(plan)}
          chevron
          onPress={() => router.push({ pathname: "/dose-plan", params: { id: plan.id } })}
        />
      ))}
      {onAdd ? (
        <View style={{ paddingTop: spacing.sm, paddingBottom: spacing.md }}>
          <Button label={tr.doses.add} icon={Plus} variant="secondary" onPress={onAdd} />
        </View>
      ) : null}
    </Card>
  );
}

/** A product's plans, and for whoever may change it one more for that medicine. */
export function ProductPlans({ productId, editable }: { productId: string; editable: boolean }) {
  const router = useRouter();
  const plans = useDosePlans().data.filter((plan) => plan.productId === productId);
  if (plans.length === 0 && !editable) return null;
  const add = () => router.push({ pathname: "/dose-plan", params: { product: productId } });
  return (
    <>
      <SectionHeader>{tr.doses.plansSection}</SectionHeader>
      {plans.length === 0 ? (
        <AddPrompt text={tr.doses.emptyTitle} label={tr.doses.add} onPress={add} />
      ) : (
        <PlanRows plans={plans} onAdd={editable ? add : undefined} />
      )}
    </>
  );
}

/** The press that answered last. A double tap's second half lands on what took the button's place: the next medicine, or the answer's removal. */
let answered = { place: "", at: 0 };
const DOUBLE_TAP = 500;

/** Answer a dose, or take its answer back, saying so with an undo. `place` is the button's where the next dose takes it over; elsewhere each dose has its own. */
export async function answerWithUndo(dose: { planId: string; dueOn: string; dueTime: string }, status: DoseStatus | null, writes: Writes, place = `${dose.planId} ${dose.dueOn} ${dose.dueTime}`): Promise<void> {
  if (answered.place === place && Date.now() - answered.at < DOUBLE_TAP) return;
  answered = { place, at: Date.now() };
  try {
    if (status && !(await askHealthConsent())) return;
    const written = await answerDose(dose.planId, dose, status, { writes });
    if (written.writes.length > 0) showUndo(status ? tr.doses.answered(tr.doses.states[status]) : tr.doses.cleared, () => undoRows(written));
  } catch {
    await appError(tr.errors.saveFailed);
  }
}
