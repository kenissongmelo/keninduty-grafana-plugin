import { draftAt, draftOf, removeDraft, saveDraft } from './periods';
import { Shift } from './types';

const at = (local: string) => new Date(local).toISOString();
const standBy = (id: string, personId: string, order: number): Shift => ({
  id,
  kind: 'oncall',
  team: 'infra',
  personId,
  order,
  start: at('2026-12-24T18:00'),
  end: at('2026-12-25T00:00'),
  note: 'eve',
});
const other: Shift = { ...standBy('z', 'c', 1), team: 'db' };
const shifts = [standBy('b', 'bia', 2), standBy('a', 'ana', 1), other];

describe('periods', () => {
  it('edits a whole escalation as one period', () => {
    const draft = draftOf(shifts, shifts[0]);
    expect(draft.ids).toEqual(['a', 'b']);
    expect(draft.people).toEqual(['ana', 'bia']);
    expect(draft.start).toBe('2026-12-24T18:00');
  });

  it('opens the period behind a clicked slot', () => {
    expect(draftAt(shifts, 'infra', '2026-12-24', '18:00', '24:00', 'schedule').ids).toEqual(['a', 'b']);
  });

  it('starts a new stand-by when the slot comes from the rotation', () => {
    const draft = draftAt(shifts, 'infra', '2026-12-31', '08:00', '24:00', 'rotation');
    expect(draft).toMatchObject({ ids: [], kind: 'oncall', team: 'infra', people: [] });
    expect([draft.start, draft.end]).toEqual(['2026-12-31T08:00', '2027-01-01T00:00']);
  });

  it('replaces only what was edited, and removes it when asked', () => {
    const draft = { ...draftOf(shifts, shifts[0]), people: ['bia'] };
    const saved = saveDraft(shifts, draft, () => 'n');
    expect(saved.map((x) => [x.id, x.personId])).toEqual([
      ['z', 'c'],
      ['n', 'bia'],
    ]);
    expect(removeDraft(shifts, draft)).toEqual([other]);
  });
});

describe('uncovered slot', () => {
  it('opens the no coverage period behind it', () => {
    const gap: Shift = { ...standBy('g', '', 1), kind: 'nocoverage', team: '' };
    expect(draftAt([gap], 'infra', '2026-12-24', '18:00', '24:00', 'uncovered').ids).toEqual(['g']);
  });
});
