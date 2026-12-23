import { ScheduleDay } from './types';

type Segment = ScheduleDay['segments'][number];

/** The segments that touch each of the 24 hours. Times are "HH:mm", so they compare as text. */
export function hourly(segments: Segment[]): Segment[][] {
  const at = (h: number) => `${String(h).padStart(2, '0')}:00`;
  return Array.from({ length: 24 }, (_, h) => segments.filter((s) => s.from < at(h + 1) && s.to > at(h)));
}
