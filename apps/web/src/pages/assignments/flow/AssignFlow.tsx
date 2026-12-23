import { ASSIGNMENT_MESSAGES, chairAssignProblem, formatSeatSize, type ChainChairInput, type ChainResult, type WheelchairListItem } from '@galgalook/shared';
import {
  Accessibility,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Clock,
  Plus,
  Printer,
  ScanLine,
  Star,
  UserRound,
  Users,
  Warehouse,
  Wrench,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { usePatient, useChainChairs } from '../../../api/assignments.ts';
import { useCatalogs, useWheelchairList } from '../../../api/hooks.ts';
import { ApiError } from '../../../api/http.ts';
import { useInstitutionSettings } from '../../../api/institution.ts';
import type { WheelchairDetail } from '../../../api/index.ts';
import { usePatients } from '../../../api/patients.ts';
import { useCan } from '../../../auth/useCan.ts';
import { useIsPhone } from '../../../lib/device.ts';
import { Modal, ModalBody, ModalFooter } from '../../../components/Modal.tsx';
import { SearchField } from '../../../components/SearchField.tsx';
import { ErrorState, LoadingState } from '../../../components/States.tsx';
import { buttonClass } from '../../../components/ui.ts';
import { focusFirstError } from '../../../lib/focusError.ts';
import { RequestDialog } from '../../requests/RequestParts.tsx';
import { openMaintenanceForm } from '../../repairs/maintenanceForm.ts';
import { usePatientActiveRequest } from '../../../api/chairRequests.ts';
import { DialogAlert } from '../AssignmentFields.tsx';
import { RequestQuestion } from '../RequestQuestion.tsx';
import { useChainToast } from './useChainToast.ts';
import { ScanChairDialog } from '../ScanChairDialog.tsx';
import { Progress } from './Progress.tsx';
import {
  fitsTarget,
  rankFreeChairs,
  reviewOf,
  stepLabel,
  targetFor,
  toFlowChair,
  type FlowChair,
  type FlowLink,
  type FlowPatient,
  type FlowTarget,
  type OldChairPlan,
} from './flowLogic.ts';

/**
 * "One door" (2026-12-09): the ONE flow for every assignment, replacement and transfer. It starts
 * from a patient (P0) – "שיוך כיסא" / "החלפת כיסא" – and asks one question at a time:
 *   1. "איזה כיסא לשייך ל[שם]?" – the chairs that suit first;
 *   2. a chair of another patient → "מה יהיה עם [שם]?" (another chair now / waiting / swap);
 *   3. a replacement → "מה לעשות עם [הכיסא הקודם]?" (storage / repair / another patient);
 *   4. "לבדוק לפני ששומרים" – before ← after and the name cards – ONLY when more than one patient changes.
 * Simplified 2026-12-22: a first chair = ONE step (the button reads "שיוך WC-9" and saves); a replacement = two
 * steps (the chair, then what happens to the old one – with "מה יקרה:" and "שמירה"); no note. After a one-patient
 * save the window shows what happened and the name-card reminder ("סגירה" / "הדפסת כרטיס שם").
 * Everything is saved together (POST /assignments/chain). Computer: a window sized to its content; phone: a sheet.
 */

type Step = 'pick' | 'holder' | 'old' | 'review' | 'done';

/** What the success view of a one-patient save shows. */
interface Done {
  chairCode: string;
  patientId: string;
  patientName: string;
  /** "WC-22 חזר למחסן מבואה." / "WC-22 נשלח לתיקון." */
  oldLine: string | null;
}

interface State {
  step: Step;
  links: FlowLink[];
  /** Whom step 1 chooses for now (P0, then a holder who needs another chair). */
  current: FlowPatient;
  oldPlan: OldChairPlan | null;
}

const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'השמירה נכשלה. נסו שוב.');

/** The chain's request body. */
function chainInput(state: Pick<State, 'links' | 'oldPlan'>): ChainChairInput {
  const plan = state.oldPlan;
  return {
    links: state.links.map((l) => ({ patientId: l.patient.id, wheelchairId: l.chair.id })),
    oldChair: plan && plan.kind !== 'patient' ? { storageLocationId: plan.storageId, condition: plan.kind === 'repair' ? 'in_repair' : 'ready' } : null,
    oldChairTo: plan?.kind === 'patient' ? plan.patient.id : null,
    note: '',
  };
}

/** The success view of a one-patient save (assign / replace with the old chair to storage or repair). */
function doneOf(result: ChainResult, patientName: string): Done {
  const step = result.steps[0]!;
  const back = result.returned;
  return {
    chairCode: step.assetCode,
    patientId: step.patientId,
    patientName,
    oldLine: back ? (back.condition === 'in_repair' ? `${back.assetCode} נשלח לתיקון.` : `${back.assetCode} חזר ל${back.storageName}.`) : null,
  };
}

export function AssignFlow({ patient: given, initialChair, onClose }: { patient: FlowPatient; initialChair?: FlowChair; onClose: () => void }) {
  // "מתאים ל…" and the open request come with the patient, or from their record.
  const record = usePatient(given.fit === undefined || given.activeRequest === undefined ? given.id : undefined);
  const patient: FlowPatient = {
    ...given,
    fit: given.fit !== undefined ? given.fit : (record.data?.fit ?? null),
    activeRequest:
      given.activeRequest !== undefined
        ? given.activeRequest
        : record.data?.activeRequest
          ? { modelName: record.data.activeRequest.modelName, seatSizeLabel: record.data.activeRequest.seatSizeLabel }
          : null,
  };
  const oldChair = patient.currentChair ?? null;
  const isOld = (c: FlowChair) => oldChair !== null && c.id === oldChair.id;
  const afterPick = (links: FlowLink[]): Step => {
    const last = links.at(-1)!.chair;
    if (last.holder && !isOld(last)) return 'holder';
    return oldChair && !links.some((l) => isOld(l.chair)) ? 'old' : 'review';
  };
  // A dropped / given chair: straight to the question it raises (whose chair it was / the old chair); a plain first
  // chair starts at step 1 with that chair chosen – one click ("שיוך WC-9") saves.
  const firstLinks = initialChair ? [{ patient, chair: initialChair }] : [];
  const firstStep = initialChair ? afterPick(firstLinks) : 'pick';
  const [state, setState] = useState<State>(
    firstStep === 'review' || firstStep === 'pick'
      ? { step: 'pick', links: [], current: patient, oldPlan: null }
      : { step: firstStep, links: firstLinks, current: patient, oldPlan: null },
  );
  const [history, setHistory] = useState<State[]>([]);
  const [requesting, setRequesting] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const phone = useIsPhone();
  const save = useChainChairs();
  const formUrl = useInstitutionSettings().data?.maintenanceFormUrl ?? null;
  /** Saves; a one-patient change shows the success view, more patients the short message (as before). */
  const submit = async (input: State, onError: (message: string) => void) => {
    // The maintenance form opens in the click itself (a browser blocks a late window).
    if (input.oldPlan?.kind === 'repair' && formUrl) openMaintenanceForm(formUrl);
    try {
      const result = await save.mutateAsync(chainInput(input));
      if (onePatient(input)) setDone(doneOf(result, patient.displayName));
      else {
        chainToast(result);
        onClose();
      }
    } catch (e) {
      onError(errorText(e));
      focusFirstError();
    }
  };
  const chainToast = useChainToast();
  const go = (next: State) => {
    setHistory((h) => [...h, state]);
    setState(next);
  };
  const back = () => {
    const previous = history.at(-1);
    if (!previous) return onClose();
    setHistory((h) => h.slice(0, -1));
    setState(previous);
  };

  if (requesting) return <RequestDialog patient={patient} onClose={onClose} />;
  if (done) return <DoneView done={done} onClose={onClose} />;

  // The questions so far and the ones known to come: numbered only when there are two or more.
  const asked = history.filter((s) => s.step !== 'review').length + (state.step === 'review' ? 0 : 1);
  /** Only P0 changes: a first chair (one step) or a replacement whose old chair goes to storage / repair. */
  const onePatient = (st: Pick<State, 'links' | 'oldPlan'>) => st.links.length === 1 && !st.links[0]!.chair.holder && st.oldPlan?.kind !== 'patient';
  const oldPending = Boolean(oldChair) && !state.links.some((l) => isOld(l.chair)) && state.step !== 'old' && state.step !== 'review';
  const total = asked + (oldPending ? 1 : 0);
  const progress = state.step === 'review' ? null : stepLabel(asked, total);

  // ONE title (after the review, 2026-12-09): the question of the step.
  const heldBy = state.step === 'holder' ? state.links.at(-1)!.chair : null;
  const title =
    state.step === 'pick'
      ? `איזה כיסא לשייך ל${state.current.displayName}?`
      : state.step === 'holder'
        ? `${heldBy!.assetCode} נמצא אצל ${heldBy!.holder!.displayName}. מה יהיה עם ${heldBy!.holder!.displayName}?`
        : state.step === 'old'
          ? `מה לעשות עם ${oldChair!.assetCode}?`
          : 'לבדוק לפני ששומרים';
  return (
    // A computer: the window is as tall as its content (2026-12-22); a phone: a steady sheet while lists change.
    <Modal open onClose={onClose} title={title} titleAttributes={{ 'data-flow-question': '' }} placement="panel" fixedHeight={phone}>
      {progress ? <Progress label={progress} value={asked} total={total} /> : null}
      {state.step === 'pick' ? (
        <PickStep
          key={`pick-${state.current.id}-${state.links.length}`}
          p0={patient}
          state={state}
          isOld={isOld}
          initialChair={state.links.length === 0 ? initialChair : undefined}
          backLabel={history.length ? 'חזרה' : 'ביטול'}
          onBack={back}
          onRequest={() => setRequesting(true)}
          // A first chair for P0 (free, no old chair): ONE step – the button saves.
          saveLabel={(chair) => (state.links.length === 0 && !oldChair && !chair.holder ? `שיוך ${chair.assetCode}` : null)}
          saving={save.isPending}
          onSave={(chair, onError) => void submit({ ...state, links: [{ patient: state.current, chair }] }, onError)}
          onPick={(chair) => {
            const links = [...state.links, { patient: state.current, chair }];
            go({ ...state, links, step: afterPick(links) });
          }}
        />
      ) : state.step === 'holder' ? (
        <HolderStep
          p0={patient}
          state={state}
          canSwap={Boolean(oldChair) && state.links.length === 1 && !state.links.some((l) => isOld(l.chair))}
          onBack={back}
          onAnother={(holder) => go({ ...state, step: 'pick', current: holder })}
          onWait={() => go({ ...state, step: oldChair && !state.links.some((l) => isOld(l.chair)) ? 'old' : 'review' })}
          onSwap={(holder) => {
            const old: FlowChair = {
              id: oldChair!.id,
              assetCode: oldChair!.assetCode,
              modelName: oldChair!.modelName ?? '',
              seatSizeLabel: oldChair!.seatSizeLabel ?? '',
              where: `אצל ${patient.displayName}`,
              holder: { id: patient.id, displayName: patient.displayName, departmentName: patient.departmentName, active: true },
            };
            go({ ...state, step: 'review', links: [...state.links, { patient: holder, chair: old }] });
          }}
        />
      ) : state.step === 'old' ? (
        <OldChairStep
          p0={patient}
          state={state}
          onBack={back}
          saving={save.isPending}
          // Only P0 changes (the old chair to storage / repair): "שמירה" right here; another patient → the review.
          onSave={(oldPlan, onError) => void submit({ ...state, oldPlan }, onError)}
          onNext={(oldPlan) => go({ ...state, oldPlan, step: 'review' })}
          savesHere={(plan) => onePatient({ links: state.links, oldPlan: plan })}
        />
      ) : (
        <ReviewStep p0={patient} state={state} onBack={back} saving={save.isPending} onSave={(onError) => void submit(state, onError)} />
      )}
    </Modal>
  );
}

/** No exact match: the same size first, then the same model, then the rest. */
function closestChairs(ranked: { sameSize: FlowChair[]; rest: FlowChair[] }, target: FlowTarget) {
  const sameModel = ranked.rest.filter((c) => target.modelName && c.modelName === target.modelName);
  return [...ranked.sameSize, ...sameModel, ...ranked.rest.filter((c) => !sameModel.includes(c))];
}



/** Right: ביטול / חזרה (light); left: the action (dark) – two equal halves (`ModalFooter`). */
function Footer({ backLabel = 'חזרה', onBack, children }: { backLabel?: string; onBack: () => void; children?: ReactNode }) {
  return (
    <ModalFooter>
      <button type="button" className={buttonClass('secondary', 'min-h-12')} onClick={onBack}>
        {backLabel}
      </button>
      {children}
    </ModalFooter>
  );
}

/** After a one-patient save: what happened and the name-card reminder, in the window (2026-12-22). */
function DoneView({ done, onClose }: { done: Done; onClose: () => void }) {
  const canPrint = useCan('labels.print');
  const navigate = useNavigate();
  return (
    <Modal open onClose={onClose} title={`${done.chairCode} שויך ל${done.patientName}`} titleAttributes={{ 'data-flow-done': '' }} placement="panel">
      <ModalBody className="space-y-3 pb-2">
        <div className="flex items-center gap-3" role="status">
          <CheckCircle2 aria-hidden="true" className="size-10 shrink-0 text-teal-700" />
          <p className="text-navy-800" data-flow-done-text>
            {done.oldLine ?? 'נשמר.'}
          </p>
        </div>
        <p className="rounded-xl bg-amber-50 p-3 text-amber-950 ring-1 ring-amber-200" data-flow-card-reminder>
          <span className="font-semibold">כרטיס השם:</span> לתלות על <span className="ltr-nums">{done.chairCode}</span> את כרטיס השם של {done.patientName}.
        </p>
      </ModalBody>
      <ModalFooter>
        <button type="button" className={buttonClass('secondary', 'min-h-12')} onClick={onClose} data-autofocus={canPrint ? undefined : true}>
          סגירה
        </button>
        {canPrint ? (
          <button
            type="button"
            className={buttonClass('primary', 'min-h-12')}
            data-autofocus
            onClick={() => {
              onClose();
              navigate(`/labels?patients=${done.patientId}`);
            }}
          >
            <Printer aria-hidden="true" className="size-5 max-sm:hidden" />
            הדפסת כרטיס שם
          </button>
        ) : null}
      </ModalFooter>
    </Modal>
  );
}

// ---------- Step 1: which chair ----------

function ChairCard({ chair, selected, badge, onSelect }: { chair: FlowChair; selected: boolean; badge?: 'best' | 'fits' | null; onSelect: () => void }) {
  return (
    <li role="none">
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={onSelect}
        data-flow-chair={chair.assetCode}
        className={`flex min-h-13 w-full items-center gap-3 rounded-xl border-2 px-3 py-1.5 text-start ${
          selected ? 'border-teal-700 bg-teal-50' : 'border-navy-100 bg-white hover:border-navy-300'
        }`}
      >
        <span
          aria-hidden="true"
          className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-teal-700 bg-teal-700 text-white' : 'border-navy-300'}`}
        >
          {selected ? <Check className="size-3.5" /> : null}
        </span>
        {/* Compact (2026-12-22): "WC-9 · TIS · 45X40", under it the storage room (or whose chair it is). */}
        <span className="min-w-0 flex-1 leading-snug">
          <span className="block text-navy-950 [overflow-wrap:normal]" data-flow-chair-line>
            <span className="ltr-nums font-bold">{chair.assetCode}</span> · {chair.modelName} · <span className="ltr-nums whitespace-nowrap">{chair.seatSizeLabel}</span>
          </span>
          <span className="block text-sm text-navy-600" data-flow-chair-where>
            {chair.where}
          </span>
        </span>
        {badge ? (
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-sm font-semibold ring-1 ring-inset ${
              badge === 'best' ? 'bg-teal-700 text-white ring-teal-700' : 'bg-teal-50 text-teal-900 ring-teal-300'
            }`}
            data-flow-badge={badge}
          >
            {badge === 'best' ? <Star aria-hidden="true" className="size-4" /> : <Check aria-hidden="true" className="size-4" />}
            {badge === 'best' ? 'הכי מתאים' : 'מתאים'}
          </span>
        ) : null}
      </button>
    </li>
  );
}

function ChairGroup({ title, chairs, selected, onSelect, badges }: { title?: string; chairs: FlowChair[]; selected: FlowChair | null; onSelect: (c: FlowChair) => void; badges?: boolean }) {
  if (chairs.length === 0) return null;
  return (
    <section className="space-y-1.5" aria-label={title ?? 'כיסאות'}>
      {title ? <h4 className="text-sm font-bold text-navy-700">{title}</h4> : null}
      <ul role="radiogroup" aria-label={title ?? 'כיסאות'} className="space-y-1.5">
        {chairs.map((c, i) => (
          <ChairCard key={c.id} chair={c} selected={selected?.id === c.id} badge={badges ? (i === 0 ? 'best' : 'fits') : null} onSelect={() => onSelect(c)} />
        ))}
      </ul>
    </section>
  );
}

function PickStep({
  p0,
  state,
  isOld,
  initialChair,
  backLabel,
  onBack,
  onPick,
  onRequest,
  saveLabel,
  saving,
  onSave,
}: {
  p0: FlowPatient;
  state: State;
  isOld: (c: FlowChair) => boolean;
  initialChair?: FlowChair;
  backLabel: string;
  onBack: () => void;
  onPick: (chair: FlowChair) => void;
  onRequest: () => void;
  /** "שיוך WC-9" when choosing this chair saves at once (a first chair); null = "הבא". */
  saveLabel: (chair: FlowChair) => string | null;
  saving: boolean;
  onSave: (chair: FlowChair, onError: (message: string) => void) => void;
}) {
  const forFirst = state.current.id === p0.id;
  // A later patient (a holder) – what suits them comes from their own record.
  const holderRecord = usePatient(forFirst ? undefined : state.current.id);
  const target: FlowTarget | null = forFirst ? targetFor(p0) : holderRecord.data ? targetFor({ fit: holderRecord.data.fit, activeRequest: holderRecord.data.activeRequest }) : null;
  const canRequest = useCan('requests.create');
  const [q, setQ] = useState<string | undefined>(undefined);
  const [picked, setPicked] = useState<FlowChair | null>(initialChair ?? null);
  const [error, setError] = useState<string | null>(null);
  const activeRequest = usePatientActiveRequest(forFirst ? p0.id : undefined);
  const [scanning, setScanning] = useState(false);
  const [scanProblem, setScanProblem] = useState<string | null>(null);
  // "גם כיסאות אצל מטופלים" (2026-12-22): the chairs of other patients as the last group; switching it on scrolls to it.
  const [showHeld, setShowHeld] = useState(false);
  const heldRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showHeld) heldRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [showHeld]);

  const usedChairs = new Set(state.links.map((l) => l.chair.id));
  const usedPatients = new Set([...state.links.map((l) => l.patient.id), state.current.id]);
  const allowed = (c: WheelchairListItem) =>
    c.ownership !== 'private' && !usedChairs.has(c.id) && !(c.patient && usedPatients.has(c.patient.id)) && !(forFirst && p0.currentChair?.id === c.id);
  const free = useWheelchairList({ statuses: ['available'], pageSize: 200 });
  const held = useWheelchairList({ statuses: ['assigned'], pageSize: 200 });
  const search = useWheelchairList({ statuses: ['available', 'assigned'], q, pageSize: 100 });
  const freeChairs = (free.data?.items ?? []).filter(allowed).map(toFlowChair);
  const heldChairs = (held.data?.items ?? []).filter(allowed).map(toFlowChair);
  const ranked = rankFreeChairs(freeChairs, target);
  // A later patient may take P0's old chair (it ends the chain): offered first.
  const oldOffer: FlowChair | null =
    !forFirst && p0.currentChair && !state.links.some((l) => isOld(l.chair))
      ? {
          id: p0.currentChair.id,
          assetCode: p0.currentChair.assetCode,
          modelName: p0.currentChair.modelName ?? '',
          seatSizeLabel: p0.currentChair.seatSizeLabel ?? '',
          where: `הכיסא הקודם של ${p0.displayName}`,
          holder: { id: p0.id, displayName: p0.displayName, departmentName: p0.departmentName, active: true },
        }
      : null;

  const onScanned = useCallback(
    (detail: WheelchairDetail) => {
      setScanning(false);
      const holder = detail.currentAssignment;
      const problem =
        detail.wheelchair.ownership === 'private'
          ? ASSIGNMENT_MESSAGES.privateChair
          : usedChairs.has(detail.wheelchair.id) || (holder && usedPatients.has(holder.patientId))
            ? ASSIGNMENT_MESSAGES.chainRepeat
            : chairAssignProblem({ lifecycle: detail.wheelchair.lifecycle, condition: detail.wheelchair.condition, hasActiveAssignment: false });
      if (problem) return setScanProblem(`${detail.wheelchair.assetCode}: ${problem}`);
      setScanProblem(null);
      setPicked({
        id: detail.wheelchair.id,
        assetCode: detail.wheelchair.assetCode,
        modelName: detail.model?.name ?? '',
        seatSizeLabel: detail.seatSize ? formatSeatSize(detail.seatSize) : '',
        where: holder ? `אצל ${holder.patientDisplayName} · מחלקת ${holder.patientDepartmentName}` : (detail.location?.name ?? 'מחסן'),
        holder: holder ? { id: holder.patientId, displayName: holder.patientDisplayName, departmentName: holder.patientDepartmentName, active: !holder.patientLeft } : null,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.links.length],
  );

  const saveText = picked ? saveLabel(picked) : null;
  const next = () => {
    if (!picked) return;
    if (saveText) onSave(picked, setError);
    else onPick(picked);
  };
  const searching = Boolean(q);
  const loading = !free.isFetchedAfterMount || free.isPending;

  return (
    <>
      <ModalBody className="space-y-4">
        {target ? (
          <p className="-mt-2 text-sm font-semibold text-teal-800" data-flow-target>
            {target.source === 'request' ? 'לפי הבקשה' : 'מתאים ל'}: {[target.modelName, target.seatSizeLabel].filter(Boolean).join(' · ')}
          </p>
        ) : null}
        {/* The search without a title (the words are in the field, the label for screen readers); a phone: the scan icon beside it. */}
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <SearchField label="חיפוש כיסא" hideLabel placeholder="חיפוש קוד או דגם" value={q} onChange={setQ} className="flex flex-col" />
          </div>
          <button
            type="button"
            aria-label="סריקת ברקוד"
            title="סריקת ברקוד"
            className={buttonClass('secondary', 'size-11 shrink-0 px-0! lg:hidden')}
            onClick={() => setScanning(true)}
            data-flow-scan
          >
            <ScanLine aria-hidden="true" className="size-5" />
          </button>
        </div>
        {/* Two small buttons under the search (2026-12-22): the chairs of other patients, and "+ בקשה לכיסא" at the end. */}
        {heldChairs.length || (forFirst && canRequest && !p0.activeRequest) ? (
          <div className="flex items-center gap-2" data-flow-tools>
            {heldChairs.length ? (
              <button
                type="button"
                aria-pressed={showHeld}
                onClick={() => setShowHeld(!showHeld)}
                data-flow-show-held
                className={`inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border px-3 text-sm font-semibold whitespace-nowrap max-sm:px-2 max-sm:text-[0.8rem] ${
                  showHeld ? 'border-sky-500 bg-sky-50 text-sky-900' : 'border-navy-200 bg-white text-navy-900 hover:bg-navy-50'
                }`}
              >
                <Users aria-hidden="true" className="size-4 shrink-0" />
                גם כיסאות אצל מטופלים
              </button>
            ) : null}
            {forFirst && canRequest && !p0.activeRequest ? (
              <button
                type="button"
                onClick={onRequest}
                data-flow-request
                className="ms-auto inline-flex min-h-10 shrink-0 items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-3 text-sm font-semibold whitespace-nowrap text-teal-900 hover:bg-teal-100 max-sm:px-2 max-sm:text-[0.8rem]"
              >
                <Plus aria-hidden="true" className="size-4 shrink-0" />
                בקשה לכיסא
              </button>
            ) : null}
          </div>
        ) : null}
        {scanProblem ? (
          <p role="alert" className="rounded-lg bg-amber-50 p-3 text-amber-900 ring-1 ring-amber-200">
            {scanProblem}
          </p>
        ) : null}
        {/* The open request is mentioned, with a mild warning when the chosen chair differs (never marked "התקבל"). */}
        {saveText && picked && activeRequest.data ? <RequestQuestion request={activeRequest.data} chair={picked} /> : null}
        <DialogAlert message={error} />
        {picked && !freeChairs.some((c) => c.id === picked.id) && !heldChairs.some((c) => c.id === picked.id) && picked.id !== oldOffer?.id ? (
          <ChairGroup title="נסרק" chairs={[picked]} selected={picked} onSelect={setPicked} />
        ) : null}
        {loading ? (
          <LoadingState label="טוען כיסאות…" />
        ) : free.isError ? (
          <ErrorState onRetry={() => void free.refetch()} />
        ) : searching ? (
          search.isPending ? (
            <LoadingState label="מחפשים…" />
          ) : (
            <ChairGroup
              title="תוצאות החיפוש"
              chairs={(search.data?.items ?? []).filter(allowed).map(toFlowChair)}
              selected={picked}
              onSelect={setPicked}
            />
          )
        ) : (
          <>
            {oldOffer ? <ChairGroup title={`הכיסא הקודם של ${p0.displayName}`} chairs={[oldOffer]} selected={picked} onSelect={setPicked} /> : null}
            {target ? (
              <>
                {ranked.exact.length ? (
                  <>
                    <ChairGroup title="מתאימים" chairs={ranked.exact} selected={picked} onSelect={setPicked} badges />
                    {/* 2026-12-22: the rest unfolded – the same size first. */}
                    <ChairGroup title="שאר הכיסאות הפנויים" chairs={[...ranked.sameSize, ...ranked.rest]} selected={picked} onSelect={setPicked} />
                  </>
                ) : (
                  <>
                    <p className="font-semibold text-navy-900" data-flow-no-match>
                      אין כיסא שמתאים בדיוק. אלה הכי קרובים:
                    </p>
                    <ChairGroup chairs={closestChairs(ranked, target)} selected={picked} onSelect={setPicked} />
                  </>
                )}
              </>
            ) : (
              <ChairGroup title="כיסאות פנויים" chairs={ranked.rest} selected={picked} onSelect={setPicked} />
            )}
            {showHeld && heldChairs.length ? (
              <div ref={heldRef} className="scroll-mt-2" data-flow-held>
                <ChairGroup
                  title="אצל מטופלים אחרים"
                  chairs={[...heldChairs.filter((c) => fitsTarget(c, target)), ...heldChairs.filter((c) => !fitsTarget(c, target))]}
                  selected={picked}
                  onSelect={setPicked}
                />
              </div>
            ) : null}
          </>
        )}
      </ModalBody>
      <Footer backLabel={backLabel} onBack={onBack}>
        {/* "בחרו כיסא" (disabled) → "שיוך WC-9" (saves) or "הבא". */}
        <button
          type="button"
          className={buttonClass('primary', 'min-h-12')}
          onClick={next}
          disabled={!picked || saving}
          data-flow-next={saveText ? undefined : ''}
          data-flow-save={saveText ? '' : undefined}
        >
          {!picked ? 'בחרו כיסא' : saveText ? (saving ? 'שומרים…' : saveText) : 'הבא'}
        </button>
      </Footer>
      {scanning ? <ScanChairDialog onFound={onScanned} onClose={() => setScanning(false)} /> : null}
    </>
  );
}

// ---------- Step: the chair was someone else's ----------

function BigChoice({ icon, title, text, onClick, selected, testId }: { icon: ReactNode; title: string; text: string; onClick: () => void; selected?: boolean; testId: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      data-flow-choice={testId}
      className={`flex min-h-16 w-full items-start gap-3 rounded-xl border-2 px-4 py-3 text-start ${selected ? 'border-teal-700 bg-teal-50' : 'border-navy-100 bg-white hover:border-navy-300'}`}
    >
      <span aria-hidden="true" className="mt-0.5 shrink-0 text-teal-800">
        {icon}
      </span>
      <span>
        <span className="block font-bold text-navy-950">{title}</span>
        <span className="block text-sm text-navy-700">{text}</span>
      </span>
    </button>
  );
}

function HolderStep({
  p0,
  state,
  canSwap,
  onBack,
  onAnother,
  onWait,
  onSwap,
}: {
  p0: FlowPatient;
  state: State;
  canSwap: boolean;
  onBack: () => void;
  onAnother: (holder: FlowPatient) => void;
  onWait: () => void;
  onSwap: (holder: FlowPatient) => void;
}) {
  const chair = state.links.at(-1)!.chair;
  const h = chair.holder!;
  const holder: FlowPatient = { id: h.id, displayName: h.displayName, departmentName: h.departmentName, currentChair: null };
  return (
    <>
      <ModalBody className="space-y-4">
        <div className="space-y-2">
          {h.active ? (
            <>
              <BigChoice
                testId="another"
                icon={<Accessibility className="size-6" />}
                title={`כיסא אחר ל${h.displayName} עכשיו`}
                text="בוחרים בשבילו/ה כיסא, באותה דרך."
                onClick={() => onAnother(holder)}
              />
              <BigChoice
                testId="wait"
                icon={<Clock className="size-6" />}
                title={`${h.displayName} יישאר/תישאר בלי כיסא בינתיים`}
                text='יסומן/תסומן "מחכה לכיסא".'
                onClick={onWait}
              />
              {canSwap && p0.currentChair ? (
                <BigChoice
                  testId="swap"
                  icon={<ArrowLeftRight className="size-6" />}
                  title="החלפה ביניהם"
                  text={`${h.displayName} יקבל/תקבל את ${p0.currentChair.assetCode} של ${p0.displayName}.`}
                  onClick={() => onSwap(holder)}
                />
              ) : null}
            </>
          ) : (
            <BigChoice testId="wait" icon={<Clock className="size-6" />} title="המשך" text={`${h.displayName} עזב/ה את המוסד – הכיסא עובר ל${p0.displayName}.`} onClick={onWait} />
          )}
        </div>
      </ModalBody>
      <Footer onBack={onBack} />
    </>
  );
}

// ---------- Step: the previous chair (replacement) ----------

function OldChairStep({
  p0,
  state,
  onBack,
  saving,
  onSave,
  onNext,
  savesHere,
}: {
  p0: FlowPatient;
  state: State;
  onBack: () => void;
  saving: boolean;
  onSave: (plan: OldChairPlan, onError: (message: string) => void) => void;
  onNext: (plan: OldChairPlan) => void;
  savesHere: (plan: OldChairPlan) => boolean;
}) {
  const old = p0.currentChair!;
  const catalogs = useCatalogs();
  const rooms = (catalogs.data?.locations ?? []).filter((l) => l.type === 'storage' && l.active);
  const [kind, setKind] = useState<OldChairPlan['kind'] | null>(state.oldPlan?.kind ?? null);
  const [storageId, setStorageId] = useState<string | null>(state.oldPlan && state.oldPlan.kind !== 'patient' ? state.oldPlan.storageId : null);
  const [receiver, setReceiver] = useState<FlowPatient | null>(state.oldPlan?.kind === 'patient' ? state.oldPlan.patient : null);
  const [error, setError] = useState<string | null>(null);
  const storageName = rooms.find((l) => l.id === storageId)?.name ?? '';
  const plan: OldChairPlan | null =
    kind === 'patient' ? (receiver ? { kind, patient: receiver } : null) : kind && storageId ? { kind, storageId, storageName } : null;
  // Saved right here only when P0 alone changes (no other patient in the chain, the old chair not to a patient).
  const here = kind !== 'patient' && savesHere({ kind: 'storage', storageId: '', storageName: '' });
  const chosen = state.links[0]?.chair;
  /** The storage rooms as small choices under the chosen option (the repair asks it too: where it waits). */
  const rooms$ = (legend: string) => (
    <div role="radiogroup" aria-label={legend} className="ms-9 flex flex-wrap gap-1.5" data-storage-chips>
      {rooms.map((r) => (
        <button
          key={r.id}
          type="button"
          role="radio"
          aria-checked={storageId === r.id}
          onClick={() => setStorageId(r.id)}
          className={`min-h-10 rounded-full border px-3 text-sm font-medium whitespace-nowrap ${
            storageId === r.id ? 'border-navy-900 bg-navy-900 text-white' : 'border-navy-200 bg-white text-navy-900 hover:bg-navy-50'
          }`}
        >
          {r.name}
        </button>
      ))}
    </div>
  );
  const choose = (k: OldChairPlan['kind']) => {
    setKind(k);
    setError(null);
  };
  return (
    <>
      <ModalBody className="space-y-2">
        <p className="text-sm text-navy-700">
          <span className="ltr-nums">{old.assetCode}</span>
          {old.modelName ? ` · ${old.modelName} · ${old.seatSizeLabel ?? ''}` : ''}
        </p>
        <div className="space-y-2" role="group" aria-label={`מה לעשות עם ${old.assetCode}`}>
          <BigChoice testId="storage" selected={kind === 'storage'} icon={<Warehouse className="size-6" />} title="החזרה למחסן" text="הכיסא יחזור למחסן ויהיה פנוי." onClick={() => choose('storage')} />
          {kind === 'storage' ? rooms$('לאיזה מחסן הכיסא חוזר?') : null}
          <BigChoice testId="repair" selected={kind === 'repair'} icon={<Wrench className="size-6" />} title="שליחה לתיקון" text='יסומן "בתיקון" וייפתח טופס התחזוקה.' onClick={() => choose('repair')} />
          {kind === 'repair' ? rooms$('באיזה מחסן הכיסא יחכה לתיקון?') : null}
          <BigChoice
            testId="patient"
            selected={kind === 'patient'}
            icon={<UserRound className="size-6" />}
            title="שיוך למטופל/ת אחר/ת"
            text="הכיסא יעבור למטופל/ת שאין לו/ה כיסא."
            onClick={() => choose('patient')}
          />
        </div>
        {kind === 'patient' ? <ReceiverChoice p0={p0} state={state} value={receiver} onChange={setReceiver} error={false} /> : null}
        {/* "מה יקרה:" – only when P0 alone changes (the old chair to storage / repair). */}
        {plan && here && chosen && plan.kind !== 'patient' ? (
          <div className="rounded-xl bg-navy-50 p-3 text-navy-950" data-flow-summary>
            <p className="font-semibold">מה יקרה:</p>
            <p>
              {p0.displayName} יקבל/תקבל את <span className="ltr-nums font-semibold">{chosen.assetCode}</span>.
            </p>
            <p>
              <span className="ltr-nums">{old.assetCode}</span> {plan.kind === 'repair' ? `יישלח לתיקון (ימתין ב${plan.storageName}).` : `יחזור ל${plan.storageName}.`}
            </p>
          </div>
        ) : null}
        <DialogAlert message={error} />
      </ModalBody>
      <Footer onBack={onBack}>
        {here ? (
          <button
            type="button"
            className={buttonClass('primary', 'min-h-12')}
            disabled={!plan || saving}
            onClick={() => plan && onSave(plan, setError)}
            data-flow-save
          >
            {saving ? 'שומרים…' : 'שמירה'}
          </button>
        ) : (
          <button type="button" className={buttonClass('primary', 'min-h-12')} disabled={!plan} onClick={() => plan && onNext(plan)} data-flow-next>
            הבא
          </button>
        )}
      </Footer>
    </>
  );
}

/** "שיוך למטופל/ת אחר/ת": patients without a chair – those waiting for such a chair first. */
function ReceiverChoice({ p0, state, value, onChange, error }: { p0: FlowPatient; state: State; value: FlowPatient | null; onChange: (p: FlowPatient) => void; error: boolean }) {
  const old = p0.currentChair!;
  const [q, setQ] = useState<string | undefined>(undefined);
  const patients = usePatients({ q, status: 'active' });
  const inFlow = new Set([p0.id, ...state.links.map((l) => l.patient.id), ...state.links.map((l) => l.chair.holder?.id ?? '')]);
  const oldChair = { modelName: old.modelName ?? '', seatSizeLabel: old.seatSizeLabel ?? '' };
  const candidates = (patients.data ?? []).filter((p) => !p.currentChair && !p.temporaryChair && !inFlow.has(p.id));
  const score = (p: (typeof candidates)[number]) => {
    const suits = fitsTarget(oldChair, targetFor({ fit: p.fit, activeRequest: p.activeRequest }));
    return (p.waitingSince && suits ? 0 : p.waitingSince ? 1 : suits ? 2 : 3) as number;
  };
  const sorted = [...candidates].sort((a, b) => score(a) - score(b));
  return (
    <fieldset className="space-y-2" data-flow-receivers data-invalid={error ? 'true' : undefined}>
      <legend className="mb-1 font-medium text-navy-900">למי לשייך את {old.assetCode}?</legend>
      <SearchField label="חיפוש מטופל/ת" placeholder="חיפוש לפי שם" value={q} onChange={setQ} />
      {error ? <p className="font-medium text-red-700">יש לבחור מטופל/ת</p> : null}
      {patients.isPending ? (
        <LoadingState label="טוען מטופלים…" />
      ) : sorted.length === 0 ? (
        <p className="rounded-lg bg-navy-50 p-3 text-navy-800">אין מטופלים בלי כיסא.</p>
      ) : (
        <ul role="radiogroup" aria-label={`למי לשייך את ${old.assetCode}`} className="space-y-2">
          {sorted.slice(0, 50).map((p) => {
            const selected = value?.id === p.id;
            const s = score(p);
            return (
              <li key={p.id} role="none">
                <button
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChange({ id: p.id, displayName: p.displayName, departmentName: p.departmentName, currentChair: null })}
                  data-flow-receiver={p.displayName}
                  className={`flex min-h-12 w-full items-center gap-3 rounded-xl border-2 px-4 py-2 text-start ${selected ? 'border-teal-700 bg-teal-50' : 'border-navy-100 bg-white hover:border-navy-300'}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold text-navy-950">{p.displayName}</span>
                    <span className="block text-sm text-navy-600">מחלקת {p.departmentName}</span>
                  </span>
                  {s <= 1 ? <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-sm font-medium text-amber-950 ring-1 ring-amber-300 ring-inset">מחכה לכיסא</span> : null}
                  {s === 0 || s === 2 ? <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-sm font-medium text-teal-900 ring-1 ring-teal-300 ring-inset">מתאים</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </fieldset>
  );
}

// ---------- The last step: check before saving ----------

function ReviewStep({ p0, state, onBack, saving, onSave }: { p0: FlowPatient; state: State; onBack: () => void; saving: boolean; onSave: (onError: (message: string) => void) => void }) {
  const [error, setError] = useState<string | null>(null);
  const { rows, labels } = reviewOf(p0, state.links, state.oldPlan);
  // The open request is mentioned (with a mild warning when the chair differs) – never marked "התקבל".
  const activeRequest = usePatientActiveRequest(p0.id);
  return (
    <>
      <ModalBody className="space-y-3">
        <ul className="space-y-2" data-flow-review>
          {rows.map((r) => (
            <li key={r.key} className="rounded-xl border border-navy-100 bg-white p-3" data-flow-review-row={r.who}>
              <p className="font-bold text-navy-950">{r.who}</p>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {r.before ? (
                  <>
                    <del className="text-navy-500" data-flow-before>
                      <bdi dir="rtl">{r.before}</bdi>
                    </del>
                    <span aria-hidden="true" className="text-navy-500">
                      ←
                    </span>
                    <span className="sr-only">יהיה עכשיו:</span>
                  </>
                ) : null}
                <strong className={r.afterKind === 'none' ? 'text-amber-900' : 'text-teal-800'} data-flow-after>
                  <bdi dir="rtl">{r.after}</bdi>
                </strong>
              </p>
            </li>
          ))}
        </ul>
        {activeRequest.data && state.links[0] ? <RequestQuestion request={activeRequest.data} chair={state.links[0].chair} /> : null}
        {labels.length ? (
          <div className="rounded-xl bg-amber-50 p-3 text-amber-950 ring-1 ring-amber-200" data-flow-labels>
            <p className="font-semibold">כרטיסי השם:</p>
            <ul className="list-disc ps-5">
              {labels.map((l) => (
                <li key={l}>{l}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <DialogAlert message={error} />
      </ModalBody>
      <Footer onBack={onBack}>
        <button type="button" className={buttonClass('primary', 'min-h-12')} disabled={saving} onClick={() => onSave(setError)} data-flow-save data-autofocus>
          {saving ? 'שומרים…' : 'שמירה'}
        </button>
      </Footer>
    </>
  );
}
