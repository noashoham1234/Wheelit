import { fitLabel } from '@galgalook/shared';
import { History, ClipboardList } from 'lucide-react';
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
import { formatDate } from '../../lib/format.ts';
import { AssignmentNotes } from '../assignments/history.tsx';
import { PresenceTag } from './PresenceTag.tsx';
import { WaitingTag } from '../assignments/WaitingTag.tsx';
import { NewLabelOffer } from './PatientDialog.tsx';
import { useCanOfferNameLabel } from '../assignments/useCanOfferNameLabel.ts';
import { ChairArea, PatientActions } from './PatientActions.tsx';

function Section({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className={`${cardClass} p-4 sm:p-6`}>
      <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-navy-950">
        {icon}
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * "דף מטופל/ת" (Phase 4a): the chair now, the chair history and the actions –
 * assign, return, replace, name label (computers). Works on phones too.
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

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-1">
          <Section title="ציוד נלווה">
            {p.accessories.length === 0 ? (
              <p className="text-navy-700">ללא</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5" data-patient-accessories>
                {p.accessories.map((a) => (
                  <li key={a.id} className="rounded-full bg-navy-50 px-2.5 py-0.5 text-sm ring-1 ring-navy-100">
                    {a.name}
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="מתאים ל…">
            <p className="text-navy-800" data-patient-fit-line>
              {fitLabel(p.fit) ?? 'לא נקבע'}
            </p>
          </Section>
          {/* 2026-12-22: the same chair area and list as the patient window. */}
          <Section title="הכיסא הנוכחי">
            <ChairArea p={p} open={setOpen} close={close} />
          </Section>
          <Section title="פעולות">
            <PatientActions p={p} open={setOpen} close={close} onMovedWithChair={setMoved} />
          </Section>
        </div>

        <div className="space-y-6 lg:col-span-2">
          {requests.data && requests.data.length > 0 ? (
            <Section title="בקשות לכיסא" icon={<ClipboardList aria-hidden="true" className="size-5 text-teal-700" />}>
              <ul className="-mx-4 divide-y divide-navy-100">
                {requests.data.map((r) => (
                  <RequestRow key={r.id} request={r} showPatient={false} />
                ))}
              </ul>
            </Section>
          ) : null}
          <Section title="היסטוריית כיסאות" icon={<History aria-hidden="true" className="size-5 text-teal-700" />}>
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
          </Section>
          <PatientPhysioHistory patientId={p.id} />
          <PatientViewsSection patientId={p.id} />
        </div>
      </div>

      {open}
      {moved && offerLabel ? <NewLabelOffer patient={moved} onClose={() => setMoved(null)} /> : null}
    </>
  );
}
