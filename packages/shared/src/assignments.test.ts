import { describe, expect, it } from 'vitest';
import { chainToastText, returnToastText, type ChainResult, type ChainStepResult } from './assignments.ts';

const step = (over: Partial<ChainStepResult>): ChainStepResult => ({
  patientId: 'p1',
  patientDisplayName: 'כהן רחל',
  departmentName: 'ספיר',
  wheelchairId: 'w1',
  assetCode: 'WC-31',
  modelName: 'TIS',
  seatSizeLabel: '45X40',
  fromPatient: null,
  previousAssetCode: null,
  firstChair: false,
  ...over,
});
const result = (steps: ChainStepResult[], over: Partial<ChainResult> = {}): ChainResult => ({ steps, waiting: null, returned: null, ...over });

describe('the message after saving (user, 2026-12-10): two short lines', () => {
  it('a chair from storage', () => {
    expect(chainToastText(result([step({})]))).toEqual({ message: 'WC-31 שויך לכהן רחל.', details: 'להעביר את כרטיס השם.' });
    expect(chainToastText(result([step({ firstChair: true })])).details).toBe('אין עדיין כרטיס שם.');
  });
  it('a replacement and a move from another patient', () => {
    expect(chainToastText(result([step({ previousAssetCode: 'WC-6' })])).message).toBe('WC-31 שויך לכהן רחל במקום WC-6.');
    const moved = chainToastText(result([step({ fromPatient: { id: 'p2', displayName: 'לוי רון' } })], { waiting: { id: 'p2', displayName: 'לוי רון', assetCode: 'WC-31' } }));
    expect(moved).toEqual({ message: 'WC-31 עבר מלוי רון לכהן רחל. לוי רון מחכה לכיסא.', details: 'להחליף את כרטיסי השם.' });
  });
  it('several moves', () => {
    expect(chainToastText(result([step({}), step({ assetCode: 'WC-6' })]))).toEqual({ message: 'בוצעו 2 העברות.', details: 'להחליף את כרטיסי השם.' });
  });
  it('a return', () => {
    expect(returnToastText({ assetCode: 'WC-6', storageName: 'מחסן מבואה' })).toEqual({ message: 'WC-6 הוחזר למחסן מבואה.', details: 'להוריד את כרטיס השם.' });
  });
});
