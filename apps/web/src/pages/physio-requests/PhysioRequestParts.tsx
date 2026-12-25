import {
  PHYSIO_REQUEST_LIMITS,
  PHYSIO_REQUEST_MESSAGES,
  PHYSIO_REQUEST_SOURCE_LABELS,
  PHYSIO_REQUEST_SOURCES,
  PHYSIO_REQUEST_STATUS_LABELS,
  sortPatients,
  waitingText,
  type PatientListItem,
  type PhysioRequestSource,
  type PhysioRequestStatus,
  type PhysioRequestView,
} from '@galgalook/shared';
import { Check, Clock, Hand, MessageSquareText, Send, Users } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../api/http.ts';
import { usePatients } from '../../api/patients.ts';
import { useCatalogs } from '../../api/hooks.ts';
import { useIsPhone } from '../../lib/device.ts';
import { useChangePhysioRequest, usePhysioRequest, usePhysioRequests, useSendPhysioRequest } from '../../api/physioRequests.ts';
import { useCan } from '../../auth/useCan.ts';
import { Field } from '../../components/Field.tsx';
import { Fold } from '../../components/Fold.tsx';
import { Modal, ModalBody, ModalFooter, modalFormClass } from '../../components/Modal.tsx';
import { SearchField } from '../../components/SearchField.tsx';
import { LoadingState } from '../../components/States.tsx';
import { useToast } from '../../components/toast-context.ts';
import { buttonClass, inputClass } from '../../components/ui.ts';
import { focusFirstError } from '../../lib/focusError.ts';
import { formatDate, formatDateTime } from '../../lib/format.ts';
import { Progress } from '../assignments/flow/Progress.tsx';
import { PresenceTag } from '../patients/PresenceTag.tsx';
import { PhysioStatusTag } from './PhysioStatusTag.tsx';

export { PhysioStatusTag };

/** A request waiting more than this many days is marked in orange. */
const LATE_DAYS = 3;

/** "מחכה 3 ימים" – orange after LATE_DAYS. */
export function WaitingTime({ request }: { request: PhysioRequestView }) {
  if (request.status === 'done') return null;
  const late = Date.now() - new Date(request.createdAt).getTime() > LATE_DAYS * 86_400_000;
  return (
    <span className={`inline-flex items-center gap-1 text-sm font-medium ${late ? 'text-orange-800' : 'text-navy-700'}`} data-waiting-time={late ? 'late' : 'ok'}>
      <Clock aria-hidden="true" className="size-4" />
      {waitingText(request.createdAt)}
    </span>
  );
}

/** One request: patient, step, who asked, the text, who sent it, and the buttons for physiotherapy. */
export function PhysioRequestRow({
  request,
  showPatient = true,
  highlight = false,
  onOpen,
}: {
  request: PhysioRequestView;
  showPatient?: boolean;
  highlight?: boolean;
  /** "כל השלבים" – opens the request window (the requests screen). */
  onOpen?: () => void;
}) {
  const r = request;
  return (
    <li className={`space-y-2 px-4 py-4 sm:px-6 ${highlight ? 'bg-teal-50' : ''}`} data-physio-request={r.number} data-highlight={highlight ? '' : undefined}>
      <div className="flex flex-wrap items-center gap-2">
        <PhysioStatusTag status={r.status} />
        {showPatient ? (
          <Link to={`/patients/${r.patient.id}`} className="text-lg font-bold text-navy-950 underline-offset-2 hover:underline">
            {r.patient.displayName}
          </Link>
        ) : null}
        {showPatient ? <span className="text-navy-700">· מחלקת {r.patient.departmentName}</span> : null}
        {showPatient ? <PresenceTag presence={r.patient.presence} /> : null}
        <WaitingTime request={r} />
      </div>
      <p className="flex items-center gap-1.5 text-sm text-navy-700">
        <Users aria-hidden="true" className="size-4" />
        פנה/תה: {PHYSIO_REQUEST_SOURCE_LABELS[r.source]}
      </p>
      <p className="whitespace-pre-line text-navy-900" data-physio-content>
        {r.content}
      </p>
      <p className="text-sm text-navy-600" data-physio-sent-by>
        נשלח על ידי {r.createdBy.fullName} · <span className="ltr-nums">{formatDate(r.createdAt)}</span>
        {r.takenBy && r.status !== 'done' ? ` · בטיפול: ${r.takenBy}` : ''}
        {onOpen ? (
          <>
            {' · '}
            <button type="button" className="min-h-11 font-medium text-teal-800 underline underline-offset-2" onClick={onOpen} data-physio-open>
              כל השלבים
            </button>
          </>
        ) : null}
      </p>
      {r.status === 'done' ? (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-950" data-physio-done>
          טופל על ידי {r.doneBy} · <span className="ltr-nums">{formatDate(r.doneAt!)}</span>
          {r.doneNote ? <span className="mt-1 block whitespace-pre-line text-navy-900">{r.doneNote}</span> : null}
        </p>
      ) : null}
      <StepButtons request={r} />
    </li>
  );
}

/** "קיבלתי – בטיפול" / "טופל" for physiotherapy, while the request is not handled yet. */
function StepButtons({ request: r }: { request: PhysioRequestView }) {
  const canHandle = useCan('physioRequests.handle');
  const change = useChangePhysioRequest();
  const toast = useToast();
  const [finishing, setFinishing] = useState(false);
  // mutateAsync: the row may leave the list (refreshed) before the answer – the message must still come.
  const take = async () => {
    try {
      await change.mutateAsync({ id: r.id, status: 'in_progress' });
      toast.show('סומן "בטיפול".', 'success');
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : 'הפעולה נכשלה. נסו שוב.', 'error');
    }
  };
  return (
    <>
      {canHandle && r.status !== 'done' ? (
        <div className="flex flex-wrap gap-2 pt-1">
          {r.status === 'requested' ? (
            <button type="button" className={buttonClass('primary', 'min-h-12')} disabled={change.isPending} onClick={() => void take()} data-physio-take>
              <Hand aria-hidden="true" className="size-5" />
              קיבלתי – בטיפול
            </button>
          ) : null}
          <button
            type="button"
            className={buttonClass(r.status === 'requested' ? 'secondary' : 'primary', 'min-h-12')}
            onClick={() => setFinishing(true)}
            data-physio-finish
          >
            <Check aria-hidden="true" className="size-5" />
            טופל
          </button>
        </div>
      ) : null}
      {finishing ? <DoneDialog request={r} onClose={() => setFinishing(false)} /> : null}
    </>
  );
}

/**
 * "חלון הפנייה" (2026-12-15): the request with every step and its date – from "כל השלבים" in the list
 * and from the bell. Physiotherapy can move it on from here too.
 */
export function PhysioRequestWindow({ requestId, onClose }: { requestId: string; onClose: () => void }) {
  const request = usePhysioRequest(requestId);
  const r = request.data;
  const steps: Array<{ status: PhysioRequestStatus; label: string; at: string | null; by: string | null; note?: string | null }> = r
    ? [
        { status: 'requested', label: 'נשלחה', at: r.createdAt, by: r.createdBy.fullName },
        { status: 'in_progress', label: 'בטיפול', at: r.takenAt, by: r.takenBy },
        { status: 'done', label: 'טופל', at: r.doneAt, by: r.doneBy, note: r.doneNote },
      ]
    : [];
  return (
    <Modal open onClose={onClose} title={r ? `פנייה ${r.number} – ${r.patient.displayName}` : 'פנייה'} titleAttributes={{ 'data-physio-window': '' }}>
      <ModalBody className="space-y-4 pt-2">
        {request.isPending ? (
          <LoadingState label="טוען…" />
        ) : !r ? (
          <p className="text-navy-700">{request.error instanceof ApiError ? request.error.message : PHYSIO_REQUEST_MESSAGES.notFound}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <PhysioStatusTag status={r.status} />
              <Link to={`/patients/${r.patient.id}`} className="font-bold text-navy-950 underline-offset-2 hover:underline">
                {r.patient.displayName}
              </Link>
              <span className="text-navy-700">· מחלקת {r.patient.departmentName}</span>
              <PresenceTag presence={r.patient.presence} />
            </div>
            <p className="flex items-center gap-1.5 text-sm text-navy-700">
              <Users aria-hidden="true" className="size-4" />
              פנה/תה: {PHYSIO_REQUEST_SOURCE_LABELS[r.source]}
            </p>
            <p className="whitespace-pre-line rounded-lg bg-navy-50 px-3 py-2 text-navy-900">{r.content}</p>
            <div>
              <h3 className="mb-2 font-bold text-navy-950">שלבים</h3>
              <ol className="space-y-3" data-physio-steps>
                {steps.map((s) => (
                  <li key={s.status} className="flex gap-3" data-physio-step={s.status} data-reached={s.at ? 'yes' : 'no'}>
                    <span className={`mt-1.5 size-3 shrink-0 rounded-full ${s.at ? STEP_DOT[s.status] : 'border-2 border-navy-300 bg-white'}`} aria-hidden="true" />
                    <div className="min-w-0">
                      <p className={s.at ? 'font-semibold text-navy-950' : 'text-navy-600'}>
                        {s.label}
                        {s.at ? null : <span className="font-normal"> – עוד לא</span>}
                      </p>
                      {s.at ? (
                        <p className="text-sm text-navy-700">
                          <span className="ltr-nums">{formatDateTime(s.at)}</span>
                          {s.by ? ` · ${s.by}` : ''}
                        </p>
                      ) : null}
                      {s.note ? <p className="mt-1 whitespace-pre-line text-sm text-navy-900">{s.note}</p> : null}
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <StepButtons request={r} />
          </>
        )}
      </ModalBody>
      <ModalFooter>
        <button type="button" className={buttonClass('secondary')} onClick={onClose}>
          סגירה
        </button>
      </ModalFooter>
    </Modal>
  );
}

const STEP_DOT: Record<PhysioRequestStatus, string> = { requested: 'bg-amber-500', in_progress: 'bg-sky-600', done: 'bg-emerald-600' };

/** "טופל" with a short note on what was done (optional). */
function DoneDialog({ request, onClose }: { request: PhysioRequestView; onClose: () => void }) {
  const change = useChangePhysioRequest();
  const toast = useToast();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  // mutateAsync: once "טופל" the row leaves the open list and this dialog with it – the message still comes.
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await change.mutateAsync({ id: request.id, status: 'done', note });
      toast.show('סומן "טופל".', 'success');
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'השמירה נכשלה. נסו שוב.');
    }
  };
  return (
    <Modal open onClose={onClose} title={`טופל – ${request.patient.displayName}`}>
      <form onSubmit={(e) => void submit(e)} noValidate className={modalFormClass}>
        <ModalBody className="space-y-4 pt-2">
          <Field label="מה נעשה? (רשות)" error={error ?? undefined}>
            {(p) => (
              <textarea
                {...p}
                rows={3}
                maxLength={PHYSIO_REQUEST_LIMITS.noteMax}
                className={inputClass}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                data-physio-note
              />
            )}
          </Field>
        </ModalBody>
        <ModalFooter>
          <button type="button" className={buttonClass('secondary')} onClick={onClose}>
            ביטול
          </button>
          <button type="submit" className={buttonClass('primary', 'min-h-12')} disabled={change.isPending} data-physio-done-save>
            <Check aria-hidden="true" className="size-5" />
            טופל
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/**
 * Step 1 – "לאיזה מטופל/ת?" (group 8, 2026-12-25): one search field without a visible title ("חיפוש לפי שם פרטי או שם משפחה",
 * the label for screen readers), the departments as buttons ("כל המחלקות" first, the app's style; a phone: one row that
 * scrolls sideways) and the list AT ONCE, in compact rows like "בקשה לכיסא": "[name] · [department]" and, small and grey, the
 * chair or "אין כיסא". The search and the departments narrow it; a chosen row is light turquoise. A long list scrolls inside
 * the window. Exactly one match for a full name (two words or more) is chosen by itself.
 */
function PatientStep({ chosen, onChosen }: { chosen: PatientListItem | null; onChosen: (p: PatientListItem | null) => void }) {
  const phone = useIsPhone();
  const catalogs = useCatalogs();
  const [q, setQ] = useState<string | undefined>(undefined);
  const [departmentId, setDepartmentId] = useState('');
  const patients = usePatients({ q, departmentId: departmentId || undefined, status: 'all' });
  const list = sortPatients(patients.data ?? [], 'name');
  const settled = patients.isFetchedAfterMount && !patients.isFetching;
  // Nothing in the window moves while searching (user, 2026-12-14 – again 2026-12-25): the list box's height is fixed once,
  // when the FULL list is first shown (as tall as the rows, up to the window's maximum height); typing or a department only
  // shortens the list inside it.
  const listRef = useRef<HTMLDivElement>(null);
  const [listHeight, setListHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (listHeight !== null || !patients.data || !listRef.current) return;
    setListHeight(listRef.current.getBoundingClientRect().height);
  }, [listHeight, patients.data]);
  // A full name with exactly one match: chosen by itself.
  useEffect(() => {
    if (settled && list.length === 1 && (q ?? '').split(/\s+/).filter(Boolean).length >= 2 && chosen?.id !== list[0]!.id) onChosen(list[0]!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, patients.data]);
  const departments = catalogs.data?.departments ?? [];
  const chip = (id: string, name: string) => (
    <button
      key={id || 'all'}
      type="button"
      aria-pressed={departmentId === id}
      onClick={() => setDepartmentId(id)}
      className={`min-h-10 shrink-0 rounded-full border px-4 whitespace-nowrap ${departmentId === id ? 'border-teal-600 bg-teal-50 font-semibold text-teal-900' : 'border-navy-200 bg-white text-navy-800 hover:bg-navy-50'}`}
    >
      {name}
    </button>
  );
  let inside: ReactNode;
  if (patients.isPending) inside = <LoadingState label="טוען מטופלים…" />;
  else if (list.length === 0) inside = <p className="p-4 font-medium text-amber-900" data-physio-patient-none>{q ? 'לא נמצא/ה מטופל/ת בשם הזה' : 'אין מטופלים במחלקה'}</p>;
  else
    inside = (
      <ul role="radiogroup" aria-label="מטופלים" className="divide-y divide-navy-100">
        {list.map((p) => {
          const on = chosen?.id === p.id;
          const chair = p.currentChair;
          return (
            <li key={p.id} role="none">
              <button
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChosen(p)}
                className={`flex min-h-12 w-full items-center gap-3 px-3 py-2 text-start ${on ? 'bg-teal-50' : 'bg-white hover:bg-navy-50/60'}`}
                data-physio-patient-option={p.displayName}
              >
                <span aria-hidden="true" className={`size-5 shrink-0 rounded-full border-2 ${on ? 'border-[6px] border-teal-700' : 'border-navy-300'}`} />
                <span className="min-w-0 flex-1 leading-snug">
                  <span className="block text-navy-950" data-patient-line>
                    <span className="font-bold">{p.displayName}</span> · {p.departmentName}
                  </span>
                  <span className="block text-sm text-navy-600" data-patient-facts>
                    {chair ? (
                      <>
                        <span className="ltr-nums">{chair.assetCode}</span> · {chair.modelName} ·{' '}
                        <span className="ltr-nums whitespace-nowrap">{chair.seatSizeLabel}</span>
                      </>
                    ) : (
                      'אין כיסא'
                    )}
                  </span>
                </span>
                {/* The presence tag at the end of the row (like the app's other lists), so line 1 stays short. */}
                <span className="shrink-0">
                  <PresenceTag presence={p.presence} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <SearchField
        label="חיפוש לפי שם פרטי או שם משפחה"
        hideLabel
        placeholder="חיפוש לפי שם פרטי או שם משפחה"
        value={q}
        onChange={setQ}
        className="flex shrink-0 flex-col"
      />
      <div role="group" aria-label="מחלקה" data-physio-departments className={`flex shrink-0 gap-2 ${phone ? '-mx-1 flex-nowrap overflow-x-auto px-1 pb-1' : 'flex-wrap'}`}>
        {chip('', 'כל המחלקות')}
        {departments.map((d) => chip(d.id, d.name))}
      </div>
      {/* As tall as the full list when it opens (a long list scrolls inside); then that height stays. */}
      <div
        ref={listRef}
        className={`overflow-y-auto overscroll-contain rounded-xl border border-navy-100 bg-white ${listHeight === null ? 'min-h-0 flex-1' : 'flex-none'}`}
        style={listHeight === null ? undefined : { height: listHeight }}
        aria-live="polite"
        data-physio-patient-list
      >
        {inside}
      </div>
    </div>
  );
}

/**
 * "פנייה לפיזיותרפיה" (management), two steps like "בקשה לכיסא" (user, 2026-12-14): "לאיזה מטופל/ת?" →
 * "מי פנה ומה ביקשו?"; "שלב 1 מתוך 2" with a bar; the buttons stay at the bottom.
 */
export function SendPhysioRequestDialog({ onClose }: { onClose: () => void }) {
  const send = useSendPhysioRequest();
  const toast = useToast();
  const [step, setStep] = useState<1 | 2>(1);
  const [patient, setPatient] = useState<PatientListItem | null>(null);
  const [source, setSource] = useState<PhysioRequestSource | null>(null);
  const [content, setContent] = useState('');
  const [errors, setErrors] = useState<{ source?: string; content?: string; form?: string }>({});
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = {
      source: source ? undefined : PHYSIO_REQUEST_MESSAGES.sourceRequired,
      content: content.trim() ? undefined : PHYSIO_REQUEST_MESSAGES.contentRequired,
    };
    setErrors(next);
    if (next.source || next.content) {
      requestAnimationFrame(() => focusFirstError());
      return;
    }
    try {
      await send.mutateAsync({ patientId: patient!.id, source: source!, content });
      toast.show('הפנייה נשלחה.', 'success');
      onClose();
    } catch (err) {
      setErrors({ form: err instanceof ApiError ? err.message : 'השליחה נכשלה. נסו שוב.' });
    }
  };
  return (
    <Modal open onClose={onClose} title={step === 1 ? 'לאיזה מטופל/ת?' : 'מי פנה ומה ביקשו?'} size="lg" titleAttributes={{ 'data-physio-step': String(step) }}>
      <Progress label={`שלב ${step} מתוך 2`} value={step} total={2} />
      {step === 1 ? (
        <>
          {/* Not a ModalBody: only the list scrolls (the field and the departments stay); the window is as tall as its content. */}
          <div className="flex min-h-0 flex-1 flex-col pt-1">
            <PatientStep chosen={patient} onChosen={setPatient} />
          </div>
          <ModalFooter>
            <button type="button" className={buttonClass('secondary')} onClick={onClose}>
              ביטול
            </button>
            <button type="button" className={buttonClass('primary')} disabled={!patient} onClick={() => setStep(2)} data-physio-next>
              הבא
            </button>
          </ModalFooter>
        </>
      ) : (
        <form onSubmit={(e) => void submit(e)} noValidate className={modalFormClass}>
          <ModalBody className="space-y-5 pt-1">
            {/* "שינוי" a small button inside the summary line (group 8). */}
            <div className="flex items-center gap-2 rounded-xl bg-navy-50 px-3 py-2" data-physio-patient-found>
              <p className="min-w-0 flex-1 text-navy-950">
                פנייה עבור: <span className="font-bold">{patient!.displayName}</span> · {patient!.departmentName}
              </p>
              <button type="button" className={buttonClass('secondary', 'min-h-9! shrink-0 px-3! text-sm!')} onClick={() => setStep(1)} data-physio-change-patient>
                שינוי
              </button>
            </div>
            <fieldset data-invalid={errors.source ? 'true' : undefined} aria-invalid={errors.source ? true : undefined} tabIndex={-1}>
              <legend className="mb-2 font-medium text-navy-900">
                מי פנה <span aria-hidden="true" className="text-red-700">*</span>
              </legend>
              <div role="radiogroup" className="grid gap-2 sm:grid-cols-2" data-physio-source>
                {PHYSIO_REQUEST_SOURCES.map((s) => {
                  const on = source === s;
                  return (
                    <button
                      key={s}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setSource(s)}
                      // The app's choice style (group 8): chosen = turquoise frame + light turquoise, bold.
                      className={`flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 px-3 ${on ? 'border-teal-600 bg-teal-50 font-semibold text-teal-900' : 'border-navy-200 bg-white font-medium text-navy-900 hover:bg-navy-50'}`}
                    >
                      {PHYSIO_REQUEST_SOURCE_LABELS[s]}
                    </button>
                  );
                })}
              </div>
              {errors.source ? <p className="mt-1 font-medium text-red-700">{errors.source}</p> : null}
            </fieldset>
            <Field label="תוכן הבקשה" required error={errors.content}>
              {(p) => (
                <textarea
                  {...p}
                  rows={4}
                  maxLength={PHYSIO_REQUEST_LIMITS.contentMax}
                  className={inputClass}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  data-physio-content-field
                />
              )}
            </Field>
            {errors.form ? (
              <p role="alert" className="font-medium text-red-700">
                {errors.form}
              </p>
            ) : null}
          </ModalBody>
          <ModalFooter>
            <button type="button" className={buttonClass('secondary')} onClick={() => setStep(1)}>
              חזרה
            </button>
            <button type="submit" className={buttonClass('primary')} disabled={send.isPending} data-physio-send>
              <Send aria-hidden="true" className="size-5" />
              שליחה
            </button>
          </ModalFooter>
        </form>
      )}
    </Modal>
  );
}

/** "פנייה פתוחה" (patient window / page): the open request's step and who handles it. */
export function OpenPhysioRequestTag({ patientId }: { patientId: string }) {
  const requests = usePhysioRequests({ tab: 'all', patientId });
  const open = (requests.data ?? []).find((r) => r.status !== 'done');
  if (!open) return null;
  return (
    <Link
      to="/physio-requests"
      className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-950 ring-1 ring-amber-300"
      data-physio-open-tag
    >
      <MessageSquareText aria-hidden="true" className="size-4" />
      פנייה פתוחה · {PHYSIO_REQUEST_STATUS_LABELS[open.status]}
      {open.takenBy ? ` (${open.takenBy})` : ''}
    </Link>
  );
}

/** "היסטוריית פניות" of a patient: every request with its dates and steps. */
export function PatientPhysioHistory({ patientId, folded = false }: { patientId: string; folded?: boolean }) {
  const requests = usePhysioRequests({ tab: 'all', patientId });
  const list = requests.data ?? [];
  if (folded) {
    // In the patient window: only when there are any, closed until clicked.
    if (list.length === 0) return null;
    return (
      <details className="rounded-xl border border-navy-100 p-3" data-physio-history>
        <summary className="flex min-h-11 cursor-pointer items-center gap-2 font-bold text-navy-950">
          <MessageSquareText aria-hidden="true" className="size-5 text-teal-700" />
          היסטוריית פניות ({list.length})
        </summary>
        <ul className="-mx-3 divide-y divide-navy-100">
          {list.map((r) => (
            <PhysioRequestRow key={r.id} request={r} showPatient={false} />
          ))}
        </ul>
      </details>
    );
  }
  // The patient page (2026-12-23): a closed card with the number – "היסטוריית פניות (2)" / "(אין)".
  return (
    <Fold
      title="היסטוריית פניות"
      count={requests.isPending ? null : list.length}
      testId="data-physio-history"
    >
      {requests.isPending ? (
        <LoadingState label="טוען…" />
      ) : list.length === 0 ? (
        <p className="text-navy-600">אין פניות.</p>
      ) : (
        <ul className="-mx-4 divide-y divide-navy-100 sm:-mx-5">
          {list.map((r) => (
            <PhysioRequestRow key={r.id} request={r} showPatient={false} />
          ))}
        </ul>
      )}
    </Fold>
  );
}
