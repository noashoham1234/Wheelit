import {
  daysText,
  durationText,
  MANAGEMENT_REPAIR_OVERDUE_DAYS,
  REQUEST_WAIT_WARNING_DAYS,
  type ManagementDashboard,
} from '@galgalook/shared';
import { Eye, Plus } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useManagementDashboard } from '../../api/hooks.ts';
import { PageHeader } from '../../components/PageHeader.tsx';
import { ErrorState, LoadingState } from '../../components/States.tsx';
import { buttonClass, cardClass } from '../../components/ui.ts';
import { SendPhysioRequestDialog } from '../physio-requests/PhysioRequestParts.tsx';
import { SCREENS } from '../../app/screens.ts';

/** How many chair requests are shown before "הצגת כל הבקשות". */
const REQUESTS_SHOWN = 5;

const plain = 'text-navy-600';
const good = 'text-emerald-700';
const warning = 'text-amber-700';

/** Label on top, the number large, a small line under it. */
function NumberCard({ label, value, hint, tone = plain, wide = false }: { label: string; value: number; hint: ReactNode; tone?: string; wide?: boolean }) {
  return (
    <div className={`${cardClass} px-4 py-4 ${wide ? 'max-md:col-span-2' : ''}`} data-number-card={label}>
      <dt className="text-sm text-navy-600">{label}</dt>
      <dd className="mt-1">
        <span className="block text-3xl leading-none font-bold text-navy-950 tabular-nums" data-number>
          {value}
        </span>
        <span className={`mt-2 block text-sm font-semibold ${tone}`}>{hint}</span>
      </dd>
    </div>
  );
}

function Panel({ title, subtitle, badge, children, name }: { title: string; subtitle: string; badge?: number; children: ReactNode; name: string }) {
  const id = useId();
  return (
    <section className={`${cardClass} flex min-w-0 flex-col p-4 sm:p-6`} aria-labelledby={id} data-panel={name}>
      <h2 id={id} className="flex flex-wrap items-center gap-2 text-lg font-bold text-navy-950">
        {title}
        {badge !== undefined ? (
          <span className="rounded-full bg-navy-100 px-2.5 py-0.5 text-sm font-semibold text-navy-900 tabular-nums" data-badge>
            {badge}
          </span>
        ) : null}
      </h2>
      <p className="mt-0.5 mb-4 text-sm text-navy-600">{subtitle}</p>
      {children}
    </section>
  );
}

function Legend({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-navy-700" aria-hidden="true">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className={`size-3 rounded-[3px] ${i.color}`} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** One horizontal bar: label · a track with one or two parts (share of `max`) · the number. */
function BarRow({ label, parts, max, total, title }: { label: string; parts: Array<{ value: number; color: string }>; max: number; total: number; title: string }) {
  return (
    <li className="grid grid-cols-[5.5rem_minmax(0,1fr)_2rem] items-center gap-3" title={title} data-bar-row={label}>
      <span className="text-sm text-navy-900">{label}</span>
      <span className="flex h-3.5 gap-[2px] overflow-hidden rounded-full bg-navy-100">
        {parts.map((p) => (p.value > 0 ? <span key={p.color} className={`h-full ${p.color}`} style={{ width: `${(p.value / Math.max(1, max)) * 100}%` }} /> : null))}
      </span>
      <span className="text-end text-sm font-bold text-navy-950 tabular-nums">{total}</span>
    </li>
  );
}

/** The same numbers for screen readers (the drawings are hidden from them). */
function HiddenTable({ caption, columns, rows }: { caption: string; columns: string[]; rows: Array<[string, ...Array<string | number>]> }) {
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([head, ...cells]) => (
            <tr key={head}>
              <th scope="row">{head}</th>
              {cells.map((c, i) => (
                <td key={i}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DepartmentsPanel({ data }: { data: ManagementDashboard['byDepartment'] }) {
  const max = Math.max(0, ...data.map((d) => d.institution + d.private));
  return (
    <Panel title="כיסאות לפי מחלקה" subtitle="של המוסד ופרטיים" name="departments">
      <ul className="space-y-2.5" aria-hidden="true">
        {data.map((d) => (
          <BarRow
            key={d.departmentId}
            label={d.name}
            parts={[
              { value: d.institution, color: 'bg-navy-900' },
              { value: d.private, color: 'bg-teal-400' },
            ]}
            max={max}
            total={d.institution + d.private}
            title={`${d.name}: ${d.institution} של המוסד, ${d.private} פרטיים`}
          />
        ))}
      </ul>
      <Legend
        items={[
          { label: 'של המוסד', color: 'bg-navy-900' },
          { label: 'פרטיים', color: 'bg-teal-400' },
        ]}
      />
      <HiddenTable
        caption="כיסאות לפי מחלקה"
        columns={['מחלקה', 'של המוסד', 'פרטיים', 'סה״כ']}
        rows={data.map((d) => [d.name, d.institution, d.private, d.institution + d.private])}
      />
    </Panel>
  );
}

function QuartersPanel({ year, quarters }: { year: number; quarters: ManagementDashboard['quarters'] }) {
  const max = Math.max(1, ...quarters.flatMap((q) => [q.purchased, q.retired]));
  const column = (value: number, color: string, what: string, quarter: number) => (
    <span className="flex h-full w-7 flex-col items-center justify-end" title={`רבעון ${quarter}: ${what} ${value}`}>
      <span className="text-sm text-navy-700 tabular-nums">{value}</span>
      {value > 0 ? <span className={`mt-1 w-full shrink-0 rounded-t-[4px] ${color}`} style={{ height: `${(value / max) * 80}%` }} /> : null}
    </span>
  );
  return (
    <Panel title={`נקנו מול הוצאו משימוש · ${year}`} subtitle="לפי רבעון" name="quarters">
      <div aria-hidden="true">
        <ul className="grid grid-cols-4 border-b border-navy-100">
          {quarters.map((q) => (
            <li key={q.quarter} className="flex h-40 items-end justify-center gap-1" data-quarter={q.quarter}>
              {column(q.purchased, 'bg-navy-900', 'נקנו', q.quarter)}
              {column(q.retired, 'bg-amber-500', 'הוצאו משימוש', q.quarter)}
            </li>
          ))}
        </ul>
        <ul className="mt-1 grid grid-cols-4 text-center text-sm text-navy-700">
          {quarters.map((q) => (
            <li key={q.quarter}>רבעון {q.quarter}</li>
          ))}
        </ul>
      </div>
      <Legend
        items={[
          { label: 'נקנו', color: 'bg-navy-900' },
          { label: 'הוצאו משימוש', color: 'bg-amber-500' },
        ]}
      />
      <HiddenTable caption={`נקנו מול הוצאו משימוש, ${year}`} columns={['רבעון', 'נקנו', 'הוצאו משימוש']} rows={quarters.map((q) => [`רבעון ${q.quarter}`, q.purchased, q.retired])} />
    </Panel>
  );
}

const STATUS_PARTS = [
  { key: 'requested', label: 'בקשה', color: 'bg-amber-500' },
  { key: 'in_progress', label: 'בטיפול', color: 'bg-sky-500' },
  { key: 'done', label: 'טופל', color: 'bg-emerald-600' },
] as const;

function PhysioPanel({ data, onNew }: { data: NonNullable<ManagementDashboard['physio']>; onNew: () => void }) {
  const numbers = [
    { key: 'sent', label: 'פניות', value: String(data.sent) },
    { key: 'open', label: 'פתוחות עכשיו', value: String(data.openNow) },
    { key: 'average', label: 'זמן טיפול ממוצע', value: durationText(data.averageHours) },
  ];
  const sources = [
    { label: 'משפחה', value: data.bySource.family, color: 'bg-navy-900' },
    { label: 'מטפל פרטי', value: data.bySource.private_caregiver, color: 'bg-teal-400' },
  ];
  return (
    <Panel title="פניות לפיזיותרפיה · הרבעון" subtitle="ממשפחות וממטפלים פרטיים" name="physio">
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        {numbers.map((n) => (
          <div key={n.key} className="flex flex-col-reverse">
            <dt className="text-sm text-navy-600">{n.label}</dt>
            <dd className="text-3xl font-bold whitespace-nowrap text-navy-950" data-physio-number={n.key}>
              {n.value}
            </dd>
          </div>
        ))}
      </dl>
      {data.sent > 0 ? (
        <>
          <div className="mt-4 flex h-3.5 gap-[2px] overflow-hidden rounded-full" aria-hidden="true" data-physio-status-bar>
            {STATUS_PARTS.map((s) =>
              data.byStatus[s.key] > 0 ? <span key={s.key} className={s.color} style={{ flexGrow: data.byStatus[s.key] }} title={`${s.label}: ${data.byStatus[s.key]}`} /> : null,
            )}
          </div>
          <Legend items={STATUS_PARTS.map((s) => ({ label: `${s.label} ${data.byStatus[s.key]}`, color: s.color }))} />
          <ul className="mt-4 space-y-2.5" aria-hidden="true">
            {sources.map((s) => (
              <BarRow key={s.label} label={s.label} parts={[s]} max={Math.max(...sources.map((x) => x.value))} total={s.value} title={`${s.label}: ${s.value}`} />
            ))}
          </ul>
          <HiddenTable caption="פניות הרבעון לפי מצב" columns={['מצב', 'פניות']} rows={STATUS_PARTS.map((s) => [s.label, data.byStatus[s.key]])} />
          <HiddenTable caption="פניות הרבעון לפי מי פנה" columns={['מי פנה', 'פניות']} rows={sources.map((s) => [s.label, s.value])} />
        </>
      ) : (
        <p className="mt-4 text-navy-600">עדיין לא נשלחו פניות ברבעון הזה.</p>
      )}
      <div className="mt-auto flex flex-wrap gap-2 pt-5">
        <button type="button" className={buttonClass('primary')} onClick={onNew}>
          <Plus aria-hidden="true" className="size-5" />
          פנייה חדשה
        </button>
        <Link to="/physio-requests" className={buttonClass('secondary')}>
          לכל הפניות
        </Link>
      </div>
    </Panel>
  );
}

function RequestsPanel({ data }: { data: NonNullable<ManagementDashboard['requests']> }) {
  const [all, setAll] = useState(false);
  const shown = all ? data.waiting : data.waiting.slice(0, REQUESTS_SHOWN);
  return (
    <Panel title="בקשות לכיסאות חדשים" subtitle="מהפיזיותרפיה · מה צריך להזמין" badge={data.waiting.length} name="requests">
      {shown.length === 0 ? <p className="pb-4 text-navy-600">אין בקשות שמחכות לכיסא.</p> : null}
      <ul className="divide-y divide-navy-100">
        {shown.map((r) => (
          <li key={r.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" data-chair-request>
            <div className="min-w-0">
              <p className="font-bold text-navy-950">
                {r.modelName} <span className="whitespace-nowrap">· <span className="ltr-nums">{r.seatSizeLabel}</span></span>
              </p>
              <p className="text-sm text-navy-600">{r.departmentName}</p>
            </div>
            {r.reason ? <p className="min-w-0 text-sm text-navy-700 max-sm:col-span-2 max-sm:row-start-2">{r.reason}</p> : <span className="max-sm:hidden" />}
            <p className={`text-sm whitespace-nowrap ${r.days >= REQUEST_WAIT_WARNING_DAYS ? `font-bold ${warning}` : 'text-navy-600'}`} data-days={r.days}>
              <span className="sr-only">מחכה </span>
              {daysText(r.days)}
            </p>
          </li>
        ))}
      </ul>
      {data.waiting.length > REQUESTS_SHOWN ? (
        <button type="button" className={buttonClass('ghost', 'self-start')} aria-expanded={all} onClick={() => setAll((v) => !v)}>
          {all ? 'הצגת פחות' : `הצגת כל הבקשות (${data.waiting.length})`}
        </button>
      ) : null}
      <div className="mt-auto border-t border-navy-100 pt-4">
        <dl className="flex flex-col-reverse">
          <dt className="text-sm text-navy-600">זמן ממוצע מבקשה עד שהכיסא נוסף</dt>
          <dd className="text-3xl font-bold text-navy-950" data-request-average>
            {daysText(data.averageDays)}
          </dd>
        </dl>
        <Link to="/wheelchairs/add" className={buttonClass('primary', 'mt-4')}>
          <Plus aria-hidden="true" className="size-5" />
          הוספת כיסאות
        </Link>
      </div>
    </Panel>
  );
}

/**
 * The dashboard of management (2026-12-17, by the approved mockups in docs/design/manegment): five
 * numbers and two charts; "מנהל/ת מוסד" also gets the requests to physiotherapy and the chairs to
 * order. "הנהלה בכירה" is view only. No patient names on either (the server does not send any).
 */
export function ManagementDashboardPage() {
  const { data, isPending, isError, refetch } = useManagementDashboard();
  const [sending, setSending] = useState(false);
  const senior = data ? !data.physio : false;
  return (
    <>
      <PageHeader
        title={SCREENS.dashboard.label}
        actions={
          senior ? (
            <p className="flex items-center gap-2 rounded-lg bg-navy-100 px-3 py-2 text-sm text-navy-900" data-view-only>
              <Eye aria-hidden="true" className="size-5" />
              תצוגה בלבד · ללא פרטי מטופלים
            </p>
          ) : undefined
        }
      />
      {isPending ? (
        <LoadingState />
      ) : isError ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : (
        <div className="space-y-4 sm:space-y-5" data-management-dashboard>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" aria-label="כיסאות במספרים">
            <NumberCard label="כיסאות במוסד" value={data.chairs.total} hint={
                <>
                  <bdi dir="ltr">+{data.chairs.addedThisQuarter}</bdi> מתחילת הרבעון
                </>
              } tone={data.chairs.addedThisQuarter ? good : plain} wide />
            <NumberCard label="בשימוש" value={data.chairs.inUse} hint={`${data.chairs.inUsePercent}% מהכיסאות`} />
            <NumberCard label="פנויים" value={data.chairs.available} hint="מוכנים לשיוך" />
            <NumberCard
              label="בתיקון"
              value={data.chairs.inRepair}
              hint={`${data.chairs.repairOverdue} יותר מ־${MANAGEMENT_REPAIR_OVERDUE_DAYS} יום`}
              tone={data.chairs.repairOverdue ? warning : plain}
            />
            <NumberCard label="כיסאות פרטיים" value={data.chairs.private} hint="של מטופלים" />
          </dl>
          <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
            {data.physio ? <PhysioPanel data={data.physio} onNew={() => setSending(true)} /> : null}
            {data.requests ? <RequestsPanel data={data.requests} /> : null}
            <DepartmentsPanel data={data.byDepartment} />
            <QuartersPanel year={data.year} quarters={data.quarters} />
          </div>
        </div>
      )}
      {sending ? <SendPhysioRequestDialog onClose={() => setSending(false)} /> : null}
    </>
  );
}
