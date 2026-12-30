/**
 * Doz Takvimi (`docs/TASKS.md` F3.8, F3.9): a week at a time, the chosen
 * day's doses of the person's own cabinet and the household open, each by
 * time with what became of it, answered here; one person's alone where the
 * plans name several. A carer who only reads the household sees whether a
 * dose was taken, and by whom, without answering it. The plans follow.
 */

import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import Ellipsis from "lucide-react-native/icons/ellipsis";
import Plus from "lucide-react-native/icons/plus";

import type { CabinetDosePlan, ReadDoseAnswer } from "../data/doses";
import { useDoseAnswers, useDosePlans, useHouseholds, usePeople } from "../data/hooks";
import { formatDay, localDay } from "../domain/boxes";
import { dosesOfDay, shiftDay, weekdayOf, type DayDose, type DoseStatus } from "../domain/doses";
import { tr } from "../i18n/tr";
import { Body, Button, Card, EmptyState, IconButton, ReadFailed, Screen, SectionHeader, StatusPill } from "../ui/components";
import { answerWithUndo, doseAmount, PlanRows, WeekChips } from "../ui/doses";
import { FOCUS_BOX } from "../kit/ui/focus-ring";
import { Menu } from "../kit/ui/menu";
import { Chips } from "../kit/ui/tiles";
import { useWriter } from "../ui/named-choices";
import { controlSize, iconSize, iconStroke, offset, radius, spacing, type, useTheme, weight } from "../ui/theme";

/** The two a dose is mostly given; putting it off and saying it was missed wait behind "…" (F7.14). */
const ANSWERS: readonly DoseStatus[] = ["taken", "skipped"];
const MORE_ANSWERS: readonly DoseStatus[] = ["snoozed", "missed"];

/** Red is a dose gone by untaken, amber waits for an answer now, and the rest ask for nothing. */
const TONE: Record<DayDose["state"], "error" | "warning" | "ok"> = { due: "warning", snoozed: "warning", missed: "error", unanswered: "error", taken: "ok", skipped: "ok", upcoming: "ok" };

/** The Monday of a day's week. */
const mondayOf = (day: string) => shiftDay(day, -Math.log2(weekdayOf(day)));

export default function Doses() {
  const router = useRouter();
  const { palette } = useTheme();
  const today = localDay();
  const [day, setDay] = useState(today);
  const [whose, setWhose] = useState<string | null>(null);
  const monday = mondayOf(day);
  const plans = useDosePlans();
  const answers = useDoseAnswers(monday, shiftDay(monday, 6));
  const { shows, writes } = useHouseholds();
  const people = usePeople().data;
  const shown = plans.data.filter((plan) => shows(plan.cabinetId));
  const answered = answers.data.filter((answer) => shows(answer.cabinetId));
  // Only the people a plan or an answer names: a filter that finds nothing is not offered.
  const named = people.filter((person) => shown.some((plan) => plan.personId === person.id) || answered.some((answer) => answer.personId === person.id));
  const person = named.some((each) => each.id === whose) ? whose : null;
  const add = () => router.push("/dose-plan");

  if (plans.status === "error" || answers.status === "error") {
    return (
      <Screen back="/" title={tr.doses.title}>
        <ReadFailed queries={[plans, answers]} />
      </Screen>
    );
  }
  if (plans.status === "loading") return <Screen back="/" title={tr.doses.title} />;
  if (shown.length === 0 && answered.length === 0) {
    return (
      <Screen back="/" title={tr.doses.title}>
        <EmptyState icon={CalendarClock} title={tr.doses.emptyTitle} hint={tr.doses.emptyHint} action={<Button label={tr.doses.add} icon={Plus} onPress={add} />} />
      </Screen>
    );
  }

  const theirs = <T extends { personId: string | null }>(rows: readonly T[]) => rows.filter((row) => person == null || row.personId === person);
  const doses = dosesOfDay(theirs(shown), theirs(answered), day, new Date());
  return (
    <Screen back="/" title={tr.doses.title} actions={<IconButton icon={Plus} label={tr.doses.add} onPress={add} />}>
      <Card bleed>
        <View style={{ paddingTop: spacing.sm, paddingBottom: named.length > 0 ? 0 : spacing.sm }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.sm }}>
            <IconButton icon={ChevronLeft} label={tr.doses.previousWeek} onPress={() => setDay(shiftDay(day, -7))} />
            <Text style={[type.button, { flex: 1, textAlign: "center", color: palette.text }]}>{tr.common.joined(formatDay(monday), formatDay(shiftDay(monday, 6)))}</Text>
            <IconButton icon={ChevronRight} label={tr.doses.nextWeek} onPress={() => setDay(shiftDay(day, 7))} />
          </View>
          <WeekChips
            one
            label={tr.doses.title}
            days={tr.doses.weekdayNames.map((name, at) => {
              const each = shiftDay(monday, at);
              return { said: tr.common.joined(name, formatDay(each), each === today ? tr.doses.today : undefined), date: String(Number(each.slice(8))), on: each === day, onPress: () => setDay(each) };
            })}
          />
          {day !== today ? (
            <View style={{ alignItems: "flex-start" }}>
              <Button label={tr.doses.today} variant="ghost" size="sm" onPress={() => setDay(today)} />
            </View>
          ) : null}
          {named.length > 0 ? (
            <View style={{ marginTop: spacing.sm, paddingHorizontal: spacing.md }}>
              <Chips label={tr.doses.whoseSection} options={[{ id: null, name: tr.cabinet.everyone.people }, ...named.map(({ id, name }) => ({ id, name }))]} chosen={person} onChoose={setWhose} />
            </View>
          ) : null}
        </View>
      </Card>

      <SectionHeader>{day === today ? tr.doses.today : formatDay(day)}</SectionHeader>
      {doses.length === 0 ? <Body muted>{tr.doses.noDoses}</Body> : null}
      {doses.map((dose) => (
        <DoseCard
          key={`${dose.planId} ${dose.dueTime}`}
          dose={dose}
          plan={shown.find((each) => each.id === dose.planId)}
          said={dose.answer ? answered.find((each) => each.planId === dose.planId && each.dueOn === dose.dueOn && each.dueTime === dose.dueTime) : undefined}
          answerable={(cabinetId) => writes(cabinetId) && dose.dueOn <= today}
          onAnswer={(status) => void answerWithUndo(dose, status, writes)}
        />
      ))}

      {shown.length > 0 ? (
        <>
          <SectionHeader>{tr.doses.plansSection}</SectionHeader>
          <PlanRows plans={theirs(shown)} />
        </>
      ) : null}
    </Screen>
  );
}

/** What a dose's card says under its name: how much, for whom, until when it is put off, by whom it was answered. */
function doseSubtitle(dose: DayDose, plan: CabinetDosePlan | undefined, person: string | undefined, by: string | undefined) {
  const until = dose.answer?.snoozedUntil;
  return tr.common.joined(
    plan ? doseAmount(plan) : undefined,
    person,
    until ? tr.doses.until(new Date(until).toTimeString().slice(0, 5)) : undefined,
    by ? tr.doses.by(by) : undefined,
  );
}

/**
 * One dose of the day, answered here by whoever may write its plan's cabinet
 * once it has come; a deleted plan's answer stays as it was.
 */
function DoseCard({ dose, plan, said, answerable, onAnswer }: { dose: DayDose; plan: CabinetDosePlan | undefined; said: ReadDoseAnswer | undefined; answerable: (cabinetId: string) => boolean; onAnswer: (status: DoseStatus | null) => void }) {
  const { palette } = useTheme();
  const { open } = useHouseholds();
  const writer = useWriter(open?.id);
  const people = usePeople().data;
  const person = people.find((each) => each.id === (plan?.personId ?? said?.personId))?.name;
  const by = said?.answeredBy ? writer(said.answeredBy) : undefined;
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm }}>
        <Text style={[type.button, { color: palette.textSecondary }]}>{tr.doses.times([dose.dueTime])}</Text>
        <StatusPill tone={TONE[dose.state]} label={tr.doses.states[dose.state]} />
      </View>
      <Text style={[type.body, { color: palette.textStrong, fontWeight: weight.semibold }]}>{plan?.name ?? said?.name ?? ""}</Text>
      <Text style={[type.small, { color: palette.textSecondary, marginTop: offset.tight }]}>{doseSubtitle(dose, plan, person, by)}</Text>
      {plan && answerable(plan.cabinetId) ? <AnswerButtons state={dose.state} onAnswer={onAnswer} /> : null}
    </Card>
  );
}

function AnswerButtons({ state, onAnswer }: { state: DayDose["state"]; onAnswer: (status: DoseStatus | null) => void }) {
  // Put off, a dose is still to be answered.
  const final = state === "taken" || state === "skipped" || state === "missed";
  const { palette } = useTheme();
  const answer = (status: DoseStatus) => (
    <View key={status} style={{ flexGrow: 1 }}>
      <Button label={tr.doses.answers[status]} variant={status === "taken" ? "primary" : "secondary"} size="sm" onPress={() => onAnswer(status)} />
    </View>
  );
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm, marginTop: spacing.md }}>
      {final ? (
        <View style={{ flexGrow: 1 }}>
          <Button label={tr.doses.clear} variant="secondary" size="sm" onPress={() => onAnswer(null)} />
        </View>
      ) : (
        <>
          {ANSWERS.map(answer)}
          <View style={{ marginRight: -spacing.xs }}>
            <Menu label={tr.doses.moreAnswers} items={MORE_ANSWERS.filter((status) => status !== state).map((status) => ({ label: tr.doses.answers[status], onPress: () => onAnswer(status) }))}>
              {/* An `IconButton`'s chip: the menu is the button here, and draws no face of its own. */}
              <View
                {...FOCUS_BOX}
                style={{
                  width: controlSize.compact,
                  height: controlSize.compact,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: radius.full,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: palette.controlBorder,
                  backgroundColor: palette.surfaceAlt,
                }}
              >
                <Ellipsis accessible={false} size={iconSize.control} color={palette.textSecondary} strokeWidth={iconStroke.regular} />
              </View>
            </Menu>
          </View>
        </>
      )}
    </View>
  );
}
