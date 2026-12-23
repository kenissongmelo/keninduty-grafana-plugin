import { countCalls, describeCall } from './calls';

describe('what happened to a call', () => {
  const text = (result: string, pressOne = false) => describeCall(result, pressOne).text;

  it('only says confirmed when somebody pressed a key', () => {
    expect(text('acknowledged', true)).toBe('Confirmed');
    expect(describeCall('acknowledged', true).color).toBe('green');
  });

  it('does not promise that a person heard a picked up call', () => {
    expect(text('answered')).toBe('Picked up, not confirmed');
    expect(describeCall('answered', false).color).toBe('orange');
  });

  it('names each way of not reaching somebody', () => {
    expect(text('call no-answer')).toBe('No answer');
    expect(text('call busy')).toBe('Busy');
    expect(text('answered by a machine')).toBe('Voicemail');
    expect(text('answered without confirmation', true)).toBe('No key pressed');
    expect(text('call failed')).toBe('Call failed');
  });

  it('covers a call still going and one that was never placed', () => {
    expect(text('ringing')).toBe('Ringing');
    expect(text('simulated')).toBe('Not placed (dry run)');
    expect(text('twilio: 401')).toBe('twilio: 401');
  });
});

describe('how many times it called', () => {
  it('counts only calls that were really placed', () => {
    expect(countCalls([])).toBe('No call');
    expect(countCalls([{ result: 'answered' }])).toBe('Called 1 time');
    expect(countCalls([{ result: 'call busy' }, { result: 'ringing' }, { result: 'simulated' }])).toBe(
      'Called 2 times'
    );
    expect(countCalls([{ result: 'simulated' }])).toBe('No call');
  });
});
