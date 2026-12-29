/** What the family's shared screens draw that is this app's own: a value changes here, never in a kit file. */

import BellRing from "lucide-react-native/icons/bell-ring";
import BookOpen from "lucide-react-native/icons/book-open";
import BriefcaseMedical from "lucide-react-native/icons/briefcase-medical";
import CalendarClock from "lucide-react-native/icons/calendar-clock";
import House from "lucide-react-native/icons/house";
import PackagePlus from "lucide-react-native/icons/package-plus";
import type { LucideIcon } from "lucide-react-native";

import { tr } from "../i18n/tr";
import type { TabMotion } from "../kit/ui/tab-bar";

/** The tabs before Settings, which every app ends on. */
export const TABS: readonly { name: string; title: string; Icon: LucideIcon; moves: TabMotion; startsOver?: boolean }[] = [
  { name: "index", title: tr.tabs.status, Icon: House, moves: "drop" },
  { name: "cabinet", title: tr.tabs.cabinet, Icon: BriefcaseMedical, moves: "swing" },
  { name: "guide", title: tr.tabs.guide, Icon: BookOpen, moves: "open" },
];

/** The picture under the sign-in greeting: three steps of a household's medicines, the first one lit. */
export const JOURNEY: readonly { Icon: LucideIcon; label: string }[] = [
  { Icon: PackagePlus, label: tr.auth.journeyAdd },
  { Icon: CalendarClock, label: tr.auth.journeyWatch },
  { Icon: BellRing, label: tr.auth.journeyRemember },
];
