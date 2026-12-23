import { ScheduleDay } from './types';

type Segment = ScheduleDay['segments'][number];

/** The segments that touch each of the 24 hours. Times are "HH:mm", so they compare as text. */
export function hourly(segments: Segment[]): Segment[][] {
  const at = (h: number) => `${String(h).padStart(2, '0')}:00`;
  return Array.from({ length: 24 }, (_, h) => segments.filter((s) => s.from < at(h + 1) && s.to > at(h)));
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/** Where a segment goes in a day column whose hours are hourHeight tall. */
export function block({ from, to }: { from: string; to: string }, hourHeight: number) {
  const top = (minutes(from) / 60) * hourHeight;
  return { top, height: (minutes(to) / 60) * hourHeight - top };
}

/** The part of a segment inside hour h: what a click on that hour means. */
export function hourSlot({ from, to }: { from: string; to: string }, h: number) {
  const at = (n: number) => `${String(n).padStart(2, '0')}:00`;
  return { from: from > at(h) ? from : at(h), to: to < at(h + 1) ? to : at(h + 1) };
}
