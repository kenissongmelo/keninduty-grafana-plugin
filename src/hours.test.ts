import { block, hourly, hourSlot } from './hours';
import { ScheduleDay } from './types';

const segment = (from: string, to: string, name: string) => ({ from, to, chain: [name], source: 'rotation' as const });
const who = (day: ScheduleDay['segments'], h: number) => hourly(day)[h].map((s) => `${s.from} ${s.chain[0]}`);

describe('hourly', () => {
  const day = [segment('00:00', '08:00', 'Ana'), segment('08:00', '18:30', 'Bia'), segment('18:30', '24:00', 'Caio')];

  it('has one slot per hour, each with who is on call in it', () => {
    expect(hourly(day)).toHaveLength(24);
    expect(who(day, 7)).toEqual(['00:00 Ana']);
    expect(who(day, 8)).toEqual(['08:00 Bia']);
    expect(who(day, 23)).toEqual(['18:30 Caio']);
  });

  it('shows both when the hand over is in the middle of an hour', () => {
    expect(who(day, 18)).toEqual(['08:00 Bia', '18:30 Caio']);
  });
});

describe('block', () => {
  it('places a segment in the day column', () => {
    expect(block({ from: '00:00', to: '24:00' }, 30)).toEqual({ top: 0, height: 720 });
    expect(block({ from: '18:30', to: '24:00' }, 30)).toEqual({ top: 555, height: 165 });
  });
});

describe('the slot of one hour', () => {
  it('is only the hour that was clicked, not the whole segment', () => {
    expect(hourSlot({ from: '00:00', to: '24:00' }, 15)).toEqual({ from: '15:00', to: '16:00' });
    expect(hourSlot({ from: '00:00', to: '24:00' }, 23)).toEqual({ from: '23:00', to: '24:00' });
  });

  it('stays inside a segment that starts or ends within the hour', () => {
    expect(hourSlot({ from: '15:30', to: '18:00' }, 15)).toEqual({ from: '15:30', to: '16:00' });
    expect(hourSlot({ from: '08:00', to: '15:30' }, 15)).toEqual({ from: '15:00', to: '15:30' });
  });
});
