import { BadgeColor } from '@grafana/ui';

type Look = { text: string; color: BadgeColor; icon: 'bell' | 'check' | 'times' | 'clock-nine' };

const RESULTS: Record<string, Look> = {
  acknowledged: { text: 'Confirmed', color: 'green', icon: 'check' },
  // Voicemail can pick up without being recognised as one.
  answered: { text: 'Picked up, not confirmed', color: 'orange', icon: 'check' },
  ringing: { text: 'Ringing', color: 'blue', icon: 'bell' },
  'call no-answer': { text: 'No answer', color: 'red', icon: 'times' },
  'call busy': { text: 'Busy', color: 'red', icon: 'times' },
  'call failed': { text: 'Call failed', color: 'red', icon: 'times' },
  'call canceled': { text: 'Canceled', color: 'red', icon: 'times' },
  'answered by a machine': { text: 'Voicemail', color: 'red', icon: 'times' },
  'answered without confirmation': { text: 'No key pressed', color: 'red', icon: 'times' },
  simulated: { text: 'Not placed (dry run)', color: 'purple', icon: 'clock-nine' },
};

/** How a call result is shown. With press 1 off, "answered" is all Twilio can tell. */
export function describeCall(result: string, pressOne: boolean): Look {
  const look = RESULTS[result] ?? { text: result, color: 'red', icon: 'times' };
  return result === 'answered' && pressOne ? { text: 'Answered', color: 'green', icon: 'check' } : look;
}

export function countCalls(calls: Array<{ result: string }>) {
  const placed = calls.filter((c) => c.result !== 'simulated').length;
  return placed ? `Called ${placed} ${placed === 1 ? 'time' : 'times'}` : 'No call';
}
