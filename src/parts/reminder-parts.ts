// Fiala's side of the kit's reminders (`docs/TASKS.md` F1.24).

import { readCabinet } from "../data/cabinet";
import { readDoseAnswers, readDosePlans } from "../data/doses";
import { localDay } from "../domain/boxes";
import { dosesToSay, shiftDay } from "../domain/doses";
import { planReminders, readTarget, routeOf, targetPayload } from "../domain/reminders";
import { tr } from "../i18n/tr";
import type { Notice } from "../kit/services/reminders";
import { readDoseRinging, readReminderPreferences, ringsHere } from "../services/reminder-preferences";

/**
 * A week of doses, renewed every time the app leaves the screen; past that,
 * `planReminders` keeps the boxes' warnings their half of `REMINDERS_MAX`.
 */
const DOSE_DAYS = 7;

async function plan(me: string | null): Promise<(Notice & { at: Date })[]> {
  const now = new Date();
  const today = localDay(now);
  const [{ names, hour, muted }, cabinet, plans, chosen, answers] = await Promise.all([
    readReminderPreferences(),
    readCabinet(),
    readDosePlans(),
    readDoseRinging(),
    readDoseAnswers(shiftDay(today, -1), shiftDay(today, DOSE_DAYS)),
  ]);
  const boxes = cabinet.flatMap((product) => product.boxes.map((box) => ({ ...box, name: tr.common.boxName(product, box) })));
  const ringing = plans.filter((plan) => ringsHere(plan, me, chosen));
  const doses = dosesToSay(ringing, answers, now, DOSE_DAYS).map(({ planId, at }) => ({ at, name: ringing.find((plan) => plan.id === planId)!.name }));
  const after = shiftDay(today, DOSE_DAYS);
  const dosesGoOn = ringing.some((plan) => !plan.paused && (plan.endsOn == null || plan.endsOn > after));
  return planReminders({ now, boxes, names, hour, muted, doses, dosesGoOn }).map((reminder) => ({
    at: reminder.at,
    title: tr.reminders.kinds[reminder.kind],
    body: tr.reminders.body(reminder.kind, reminder.name),
    data: targetPayload(reminder.target),
  }));
}

function route(data: unknown) {
  const target = readTarget(data);
  return target ? routeOf(target) : null;
}

export const REMINDER_PARTS = { channel: tr.reminders.title, plan, route };
