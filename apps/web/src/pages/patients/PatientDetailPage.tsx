import { fitLabel } from '@galgalook/shared';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useBackParent } from '../../app/BackButton.tsx';
import { PatientViewsSection } from './PatientViews.tsx';
import { OpenPhysioRequestTag, PatientPhysioHistory } from '../physio-requests/PhysioRequestParts.tsx';
import { usePatient } from '../../api/assignments.ts';
import { useCatalogs } from '../../api/hooks.ts';
import { ApiError } from '../../api/http.ts';
import { useChairRequests } from '../../api/chairRequests.ts';
import { RequestRow } from '../requests/RequestParts.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { PlaceDot } from '../../components/PlaceColor.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { cardClass } from '../../components/ui.ts';
import { Fold } from '../../components/Fold.tsx';
import { formatDate } from '../../lib/format.ts';
import { AssignmentNotes } from '../assignments/history.tsx';
import { PresenceTag } from './PresenceTag.tsx';
import { WaitingTag } from '../assignments/WaitingTag.tsx';
import { NewLabelOffer } from './PatientDialog.tsx';
import { useCanOfferNameLabel } from '../assignments/useCanOfferNameLabel.ts';
import { ChairArea, PatientActions } from './PatientActions.tsx';

/** A small card with a quiet title ("פרטים", "הכיסא"), like the patient window. */
function Card({ title, id, children, testId }: { title: string; id: string; children: ReactNode; testId?: string }) {
  return (
    <section className={`${cardClass} p-4 sm:p-5`} aria-labelledby={id} {...(testId ? { [testId]: '' } : {})}>
      <h2 id={id} className="mb-2 text-sm font-semibold text-navy-600">
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * "דף מטופל/ת" (Phase 4a; simplified 2026-12-23): under the name the department; ONE card "פרטים" (ציוד נלווה,
 * מתאים ל…) like the patient window, the card "הכיסא" (the same chair area) and the actions on the patient; the
 * histories ("היסטוריית כיסאות", "בקשות לכיסא" when any, "היסטוריית פניות", "מי צפה בדף" – the physio manager only)
 * are closed cards with their number. A computer: two columns (the histories on the left); a phone: one column.
 */
export function PatientDetailPage() {
  const { id } = useParams();
  const patient = usePatient(id, { page: true });
  // "חזרה" with nothing open before: the patient's department (no patients screen since 2026-12-02).
  useBackParent(patient.data ? `/locations/department/${patient.data.departmentId}` : null);
  const catalogs = useCatalogs();
  // The requests the user may see (a physiotherapist: their own).
  const requests = useChairRequests({ status: 'all', patientId: id });
  const offerLabel = useCanOfferNameLabel();
  // The open dialog keeps what it was opened with (the page refreshes after saving while it shows its last step).
  const [open, setOpen] = useState<ReactNode>(null);
  const [moved, setMoved] = useState<Parameters<typeof NewLabelOffer>[0]['patient'] | null>(null);
  const close = () => setOpen(null);

  // Back to the patient's department page (no patients screen since 2026-12-02).
  if (patient.isPending) return <><LoadingState label="טוען פרטי מטופל/ת…" /></>;
  if (patient.isError) {
    return (
      <>
        {patient.error instanceof ApiError && patient.error.status === 404 ? (
          <EmptyState title="המטופל/ת לא נמצא/ה" description='ייתכן שהקישור שגוי. אפשר לחפש מטופל/ת במסך "מחלקות".' />
        ) : (
          <ErrorState onRetry={() => void patient.refetch()} />
        )}
      </>
    );
  }

  const p = patient.data;
  const color = catalogs.data?.locations.find((l) => l.departmentId === p.departmentId)?.color;

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            <span>{p.displayName}</span>
            <PresenceTag presence={p.presence} />
            {p.waitingSince && !p.currentChair ? <WaitingTag /> : null}
            <OpenPhysioRequestTag patientId={p.id} />
          </span>
        }
        description={
          <span className="inline-flex items-center gap-1.5">
            {color ? <PlaceDot color={color} /> : null}
            מחלקת {p.departmentName}
          </span>
        }
      />

      <div className="grid max-w-5xl items-start gap-4 lg:grid-cols-2" data-patient-columns>
        <div className="space-y-3">
          <Card title="פרטים" id="patient-facts" testId="data-patient-details">
            <dl className="divide-y divide-navy-100">
              <div className="grid grid-cols-[6.5rem_1fr] items-start gap-2 py-1.5">
                <dt className="font-medium text-navy-700">ציוד נלווה</dt>
                <dd className="text-navy-950">
                  {p.accessories.length === 0 ? (
                    'ללא'
                  ) : (
                    <ul className="flex flex-wrap gap-1.5" data-patient-accessories>
                      {p.accessories.map((a) => (
                        <li key={a.id} className="rounded-full bg-navy-50 px-2.5 py-0.5 text-sm ring-1 ring-navy-100">
                          {a.name}
                        </li>
                      ))}
                    </ul>
                  )}
                </dd>
              </div>
              <div className="grid grid-cols-[6.5rem_1fr] items-start gap-2 py-1.5">
                <dt className="font-medium text-navy-700">מתאים ל…</dt>
                <dd className="text-navy-950" data-patient-fit-line>
                  {fitLabel(p.fit) ?? 'לא נקבע'}
                </dd>
              </div>
            </dl>
          </Card>
          {/* 2026-12-22: the same chair area and list as the patient window. */}
          <Card title="הכיסא" id="patient-chair">
            <ChairArea p={p} open={setOpen} close={close} />
          </Card>
          <section className={`${cardClass} p-2 sm:p-3`} aria-label="פעולות">
            <PatientActions p={p} open={setOpen} close={close} onMovedWithChair={setMoved} />
          </section>
        </div>

        <div className="space-y-3" data-patient-folds>
          <Fold title="היסטוריית כיסאות" count={p.assignments.length} testId="data-chair-history-fold">
            {p.assignments.length === 0 ? (
              <p className="text-navy-600">למטופל/ת לא היה כיסא עד עכשיו.</p>
            ) : (
              <ul className="divide-y divide-navy-100">
                {p.assignments.map((a) => (
                  <li key={a.id} className="py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Link to={`/wheelchairs/${a.wheelchairId}`} className="font-medium text-navy-900 underline underline-offset-2 hover:text-teal-700">
                        <span className="ltr-nums">{a.assetCode}</span> · {a.modelName} · <span className="ltr-nums">{a.seatSizeLabel}</span>
                      </Link>
                      <p className="text-sm text-navy-700">
                        <span className="ltr-nums">{formatDate(a.startedAt)}</span>
                        {' – '}
                        {a.endedAt ? <span className="ltr-nums">{formatDate(a.endedAt)}</span> : <strong>עכשיו</strong>}
                      </p>
                    </div>
                    <AssignmentNotes item={a} />
                  </li>
                ))}
              </ul>
            )}
          </Fold>
          {requests.data && requests.data.length > 0 ? (
            <Fold title="בקשות לכיסא" count={requests.data.length} testId="data-patient-requests">
              <ul className="-mx-4 divide-y divide-navy-100 sm:-mx-5">
                {requests.data.map((r) => (
                  <RequestRow key={r.id} request={r} showPatient={false} />
                ))}
              </ul>
            </Fold>
          ) : null}
          <PatientPhysioHistory patientId={p.id} />
          <PatientViewsSection patientId={p.id} />
        </div>
      </div>

      {open}
      {moved && offerLabel ? <NewLabelOffer patient={moved} onClose={() => setMoved(null)} /> : null}
    </>
  );
}
