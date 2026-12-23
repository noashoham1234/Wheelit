import { describe, expect, it } from 'vitest';
import { rankFreeChairs, rankPatientsForChair, reviewOf, stepLabel, targetFor, type FlowChair, type FlowPatient } from './flowLogic.ts';

const chair = (code: string, modelName: string, seatSizeLabel: string, holder: FlowChair['holder'] = null): FlowChair => ({
  id: code,
  assetCode: code,
  modelName,
  seatSizeLabel,
  where: holder ? `אצל ${holder.displayName}` : 'פנוי · מחסן מבואה',
  holder,
});
const fit = (modelName: string | null, seatSizeLabel: string | null) => ({ modelId: null, modelName, seatSizeId: null, seatSizeLabel });

describe('the flow – what suits and the order of chairs', () => {
  it('an open request wins over "מתאים ל…"; nothing known → null', () => {
    expect(targetFor({ fit: fit('TIS', '45X40'), activeRequest: { modelName: 'ריקליינר', seatSizeLabel: '40X40' } })).toEqual({ modelName: 'ריקליינר', seatSizeLabel: '40X40', source: 'request' });
    expect(targetFor({ fit: fit('TIS', '45X40'), activeRequest: null })).toEqual({ modelName: 'TIS', seatSizeLabel: '45X40', source: 'fit' });
    expect(targetFor({ fit: null, activeRequest: null })).toBeNull();
    expect(targetFor({ fit: fit(null, null) })).toBeNull();
  });

  it('exact matches, then the same size of another model, then the rest; a size alone matches any model', () => {
    const chairs = [chair('WC-1', 'TIS', '45X40'), chair('WC-2', 'ריקליינר', '45X40'), chair('WC-3', 'TIS', '40X40'), chair('WC-4', 'TIS', '45X40')];
    const r = rankFreeChairs(chairs, { modelName: 'TIS', seatSizeLabel: '45X40', source: 'fit' });
    expect(r.exact.map((c) => c.assetCode)).toEqual(['WC-1', 'WC-4']);
    expect(r.sameSize.map((c) => c.assetCode)).toEqual(['WC-2']);
    expect(r.rest.map((c) => c.assetCode)).toEqual(['WC-3']);
    expect(rankFreeChairs(chairs, { modelName: null, seatSizeLabel: '45X40', source: 'fit' }).exact.map((c) => c.assetCode)).toEqual(['WC-1', 'WC-2', 'WC-4']);
    expect(rankFreeChairs(chairs, null).rest).toHaveLength(4);
  });

  it('step numbers only with two questions or more', () => {
    expect(stepLabel(1, 1)).toBeNull();
    expect(stepLabel(1, 2)).toBe('שלב 1 מתוך 2');
    expect(stepLabel(2, 2)).toBe('שלב 2 מתוך 2');
  });
});

describe('the flow – "לבדוק לפני ששומרים"', () => {
  const p0: FlowPatient = { id: 'p0', displayName: 'כהן דנה', departmentName: 'ספיר', currentChair: { id: 'WC-9', assetCode: 'WC-9', modelName: 'TIS', seatSizeLabel: '45X40' } };
  const p1: FlowPatient = { id: 'p1', displayName: 'לוי משה', departmentName: 'ספיר', currentChair: null };

  it('a first assignment: one row, hang the label', () => {
    const { rows, labels } = reviewOf(p1, [{ patient: p1, chair: chair('WC-31', 'TIS', '45X40') }], null);
    expect(rows).toEqual([{ key: 'p-p1', who: 'לוי משה', before: null, after: 'WC-31 · TIS 45X40', afterKind: 'chair' }]);
    expect(labels).toEqual(['לתלות על WC-31 את כרטיס השם של לוי משה.']);
  });

  it('a replacement – the old chair to storage (needs repair)', () => {
    const { rows, labels } = reviewOf(p0, [{ patient: p0, chair: chair('WC-31', 'TIS', '45X40') }], { kind: 'repair', storageId: 's', storageName: 'מחסן מבואה' });
    expect(rows.map((r) => [r.who, r.before, r.after])).toEqual([
      ['כהן דנה', 'WC-9 · TIS 45X40', 'WC-31 · TIS 45X40'],
      ['WC-9 · TIS 45X40', null, 'מחסן מבואה · בתיקון'],
    ]);
    expect(labels).toEqual(['להעביר את כרטיס השם של כהן דנה מ-WC-9 ל-WC-31.']);
  });

  it("someone else's chair, they wait; and the old chair to another patient", () => {
    const held = chair('WC-5', 'ריקליינר', '40X40', { id: 'h', displayName: 'מזרחי רון', departmentName: 'אודם', active: true });
    const { rows, labels } = reviewOf(p0, [{ patient: p0, chair: held }], { kind: 'patient', patient: p1 });
    expect(rows.map((r) => [r.who, r.before, r.after])).toEqual([
      ['כהן דנה', 'WC-9 · TIS 45X40', 'WC-5 · ריקליינר 40X40'],
      ['מזרחי רון', 'WC-5 · ריקליינר 40X40', 'בלי כיסא – מחכה לכיסא'],
      ['לוי משה', null, 'WC-9 · TIS 45X40'],
    ]);
    expect(labels).toEqual([
      'להעביר את כרטיס השם של כהן דנה מ-WC-9 ל-WC-5.',
      'להוריד מ-WC-5 את כרטיס השם של מזרחי רון.',
      'להוריד מ-WC-9 את כרטיס השם של כהן דנה, ולתלות במקומו את הכרטיס של לוי משה.',
    ]);
  });

  it('a swap: the holder takes the old chair – nobody waits, no storage row', () => {
    const held = chair('WC-5', 'ריקליינר', '40X40', { id: 'h', displayName: 'מזרחי רון', departmentName: 'אודם', active: true });
    const old = chair('WC-9', 'TIS', '45X40', { id: 'p0', displayName: 'כהן דנה', departmentName: 'ספיר', active: true });
    const holder: FlowPatient = { id: 'h', displayName: 'מזרחי רון', departmentName: 'אודם' };
    const { rows } = reviewOf(p0, [{ patient: p0, chair: held }, { patient: holder, chair: old }], null);
    expect(rows.map((r) => [r.who, r.before, r.after])).toEqual([
      ['כהן דנה', 'WC-9 · TIS 45X40', 'WC-5 · ריקליינר 40X40'],
      ['מזרחי רון', 'WC-5 · ריקליינר 40X40', 'WC-9 · TIS 45X40'],
    ]);
  });
});

describe('rankPatientsForChair ("למי לשייך את [קוד]?")', () => {
  const chair = { id: 'c1', modelName: 'TIS', seatSizeLabel: '45X40' };
  const base = { active: true, departmentId: 'd2', fit: null, activeRequest: null, waitingSince: null, currentChair: null };
  it('puts the patients the chair suits first, the given department and the waiting ones first; with a chair last; private owners and the holder out', () => {
    const fitOther = { ...base, id: 'fit-other', fit: { modelId: 'm', modelName: 'TIS', seatSizeId: 's', seatSizeLabel: '45X40' } };
    const fitHere = { ...fitOther, id: 'fit-here', departmentId: 'd1' };
    const byRequest = { ...base, id: 'request', fit: { modelId: 'm', modelName: 'ריקליינר', seatSizeId: 's', seatSizeLabel: '40X40' }, activeRequest: { modelName: 'TIS', seatSizeLabel: '45X40' } };
    const plain = { ...base, id: 'plain' };
    const waiting = { ...base, id: 'waiting', waitingSince: '2026-12-01' };
    const withChair = { ...base, id: 'with-chair', currentChair: { id: 'c9', ownership: 'institution' } };
    const owner = { ...base, id: 'owner', currentChair: { id: 'c8', ownership: 'private' } };
    const holder = { ...base, id: 'holder', currentChair: { id: 'c1', ownership: 'institution' } };
    const left = { ...base, id: 'left', active: false };
    const r = rankPatientsForChair(chair, [fitOther, plain, withChair, owner, holder, left, waiting, byRequest, fitHere], 'd1');
    expect(r.fits.map((p) => p.id)).toEqual(['fit-here', 'fit-other', 'request']);
    expect(r.others.map((p) => p.id)).toEqual(['waiting', 'plain']);
    expect(r.withChair.map((p) => p.id)).toEqual(['with-chair']);
  });
});
