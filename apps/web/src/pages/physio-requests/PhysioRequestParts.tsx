import {
  PHYSIO_REQUEST_LIMITS,
  PHYSIO_REQUEST_MESSAGES,
  PHYSIO_REQUEST_SOURCE_LABELS,
  PHYSIO_REQUEST_SOURCES,
  PHYSIO_REQUEST_STATUS_LABELS,
  waitingText,
  type PatientListItem,
  type PhysioRequestSource,
  type PhysioRequestStatus,
  type PhysioRequestView,
} from '@galgalook/shared';
import { Check, Clock, Hand, MessageSquareText, Send, Users } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ApiError } from '../../api/http.ts';
import { usePatients } from '../../api/patients.ts';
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
 * Step 1 – "לאיזה מטופל/ת?" (user, 2026-12-14): the name field and under it a list of a FIXED size that
 * scrolls inside – nothing in the window moves while the results change. Before typing: a short hint;
 * nothing found: a note. A tap marks the patient (turquoise frame + ✓); exactly one match for a full
 * name (two words or more) is marked by itself.
 */
function PatientStep({ chosen, onChosen }: { chosen: PatientListItem | null; onChosen: (p: PatientListItem | null) => void }) {
  const [q, setQ] = useState<string | undefined>(undefined);
  const search = q && q.length >= 2 ? q : undefined;
  const patients = usePatients({ q: search, status: 'all' });
  // While the next results load, the last ones stay (the list never jumps to empty and back).
  const [shown, setShown] = useState<PatientListItem[]>([]);
  useEffect(() => {
    if (!search) setShown([]);
    else if (patients.data && patients.isFetchedAfterMount) setShown(patients.data);
  }, [search, patients.data, patients.isFetchedAfterMount]);
  const settled = Boolean(search) && patients.isFetchedAfterMount && !patients.isFetching;
  // A full name with exactly one match: chosen by itself.
  useEffect(() => {
    if (settled && shown.length === 1 && (q ?? '').split(/\s+/).filter(Boolean).length >= 2 && chosen?.id !== shown[0]!.id) onChosen(shown[0]!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, shown]);
  let inside: ReactNode;
  if (!search) inside = <p className="p-4 text-navy-600" data-physio-patient-hint>הקלידו שם פרטי או שם משפחה</p>;
  else if (shown.length === 0 && settled) inside = <p className="p-4 font-medium text-amber-900" data-physio-patient-none>לא נמצא/ה מטופל/ת בשם הזה</p>;
  else if (shown.length === 0) inside = <p className="p-4 text-navy-600">מחפשים…</p>;
  else
    inside = (
      <ul role="radiogroup" aria-label="מטופלים" className="space-y-2 p-2">
        {shown.map((p) => {
          const on = chosen?.id === p.id;
          return (
            <li key={p.id} role="none">
              <button
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onChosen(p)}
                className={`flex min-h-12 w-full flex-wrap items-center gap-2 rounded-xl border-2 px-3 py-2 text-start ${on ? 'border-teal-700 bg-teal-50' : 'border-navy-100 bg-white hover:border-navy-300'}`}
                data-physio-patient-option={p.displayName}
              >
                <span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center rounded-full border-2 ${on ? 'border-teal-700 bg-teal-700 text-white' : 'border-navy-300'}`}>
                  {on ? <Check className="size-4" /> : null}
                </span>
                <span className="font-semibold text-navy-950">{p.displayName}</span>
                <span className="text-navy-700">· מחלקת {p.departmentName}</span>
                <PresenceTag presence={p.presence} />
              </button>
            </li>
          );
        })}
      </ul>
    );
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <SearchField label="שם המטופל/ת" placeholder="שם פרטי או שם משפחה" value={q} onChange={setQ} className="flex shrink-0 flex-col gap-1.5" />
      {/* A fixed place for the list: it scrolls inside; nothing around it moves. */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-xl border border-navy-100 bg-navy-50/40" aria-live="polite" data-physio-patient-list>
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
    <Modal open onClose={onClose} title={step === 1 ? 'לאיזה מטופל/ת?' : 'מי פנה ומה ביקשו?'} size="lg" fixedHeight titleAttributes={{ 'data-physio-step': String(step) }}>
      <Progress label={`שלב ${step} מתוך 2`} value={step} total={2} />
      {step === 1 ? (
        <>
          {/* Not a ModalBody: the list itself scrolls, in the space that is left (the field never moves). */}
          <div className="flex min-h-0 flex-1 flex-col pt-1">
            <PatientStep chosen={patient} onChosen={setPatient} />
          </div>
          <ModalFooter>
            <button type="button" className={buttonClass('secondary')} onClick={onClose}>
              ביטול
            </button>
            <button type="button" className={buttonClass('primary', 'min-h-12')} disabled={!patient} onClick={() => setStep(2)} data-physio-next>
              הבא
            </button>
          </ModalFooter>
        </>
      ) : (
        <form onSubmit={(e) => void submit(e)} noValidate className={modalFormClass}>
          <ModalBody className="space-y-5 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-navy-50 px-3 py-2" data-physio-patient-found>
              <p className="font-semibold text-navy-950">
                פנייה עבור: {patient!.displayName} · מחלקת {patient!.departmentName}
              </p>
              <button type="button" className={buttonClass('ghost', 'min-h-11')} onClick={() => setStep(1)} data-physio-change-patient>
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
                      className={`flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 px-3 font-medium ${on ? 'border-teal-700 bg-teal-50 text-teal-950' : 'border-navy-200 bg-white text-navy-900 hover:border-navy-300'}`}
                    >
                      {on ? <Check aria-hidden="true" className="size-5" /> : null}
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
                  rows={5}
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
            <button type="submit" className={buttonClass('primary', 'min-h-12')} disabled={send.isPending} data-physio-send>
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
