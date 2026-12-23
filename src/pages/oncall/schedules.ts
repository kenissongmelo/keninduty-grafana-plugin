import { useCallback } from 'react';
import { api } from '../../api';
import { ScheduleDay } from '../../types';
import { useLoad } from '../shared';

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const pad = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** The schedule of several teams over the same period. */
export function useSchedules(teams: string[], first: Date, days: number) {
  // teams and first are rebuilt on every render; only their values matter
  const names = teams.join('\n');
  const from = isoDay(first);
  const load = useCallback(
    () =>
      Promise.all(
        names
          .split('\n')
          .filter(Boolean)
          .map(async (team) => ({
            team,
            days: await api.get<ScheduleDay[]>(
              `/schedule?${new URLSearchParams({ team, tz: TZ, from, days: String(days) })}`
            ),
          }))
      ),
    [names, from, days]
  );
  return useLoad(load, 60000);
}
