import { formatSeatSize, type PatientFit, type WheelchairListItem } from '@galgalook/shared';

/**
 * "One door" (2026-12-09) – the pure parts of the assignment flow: what suits a patient, the order of
 * the chairs offered, the step numbers and the "לבדוק לפני ששומרים" summary.
 */

/** A chair in the flow (from the list, a scan, a drop or the bell). */
export interface FlowChair {
  id: string;
  assetCode: string;
  modelName: string;
  seatSizeLabel: string;
  /** "מחסן פיזיותרפיה" (a free chair – 2026-12-22, without "פנוי") / "אצל … · מחלקת …". */
  where: string;
  /** Whose chair it is now; null = free (in a storage room). */
  holder: { id: string; displayName: string; departmentName: string; active: boolean } | null;
}

/** A patient in the flow. */
export interface FlowPatient {
  id: string;
  displayName: string;
  departmentName: string;
  fit?: PatientFit | null;
  /** The open / ordered request (model + size) – it wins over "מתאים ל…". */
  activeRequest?: { modelName: string; seatSizeLabel: string } | null;
  /** The patient's own chair now (null = none). */
  currentChair?: { id: string; assetCode: string; modelName?: string; seatSizeLabel?: string } | null;
}

/** What suits the patient: the open request, else "מתאים ל…"; null = nothing known. */
export interface FlowTarget {
  modelName: string | null;
  seatSizeLabel: string | null;
  source: 'request' | 'fit';
}

export function targetFor(patient: Pick<FlowPatient, 'fit' | 'activeRequest'> | null | undefined): FlowTarget | null {
  if (patient?.activeRequest) return { modelName: patient.activeRequest.modelName, seatSizeLabel: patient.activeRequest.seatSizeLabel, source: 'request' };
  if (patient?.fit && (patient.fit.modelName || patient.fit.seatSizeLabel)) {
    return { modelName: patient.fit.modelName, seatSizeLabel: patient.fit.seatSizeLabel, source: 'fit' };
  }
  return null;
}

export function toFlowChair(c: WheelchairListItem): FlowChair {
  return {
    id: c.id,
    assetCode: c.assetCode,
    modelName: c.modelName,
    seatSizeLabel: c.seatSizeLabel,
    where: c.patient ? `אצל ${c.patient.displayName} · מחלקת ${c.patient.departmentName}` : (c.location?.name ?? 'מחסן'),
    holder: c.patient ? { id: c.patient.id, displayName: c.patient.displayName, departmentName: c.patient.departmentName, active: c.patient.active } : null,
  };
}

/** Does the chair suit the target? (Both parts that are known must match.) */
export function fitsTarget(chair: Pick<FlowChair, 'modelName' | 'seatSizeLabel'>, target: FlowTarget | null): boolean {
  if (!target) return false;
  return (!target.modelName || chair.modelName === target.modelName) && (!target.seatSizeLabel || chair.seatSizeLabel === target.seatSizeLabel);
}

/**
 * The free chairs in the order of step 1: exact matches ("הכי מתאים" on the first, "מתאים" on the
 * rest), then "אותה מידה, דגם אחר" (only when the target names a model and a size), then the rest
 * ("שאר הכיסאות הפנויים", shown folded). Without a target everything is "rest".
 */
export function rankFreeChairs<T extends Pick<FlowChair, 'modelName' | 'seatSizeLabel'>>(chairs: readonly T[], target: FlowTarget | null) {
  const exact: T[] = [];
  const sameSize: T[] = [];
  const rest: T[] = [];
  for (const c of chairs) {
    if (fitsTarget(c, target)) exact.push(c);
    else if (target?.modelName && target.seatSizeLabel && c.seatSizeLabel === target.seatSizeLabel) sameSize.push(c);
    else rest.push(c);
  }
  return { exact, sameSize, rest };
}

/** "שלב 1 מתוך 2": only when the flow asks two questions or more (a first assignment has none). */
export function stepLabel(current: number, total: number): string | null {
  return total > 1 ? `שלב ${current} מתוך ${total}` : null;
}

export const chairText = (c: Pick<FlowChair, 'assetCode' | 'modelName' | 'seatSizeLabel'>) =>
  [c.assetCode, [c.modelName, c.seatSizeLabel].filter(Boolean).join(' ')].filter(Boolean).join(' · ');

/** What happens to the previous chair of the first patient (replacement). */
export type OldChairPlan =
  | { kind: 'storage'; storageId: string; storageName: string }
  | { kind: 'repair'; storageId: string; storageName: string }
  | { kind: 'patient'; patient: FlowPatient };

export interface FlowLink {
  patient: FlowPatient;
  chair: FlowChair;
}

/** One line of "לבדוק לפני ששומרים": a patient's chair before → after, or a chair going to a storage room. */
export interface ReviewRow {
  key: string;
  who: string;
  before: string | null;
  after: string;
  /** The "after" is not a chair: no chair / waiting / a storage room. */
  afterKind: 'chair' | 'none' | 'storage';
}

/**
 * Everything that moves when the flow is saved, in order: each receiver (before ← after), the last
 * holder left without a chair, and the first patient's old chair (to storage / repair / a patient).
 * Also the name-label lines (the label belongs to the patient: it moves with them).
 */
export function reviewOf(p0: FlowPatient, links: readonly FlowLink[], oldPlan: OldChairPlan | null): { rows: ReviewRow[]; labels: string[] } {
  const rows: ReviewRow[] = [];
  const labels: string[] = [];
  const oldChair = p0.currentChair ?? null;
  const oldText = oldChair ? chairText({ assetCode: oldChair.assetCode, modelName: oldChair.modelName ?? '', seatSizeLabel: oldChair.seatSizeLabel ?? '' }) : null;
  links.forEach((l, i) => {
    const before = i === 0 ? oldText : chairText(links[i - 1]!.chair);
    rows.push({ key: `p-${l.patient.id}`, who: l.patient.displayName, before, after: chairText(l.chair), afterKind: 'chair' });
    const beforeCode = i === 0 ? (oldChair?.assetCode ?? null) : links[i - 1]!.chair.assetCode;
    labels.push(
      beforeCode
        ? `להעביר את כרטיס השם של ${l.patient.displayName} מ-${beforeCode} ל-${l.chair.assetCode}.`
        : `לתלות על ${l.chair.assetCode} את כרטיס השם של ${l.patient.displayName}.`,
    );
  });
  const last = links.at(-1);
  if (last?.chair.holder && last.chair.id !== oldChair?.id && !links.some((l) => l.patient.id === last.chair.holder!.id)) {
    const h = last.chair.holder;
    rows.push({ key: `w-${h.id}`, who: h.displayName, before: chairText(last.chair), after: h.active ? 'בלי כיסא – מחכה לכיסא' : 'בלי כיסא', afterKind: 'none' });
    labels.push(`להוריד מ-${last.chair.assetCode} את כרטיס השם של ${h.displayName}.`);
  }
  if (oldChair && oldText && oldPlan && !links.some((l) => l.chair.id === oldChair.id)) {
    if (oldPlan.kind === 'patient') {
      rows.push({ key: `p-${oldPlan.patient.id}`, who: oldPlan.patient.displayName, before: null, after: oldText, afterKind: 'chair' });
      labels.push(`להוריד מ-${oldChair.assetCode} את כרטיס השם של ${p0.displayName}, ולתלות במקומו את הכרטיס של ${oldPlan.patient.displayName}.`);
    } else {
      rows.push({
        key: `c-${oldChair.id}`,
        who: oldText,
        before: null,
        after: oldPlan.kind === 'repair' ? `${oldPlan.storageName} · בתיקון` : `${oldPlan.storageName} · פנוי`,
        afterKind: 'storage',
      });
    }
  }
  return { rows, labels };
}

/** A patient row of the department board / the patient page → the flow's patient. */
export function flowPatientOf(p: {
  id: string;
  displayName: string;
  departmentName: string;
  fit?: FlowPatient['fit'];
  activeRequest?: { modelName: string; seatSizeLabel: string } | null;
  currentChair?: { id: string; assetCode: string; modelName?: string; seatSizeLabel?: string } | null;
}): FlowPatient {
  return {
    id: p.id,
    displayName: p.displayName,
    departmentName: p.departmentName,
    fit: p.fit ?? null,
    activeRequest: p.activeRequest ? { modelName: p.activeRequest.modelName, seatSizeLabel: p.activeRequest.seatSizeLabel } : null,
    currentChair: p.currentChair ?? null,
  };
}

/** A chair from its page / a scan, as the flow uses it. */
export function flowChairOfDetail(detail: {
  wheelchair: { id: string; assetCode: string };
  model?: { name: string } | null;
  seatSize?: { widthCm: number; depthCm: number } | null;
  location?: { name: string } | null;
  currentAssignment?: { patientId: string; patientDisplayName: string; patientDepartmentName: string; patientLeft?: boolean } | null;
}): FlowChair {
  const holder = detail.currentAssignment ?? null;
  return {
    id: detail.wheelchair.id,
    assetCode: detail.wheelchair.assetCode,
    modelName: detail.model?.name ?? '',
    seatSizeLabel: detail.seatSize ? formatSeatSize(detail.seatSize) : '',
    where: holder ? `אצל ${holder.patientDisplayName} · מחלקת ${holder.patientDepartmentName}` : (detail.location?.name ?? 'מחסן'),
    holder: holder ? { id: holder.patientId, displayName: holder.patientDisplayName, departmentName: holder.patientDepartmentName, active: !holder.patientLeft } : null,
  };
}

/** A patient offered in "למי לשייך את [קוד]?". */
export interface CandidatePatient {
  id: string;
  active: boolean;
  departmentId: string;
  fit?: FlowPatient['fit'];
  activeRequest?: { modelName: string; seatSizeLabel: string } | null;
  waitingSince?: string | null;
  currentChair?: { id: string; ownership?: string } | null;
}

/**
 * "למי לשייך את WC-31?" (chair first – the chair page, a scan on a department page): patients in the
 * institution, those the chair suits first (their open request, else "מתאים ל…"), then the others
 * without a chair, then – folded – those with a chair (a replacement). In each group the given
 * department first, then the waiting ones. Owners of a private chair and the chair's own holder are left out.
 */
export function rankPatientsForChair<T extends CandidatePatient>(chair: Pick<FlowChair, 'id' | 'modelName' | 'seatSizeLabel'>, patients: readonly T[], departmentId?: string) {
  const order = (a: T, b: T) => {
    const dep = Number(b.departmentId === departmentId) - Number(a.departmentId === departmentId);
    if (dep) return dep;
    return Number(Boolean(b.waitingSince)) - Number(Boolean(a.waitingSince));
  };
  const fits: T[] = [];
  const others: T[] = [];
  const withChair: T[] = [];
  for (const p of patients) {
    if (!p.active || p.currentChair?.ownership === 'private' || p.currentChair?.id === chair.id) continue;
    if (p.currentChair) withChair.push(p);
    else if (fitsTarget(chair, targetFor(p))) fits.push(p);
    else others.push(p);
  }
  return { fits: fits.sort(order), others: others.sort(order), withChair: withChair.sort(order) };
}
