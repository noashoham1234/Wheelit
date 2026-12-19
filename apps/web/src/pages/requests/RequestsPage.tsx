import { groupRequestsByModelAndSize, isUrgent, requestHistory, type ChairRequestView } from '@galgalook/shared';
import { Link, useSearchParams } from 'react-router';
import { formatDate } from '../../lib/format.ts';
import { useState } from 'react';
import { useChairRequests } from '../../api/chairRequests.ts';
import { useCan } from '../../auth/useCan.ts';
import { HeaderAction, PageHeader } from '../../components/PageHeader.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { cardClass } from '../../components/ui.ts';
import { RequestDialog, RequestRow, RequestStatusTag } from './RequestParts.tsx';
import { SCREENS } from '../../app/screens.ts';

type Tab = 'active' | 'history';

/**
 * "היסטוריה": every handled request ("התקבל" / "בוטלה") with model, size, status and date, newest
 * first; above it a summary per model and size. The bell no longer keeps old notices.
 */
function HistoryTab({ items }: { items: ChairRequestView[] }) {
  const { rows, summary } = requestHistory(items);
  if (rows.length === 0) {
    return (
      <section className={cardClass}>
        <EmptyState title="עדיין אין בקשות שטופלו" />
      </section>
    );
  }
  // Phones (2026-12-08): break only between words – `main` lets long words break anywhere ("התק/בלו").
  const cell = 'px-2 py-2 text-start [overflow-wrap:normal] sm:px-3';
  return (
    <div className="space-y-6">
      <section className={`${cardClass} p-4 sm:p-6`} aria-labelledby="history-summary">
        <h2 id="history-summary" className="mb-3 text-lg font-bold text-navy-950">
          סיכום לפי דגם ומידה
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-navy-900" data-history-summary>
            <thead>
              <tr className="border-b border-navy-100 text-sm text-navy-600">
                <th scope="col" className={cell}>דגם · מידה</th>
                <th scope="col" className={cell}>התקבלו</th>
                <th scope="col" className={cell}>בוטלו</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-100">
              {summary.map((row) => (
                <tr key={`${row.modelId}|${row.seatSizeId}`}>
                  <th scope="row" className={`${cell} font-semibold`}>
                    {row.modelName} <span className="whitespace-nowrap">· <span className="ltr-nums">{row.seatSizeLabel}</span></span>
                  </th>
                  <td className={`${cell} ltr-nums`}>{row.received}</td>
                  <td className={`${cell} ltr-nums`}>{row.cancelled}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className={cardClass} aria-labelledby="history-list">
        <h2 id="history-list" className="border-b border-navy-100 px-4 py-3 text-lg font-bold text-navy-950">
          בקשות שטופלו
        </h2>
        <ul className="divide-y divide-navy-100" data-history-rows>
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
              <span className="font-semibold text-navy-950">
                {r.modelName} · <span className="ltr-nums">{r.seatSizeLabel}</span>
              </span>
              <RequestStatusTag status={r.status} />
              <span className="ltr-nums whitespace-nowrap text-navy-700">{formatDate(r.statusChangedAt ?? r.createdAt)}</span>
              <span className="text-navy-700">
                <Link to={`/patients/${r.patient.id}`} className="underline-offset-2 hover:text-teal-700 hover:underline">
                  {r.patient.displayName}
                </Link>
                {r.statusChangedBy ? <> · {r.statusChangedBy}</> : null}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/**
 * "בקשות לכיסאות" – the waiting list (Phase 4d), also on phones. Grouped by
 * model + size; inside a group the most urgent (1–10) first, then the oldest (server order). A
 * physiotherapist sees only their own requests; the physio manager and
 * management see all (management without actions).
 */
export function RequestsPage() {
  const canCreate = useCan('requests.create');
  const [tab, setTab] = useState<Tab>('active');
  const [creating, setCreating] = useState(false);
  // "לבקשה" in the bell opens /requests?request=<id> (2026-12-08).
  const focusId = useSearchParams()[0].get('request');
  const requests = useChairRequests({ status: tab === 'history' ? 'all' : 'active' });
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'active', label: 'בקשות פתוחות' },
    { id: 'history', label: 'היסטוריה' },
  ];
  const tabClass = (active: boolean) =>
    `min-h-11 border-b-2 px-4 font-medium ${active ? 'border-teal-600 text-teal-800' : 'border-transparent text-navy-600 hover:text-navy-900'}`;
  const groups = groupRequestsByModelAndSize(requests.data ?? []);

  return (
    <>
      <PageHeader
        title={SCREENS.requests.label}
        mainAction={canCreate ? <HeaderAction label="בקשה חדשה" onClick={() => setCreating(true)} /> : null}
      />
      <div role="tablist" aria-label="בקשות לכיסאות" className="mb-5 flex gap-2 border-b border-navy-100">
        {tabs.map((t, index) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={tabClass(tab === t.id)}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => {
              // RTL: the right arrow goes to the previous tab, the left arrow to the next.
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
              const next = tabs[(index + (e.key === 'ArrowLeft' ? 1 : tabs.length - 1)) % tabs.length]!;
              setTab(next.id);
              document.getElementById(`tab-${next.id}`)?.focus();
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
      {requests.isPending ? (
        <LoadingState label="טוען בקשות…" />
      ) : requests.isError ? (
        <ErrorState onRetry={() => void requests.refetch()} />
      ) : tab === 'history' ? (
        <HistoryTab items={requests.data} />
      ) : groups.length === 0 ? (
        <section className={cardClass}>
          <EmptyState title="אין בקשות פתוחות" description={canCreate ? 'בקשה חדשה נוצרת בכפתור "בקשה חדשה" או מדף המטופל/ת.' : undefined} />
        </section>
      ) : (
        <div className="space-y-6">
          {groups.map((group) => {
            const first = group[0]!;
            const urgent = group.filter((r) => isUrgent(r.urgency) && (r.status === 'open' || r.status === 'ordered')).length;
            return (
              <section key={`${first.modelId}|${first.seatSizeId}`} className={cardClass} aria-label={`${first.modelName} ${first.seatSizeLabel}`}>
                <h2 className="flex flex-wrap items-center gap-2 border-b border-navy-100 px-4 py-3 text-lg font-bold text-navy-950">
                  {first.modelName} · <span className="ltr-nums">{first.seatSizeLabel}</span>
                  <span className="text-base font-normal text-navy-600">
                    ({group.length === 1 ? 'בקשה אחת' : `${group.length} בקשות`}
                    {urgent ? `, ${urgent === 1 ? 'אחת דחופה' : `${urgent} דחופות`}` : ''})
                  </span>
                </h2>
                <ul className="divide-y divide-navy-100">
                  {group.map((r) => (
                    <RequestRow key={r.id} request={r} highlight={r.id === focusId} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
      </div>
      {creating ? <RequestDialog onClose={() => setCreating(false)} /> : null}
    </>
  );
}
