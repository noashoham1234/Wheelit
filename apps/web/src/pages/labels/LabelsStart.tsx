import { Accessibility, ArrowRight, PenLine, QrCode, UserRound } from 'lucide-react';
import { sortPatients, type PatientSort } from '@galgalook/shared';
import { useState, type ReactNode } from 'react';
import { PatientFacts, PatientSortToggle } from '../../components/PatientFacts.tsx';
import { useIsPhone } from '../../lib/device.ts';
import { useCatalogs, useWheelchairList } from '../../api/hooks.ts';
import { usePatients } from '../../api/patients.ts';
import { SearchField } from '../../components/SearchField.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { buttonClass, cardClass } from '../../components/ui.ts';
import { ManualLabelDialog } from './ManualLabelDialog.tsx';
import type { ManualLabel } from '../../labels/manualLabels.ts';
import { PrintSelectionBar } from '../../components/PrintSelectionBar.tsx';

type ManualAdd = (label: Omit<ManualLabel, 'key'>, patientIds: string[]) => void;

const checkbox = 'size-5 shrink-0 accent-teal-700';

function toggle(set: ReadonlySet<string>, id: string, on: boolean): Set<string> {
  const next = new Set(set);
  if (on) next.add(id);
  else next.delete(id);
  return next;
}

/**
 * "מדבקות שם" (after the 4R review): the patients in the institution as a list with
 * checkboxes – click a patient to choose them. The departments are buttons above the list
 * (no browser drop-down, which went off the screen), "כל המחלקות" first; a search by name.
 * The print bar appears at the bottom once someone is chosen.
 */
function PickPatients({ onDone, onManual }: { onDone: (ids: string[]) => void; onManual: ManualAdd }) {
  // "מדבקה ידנית" opens right here (2026-12-08): "ביטול" stays on this list with the choice kept; adding
  // a label goes to printing together with the patients chosen so far.
  const [manualOpen, setManualOpen] = useState(false);
  const catalogs = useCatalogs();
  const [departmentId, setDepartmentId] = useState('');
  const [q, setQ] = useState<string | undefined>(undefined);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const patients = usePatients({ q, departmentId: departmentId || undefined, status: 'active' });
  const [sort, setSort] = useState<PatientSort>('name');
  const list = sortPatients(patients.data ?? [], sort);
  const allOn = list.length > 0 && list.every((p) => selected.has(p.id));
  const departments = catalogs.data?.departments ?? [];
  const chip = (id: string, name: string) => (
    <button
      key={id || 'all'}
      type="button"
      aria-pressed={departmentId === id}
      onClick={() => setDepartmentId(id)}
      className={`min-h-11 rounded-full border px-4 ${departmentId === id ? 'border-teal-600 bg-teal-50 font-semibold text-teal-900' : 'border-navy-200 bg-white text-navy-800'}`}
    >
      {name}
    </button>
  );
  return (
    <>
      <button type="button" className={buttonClass('secondary')} onClick={() => setManualOpen(true)} data-manual-start>
        <PenLine aria-hidden="true" className="size-5" />
        מדבקה ידנית
      </button>
      {manualOpen ? <ManualLabelDialog onAdd={(label) => onManual(label, [...selected])} onClose={() => setManualOpen(false)} /> : null}
      <section className={`${cardClass} space-y-4 p-4 sm:p-6`} aria-label="בחירת מטופלים">
        <div role="group" aria-label="מחלקה" className="flex flex-wrap gap-2">
          {chip('', 'כל המחלקות')}
          {departments.map((d) => chip(d.id, d.name))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <SearchField label="חיפוש מטופל/ת" placeholder="חיפוש לפי שם" value={q} onChange={setQ} className="flex min-w-60 flex-1 flex-col gap-1.5 sm:max-w-sm" />
          <PatientSortToggle value={sort} onChange={setSort} />
        </div>
        {patients.isPending ? (
          <LoadingState label="טוען מטופלים…" />
        ) : patients.isError ? (
          <ErrorState onRetry={() => void patients.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState title={q ? 'לא נמצאו מטופלים' : 'אין מטופלים במחלקה'} />
        ) : (
          <>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium text-navy-900">
              <input
                type="checkbox"
                className={checkbox}
                checked={allOn}
                onChange={(e) => setSelected((s) => list.reduce((acc, p) => toggle(acc, p.id, e.target.checked), new Set(s)))}
              />
              {departmentId ? 'בחירת כל המטופלים במחלקה' : 'בחירת כל המטופלים ברשימה'}
            </label>
            <ul className="divide-y divide-navy-100" aria-label="מטופלים">
              {list.map((p) => (
                <li key={p.id}>
                  <label className={`flex min-h-12 cursor-pointer items-center gap-3 px-1 py-2 text-navy-900 ${selected.has(p.id) ? 'bg-teal-50/70' : ''}`}>
                    <input type="checkbox" className={checkbox} checked={selected.has(p.id)} onChange={(e) => setSelected((s) => toggle(s, p.id, e.target.checked))} />
                    <span>
                      {p.displayName}
                      {departmentId ? null : <span className="text-navy-600"> · {p.departmentName}</span>}
                      <PatientFacts patient={p} />
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      {selected.size > 0 ? (
        <PrintSelectionBar
          countLabel={selected.size === 1 ? 'נבחר/ה מטופל/ת אחד/ת' : `נבחרו ${selected.size} מטופלים`}
          printLabel="הדפסת שם"
          onPrint={() => onDone([...selected])}
          onClear={() => setSelected(new Set())}
        />
      ) : null}
    </>
  );
}

/** "ברקודים לכיסאות": search and choose chairs (several together; the choice stays while searching). */
function PickChairs({ onDone }: { onDone: (ids: string[]) => void }) {
  const [q, setQ] = useState<string | undefined>(undefined);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const chairs = useWheelchairList({ q, sortDir: 'desc', hideRetired: true, pageSize: 30 });
  return (
    <>
    <section className={`${cardClass} space-y-4 p-4 sm:p-6`} aria-label="בחירת כיסאות">
      <SearchField label="חיפוש כיסא" placeholder="חיפוש קוד או דגם" value={q} onChange={setQ} />
      {chairs.isPending ? (
        <LoadingState label="טוען כיסאות…" />
      ) : chairs.isError ? (
        <ErrorState onRetry={() => void chairs.refetch()} />
      ) : chairs.data.items.length === 0 ? (
        <EmptyState title="לא נמצאו כיסאות" />
      ) : (
        <ul className="divide-y divide-navy-100" aria-label="כיסאות">
          {chairs.data.items.map((c) => (
            <li key={c.id}>
              <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2 text-navy-900">
                <input
                  type="checkbox"
                  className={checkbox}
                  aria-label={`בחירת ${c.assetCode}`}
                  checked={selected.has(c.id)}
                  onChange={(e) => setSelected((s) => toggle(s, c.id, e.target.checked))}
                />
                {/* Code, the patient (when assigned), model and size – only to choose; the label itself has no patient details. */}
                <span data-label-chair={c.assetCode}>
                  <span className="ltr-nums font-semibold">{c.assetCode}</span>
                  {c.patient ? <span className="font-semibold"> – {c.patient.displayName}</span> : null}
                  <span className="block text-sm text-navy-700">
                    {c.modelName} · <span className="ltr-nums">{c.seatSizeLabel}</span>
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
    {selected.size > 0 ? (
      <PrintSelectionBar
        countLabel={selected.size === 1 ? 'נבחר כיסא אחד' : `נבחרו ${selected.size} כיסאות`}
        printLabel="הדפסת ברקוד"
        onPrint={() => onDone([...selected])}
        onClear={() => setSelected(new Set())}
      />
    ) : null}
    </>
  );
}

/** One of the two start buttons; on a computer the chosen one stays marked (`aria-pressed`). */
function StartButton({ icon, title, hint, chosen, onClick }: { icon: ReactNode; title: string; hint: string; chosen?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onClick}
      className={`${cardClass} flex min-h-28 items-center gap-4 p-5 text-start hover:shadow-md ${chosen ? 'ring-2 ring-teal-600 bg-teal-50/60' : ''}`}
    >
      {icon}
      <span>
        <span className="block text-xl font-bold text-navy-950">{title}</span>
        <span className="block text-navy-700">{hint}</span>
      </span>
    </button>
  );
}

/**
 * The start of "הדפסת מדבקות" (4R-f, 2026-12-02): two buttons – "מדבקות שם" (patients) or
 * "ברקודים לכיסאות" (chairs). The choice goes into the address (?patients=… / ?chairs=…) and
 * the print screen takes over.
 * Computer (after the 4R review, 2026-12-03): the list opens right under the two buttons on the
 * same screen; the chosen button is marked and the other one switches the list.
 * Phone: a separate step with "חזרה" (unchanged).
 */
export function LabelsStart({
  onPatients,
  onChairs,
  onManual,
}: {
  onPatients: (ids: string[]) => void;
  onChairs: (ids: string[]) => void;
  /** "מדבקה ידנית": a label typed by hand, printed with the patients chosen so far. */
  onManual: ManualAdd;
}) {
  const phone = useIsPhone();
  const [mode, setMode] = useState<'names' | 'chairs' | null>(null);
  const buttons = (
    <div className="grid gap-4 sm:grid-cols-2" data-labels-start>
      <StartButton
        icon={<UserRound aria-hidden="true" className="size-9 shrink-0 text-teal-700" />}
        title="מדבקות שם"
        hint="בוחרים מחלקה ומטופלים"
        chosen={phone ? undefined : mode === 'names'}
        onClick={() => setMode('names')}
      />
      <StartButton
        icon={<QrCode aria-hidden="true" className="size-9 shrink-0 text-teal-700" />}
        title="ברקודים לכיסאות"
        hint="בוחרים כיסאות"
        chosen={phone ? undefined : mode === 'chairs'}
        onClick={() => setMode('chairs')}
      />
    </div>
  );
  if (!phone) {
    return (
      <div className="space-y-4">
        {buttons}
        {/* key: switching resets the other list's choice. */}
        {mode === 'names' ? (
          <PickPatients key="names" onDone={onPatients} onManual={onManual} />
        ) : mode === 'chairs' ? (
          <PickChairs key="chairs" onDone={onChairs} />
        ) : null}
      </div>
    );
  }
  if (mode === null) return buttons;
  return (
    <div className="space-y-1 sm:space-y-4">
      <button type="button" className="inline-flex min-h-11 items-center gap-1 text-navy-700 hover:text-teal-700" onClick={() => setMode(null)}>
        <ArrowRight aria-hidden="true" className="size-5" />
        חזרה
      </button>
      <h2 className="flex items-center gap-2 pb-2 text-xl font-bold text-navy-950 sm:pb-0">
        {mode === 'names' ? <UserRound aria-hidden="true" className="size-6 text-teal-700" /> : <Accessibility aria-hidden="true" className="size-6 text-teal-700" />}
        {mode === 'names' ? 'מדבקות שם' : 'ברקודים לכיסאות'}
      </h2>
      {mode === 'names' ? (
        <PickPatients onDone={onPatients} onManual={onManual} />
      ) : (
        <PickChairs onDone={onChairs} />
      )}
    </div>
  );
}
