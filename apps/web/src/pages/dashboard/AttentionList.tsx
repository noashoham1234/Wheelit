import { REPAIR_OVERDUE_DAYS, type DashboardSummary } from '@galgalook/shared';
import { BellRing, ChevronLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useCan } from '../../auth/useCan.ts';
import { PlaceDot } from '../../components/PlaceColor.tsx';
import { cardClass } from '../../components/ui.ts';

interface Row {
  key: string;
  count: number;
  text: ReactNode;
  /** No link when the user may not open the screen. */
  to?: string;
}

/**
 * "מה דורש טיפול היום" (2026-12-07): one row per thing to handle – a big number, a short text and a
 * link. A row whose number is 0 is not shown. Orders are not here (the institution orders elsewhere).
 */
export function AttentionList({ data }: { data: DashboardSummary }) {
  const canManageRequests = useCan('requests.manage');
  const rows: Row[] = [
    ...data.waitingByDepartment.map((w) => ({
      key: `waiting-${w.departmentId}`,
      count: w.count,
      text: (
        <span className="inline-flex flex-wrap items-center gap-x-1.5">
          {w.count === 1 ? 'ממתין/ה לכיסא' : 'ממתינים לכיסא'} ·
          <span className="inline-flex items-center gap-1.5">
            <PlaceDot color={w.color} />
            מחלקת {w.name}
          </span>
        </span>
      ),
      to: `/locations/department/${w.departmentId}`,
    })),
    {
      key: 'overdue',
      count: data.repairs.overdue,
      text: (
        <>
          {data.repairs.overdue === 1 ? 'כיסא בתיקון' : 'כיסאות בתיקון'} יותר מ-{REPAIR_OVERDUE_DAYS} ימים
          {data.repairs.oldest ? (
            <span className="block text-sm text-navy-600">
              הוותיק ביותר: <span className="ltr-nums">{data.repairs.oldest.assetCode}</span> ({data.repairs.oldest.days} ימים)
            </span>
          ) : null}
        </>
      ),
      to: '/maintenance',
    },
    {
      key: 'urgent',
      count: data.urgentRequests,
      text: canManageRequests ? (data.urgentRequests === 1 ? 'בקשה דחופה לכיסא' : 'בקשות דחופות לכיסא') : 'בקשות דחופות שלך',
      to: canManageRequests ? '/requests' : undefined,
    },
    {
      key: 'left',
      count: data.leftPatientChairs,
      text: data.leftPatientChairs === 1 ? 'כיסא של מטופל/ת שעזב/ה – להחזיר למחסן' : 'כיסאות של מטופלים שעזבו – להחזיר למחסן',
      to: '/wheelchairs?left=1',
    },
  ].filter((r) => r.count > 0);

  return (
    <section className={`${cardClass} p-4 sm:p-6`} aria-labelledby="attention-title" data-attention>
      <h2 id="attention-title" className="flex items-center gap-2 text-lg font-bold text-navy-950">
        <BellRing aria-hidden="true" className="size-5 text-teal-700" />
        מה דורש טיפול היום
      </h2>
      {rows.length === 0 ? (
        <p className="mt-4 text-navy-600" data-attention-empty>
          אין כרגע דברים שדורשים טיפול.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-navy-100">
          {rows.map((r) => {
            const body = (
              <>
                <span className="w-14 shrink-0 text-center text-3xl font-bold text-navy-950 tabular-nums">{r.count}</span>
                <span className="min-w-0 flex-1 text-navy-800">{r.text}</span>
                {r.to ? <ChevronLeft aria-hidden="true" className="size-5 shrink-0 text-navy-400" /> : null}
              </>
            );
            return (
              <li key={r.key} data-attention-row={r.key}>
                {r.to ? (
                  <Link to={r.to} className="flex min-h-14 items-center gap-3 py-2 hover:bg-navy-50">
                    {body}
                  </Link>
                ) : (
                  <div className="flex min-h-14 items-center gap-3 py-2">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
