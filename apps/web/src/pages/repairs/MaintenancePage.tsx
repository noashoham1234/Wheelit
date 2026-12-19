import { daysOpen } from '@galgalook/shared';
import { CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router';
import { useOpenRepairs } from '../../api/repairs.ts';
import { useCan } from '../../auth/useCan.ts';
import { PageHeader } from '../../components/PageHeader.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { buttonClass, cardClass } from '../../components/ui.ts';
import { useBackFromRepair } from './useBackFromRepair.tsx';
import { repairDaysText } from './repairText.ts';
import { SCREENS } from '../../app/screens.ts';

/**
 * "תחזוקה" (4R-d: a simple list, also on phones): the chairs in repair now, the oldest first –
 * where each one is, its patient (repair does not end an assignment), how long and the note;
 * "חזר מתיקון" next to each (chairs.edit).
 */
export function MaintenancePage() {
  const repairs = useOpenRepairs();
  const canEdit = useCan('chairs.edit');
  const back = useBackFromRepair();

  return (
    <>
      <PageHeader title={SCREENS.maintenance.label} />
      <section className={cardClass} aria-label="כיסאות בתיקון">
        {repairs.isPending ? (
          <LoadingState label="טוען…" />
        ) : repairs.isError ? (
          <ErrorState onRetry={() => void repairs.refetch()} />
        ) : repairs.data.length === 0 ? (
          <EmptyState title="אין כיסאות בתיקון" />
        ) : (
          <ul className="divide-y divide-navy-100">
            {repairs.data.map((r) => (
              <li key={r.repairId} data-repair-row={r.assetCode} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-lg font-semibold text-navy-950">
                    <Link to={`/wheelchairs/${r.wheelchairId}`} className="hover:text-teal-700 hover:underline">
                      <span className="ltr-nums">{r.assetCode}</span>
                    </Link>
                    <span className="font-medium text-navy-800">
                      {' · '}
                      <span className="whitespace-nowrap">{r.modelName}</span> · <span className="ltr-nums whitespace-nowrap">{r.seatSizeLabel}</span>
                    </span>
                  </p>
                  <p className="text-navy-700">
                    {r.patientDisplayName ? <>{r.patientDisplayName} · </> : null}
                    {r.locationName ?? 'ללא מיקום'}
                    {' · '}
                    <strong className="whitespace-nowrap text-amber-800">{repairDaysText(daysOpen(r.openedAt))}</strong>
                  </p>
                  {r.faultNote ? <p className="text-navy-800">{r.faultNote}</p> : null}
                </div>
                {canEdit ? (
                  <button
                    type="button"
                    className={buttonClass('secondary', 'w-full sm:w-auto')}
                    disabled={back.pending}
                    onClick={() => void back.run({ id: r.wheelchairId, assetCode: r.assetCode })}
                  >
                    <CheckCircle2 aria-hidden="true" className="size-5" />
                    חזר מתיקון
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      {back.dialog}
    </>
  );
}
