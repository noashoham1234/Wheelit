import type { PatientListItem } from '@galgalook/shared';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { usePatients } from '../../../api/patients.ts';
import { Modal, ModalBody, ModalFooter } from '../../../components/Modal.tsx';
import { SearchField } from '../../../components/SearchField.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { buttonClass } from '../../../components/ui.ts';
import { focusFirstError } from '../../../lib/focusError.ts';
import { WaitingTag } from '../WaitingTag.tsx';
import { AssignFlow } from './AssignFlow.tsx';
import { flowPatientOf, rankPatientsForChair, type FlowChair, type FlowPatient } from './flowLogic.ts';
import { useIsPhone } from '../../../lib/device.ts';

/**
 * "One door" (2026-12-09), chair first – "למי לשייך את WC-31?": from the chair page ("שיוך למטופל/ת")
 * or a scan on a department page. The patients the chair suits come first (the given department
 * first); choosing one opens the same flow (`AssignFlow`) with the chair already chosen.
 */
export function ChairToPatient({ chair, departmentId, onClose }: { chair: FlowChair; departmentId?: string; onClose: () => void }) {
  // A computer: the window is as tall as its content (2026-12-22); a phone: a steady sheet.
  const phone = useIsPhone();
  const [q, setQ] = useState<string | undefined>(undefined);
  const [chosen, setChosen] = useState<PatientListItem | null>(null);
  const [tried, setTried] = useState(false);
  const [go, setGo] = useState<FlowPatient | null>(null);
  const patients = usePatients({ q, status: 'active' });

  if (go) return <AssignFlow patient={go} initialChair={chair} onClose={onClose} />;

  const ranked = rankPatientsForChair(chair, patients.data ?? [], departmentId);
  // After the review (2026-12-09): just "הבא".
  const nextLabel = 'הבא';

  const option = (p: PatientListItem, fits: boolean) => {
    const selected = chosen?.id === p.id;
    return (
      <li key={p.id} role="none">
        <button
          type="button"
          role="radio"
          aria-checked={selected}
          onClick={() => setChosen(p)}
          data-flow-patient={p.displayName}
          className={`flex min-h-16 w-full items-start gap-3 rounded-xl border-2 px-4 py-3 text-start ${
            selected ? 'border-teal-700 bg-teal-50' : 'border-navy-100 bg-white hover:border-navy-300'
          }`}
        >
          <span
            aria-hidden="true"
            className={`mt-1 flex size-6 shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-teal-700 bg-teal-700 text-white' : 'border-navy-300'}`}
          >
            {selected ? <Check className="size-4" /> : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-bold text-navy-950">{p.displayName}</span>
            <span className="block text-navy-700">מחלקת {p.departmentName}</span>
            <span className="block text-sm text-navy-600">
              {p.currentChair ? (
                <>
                  יש כיסא: <span className="ltr-nums">{p.currentChair.assetCode}</span> · {p.currentChair.modelName}{' '}
                  <span className="ltr-nums">{p.currentChair.seatSizeLabel}</span>
                </>
              ) : (
                'אין כיסא'
              )}
            </span>
            {p.waitingSince ? (
              <span className="mt-1 block">
                <WaitingTag />
              </span>
            ) : null}
          </span>
          {fits ? (
            <span data-flow-badge="fits" className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-sm font-semibold text-emerald-950 ring-1 ring-emerald-300 ring-inset">
              מתאים
            </span>
          ) : null}
        </button>
      </li>
    );
  };

  const group = (title: string, list: PatientListItem[], fits: boolean) =>
    list.length === 0 ? null : (
      <section className="space-y-2" aria-label={title}>
        <h4 className="font-bold text-navy-900">{title}</h4>
        <ul role="radiogroup" aria-label={title} className="space-y-2">
          {list.map((p) => option(p, fits))}
        </ul>
      </section>
    );

  return (
    <Modal open onClose={onClose} title={`למי לשייך את ${chair.assetCode}?`} placement="panel" fixedHeight={phone}>
      <ModalBody className="space-y-4">
        <p className="rounded-xl bg-navy-50 px-4 py-3 text-navy-900" data-flow-chair-summary>
          <span className="ltr-nums font-bold">{chair.assetCode}</span> · {chair.modelName} <span className="ltr-nums">{chair.seatSizeLabel}</span>
          <span className="block text-sm text-navy-700">{chair.where}</span>
        </p>
        <SearchField label="חיפוש מטופל/ת" placeholder="חיפוש לפי שם" value={q} onChange={setQ} />
        {tried && !chosen ? (
          <p role="alert" data-invalid="true" tabIndex={-1} className="font-medium text-red-700">
            יש לבחור מטופל/ת
          </p>
        ) : null}
        {patients.isPending || !patients.isFetchedAfterMount ? (
          <LoadingState label="טוען מטופלים…" />
        ) : patients.isError ? (
          <ErrorState onRetry={() => void patients.refetch()} />
        ) : ranked.fits.length + ranked.others.length + ranked.withChair.length === 0 ? (
          <EmptyState title="לא נמצאו מטופלים" description="נסו לשנות את החיפוש." />
        ) : (
          <>
            {group('מתאימים לכיסא', ranked.fits, true)}
            {group(ranked.fits.length ? 'עוד מטופלים בלי כיסא' : 'מטופלים בלי כיסא', ranked.others, false)}
            {ranked.withChair.length ? (
              <details data-flow-folded="with-chair" className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center rounded-xl border-2 border-dashed border-navy-200 px-4 font-medium text-navy-900 hover:bg-navy-50">
                  מטופלים שכבר יש להם כיסא (החלפה)
                </summary>
                <div className="mt-2">{group('מטופלים עם כיסא', ranked.withChair, false)}</div>
              </details>
            ) : null}
          </>
        )}
      </ModalBody>
      <ModalFooter>
        <button type="button" className={buttonClass('secondary')} onClick={onClose}>
          ביטול
        </button>
        <button
          type="button"
          className={`${buttonClass('primary')} min-h-12`}
          data-flow-next
          onClick={() => {
            if (!chosen) {
              setTried(true);
              focusFirstError();
              return;
            }
            setGo(flowPatientOf(chosen));
          }}
        >
          {nextLabel}
        </button>
      </ModalFooter>
    </Modal>
  );
}
