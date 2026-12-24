import {
  ArrowsClockwiseIcon, BoatIcon, BugBeetleIcon, CalendarDotsIcon, CheckFatIcon, ClockCounterClockwiseIcon, CodeIcon, CoffeeIcon,
  ConfettiIcon, DiceFiveIcon, FlameIcon, GraduationCapIcon, ForkKnifeIcon, GameControllerIcon, GuitarIcon, HandWavingIcon, HandshakeIcon,
  KanbanIcon, WaveformIcon, type Icon as PhosphorIcon,
} from "@phosphor-icons/react";
import type { Lesson, Topic } from "@/lib/tutor";

type Name = Topic | Lesson | "review" | "done" | "streak" | "party" | "exam";

const ICONS: Record<Name, PhosphorIcon> = {
  casual: CoffeeIcon,
  hobbies: GuitarIcon,
  code: CodeIcon,
  standup: KanbanIcon,
  games: GameControllerIcon,
  free: DiceFiveIcon,
  intro: HandWavingIcon,
  past: ClockCounterClockwiseIcon,
  future: CalendarDotsIcon,
  th: WaveformIcon,
  vowels: BoatIcon,
  bug: BugBeetleIcon,
  food: ForkKnifeIcon,
  interview: HandshakeIcon,
  review: ArrowsClockwiseIcon,
  done: CheckFatIcon,
  streak: FlameIcon,
  party: ConfettiIcon,
  exam: GraduationCapIcon,
};

/** Decorativo: el texto de al lado ya dice qué es. */
export default function Icon({ name, size = 24, fill }: { name: Name; size?: number; fill?: boolean }) {
  const Shape = ICONS[name];
  return <Shape size={size} weight={fill ? "fill" : "duotone"} aria-hidden className="shrink-0" />;
}
