import { ChevronLeft, ChevronRight, PenLine, Printer, Settings, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { fileOutput } from '../../adapters/files.ts';
import { useInstitutionSettings, useNameLabelPatients } from '../../api/institution.ts';
import { useCan } from '../../auth/useCan.ts';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { buttonClass, cardClass } from '../../components/ui.ts';
import { layoutNameLabels } from '../../labels/nameLabels.ts';
import { PagePreview } from '../../labels/PagePreview.tsx';
import { PrintPages } from '../../labels/PrintPages.tsx';
import { completedPatient, type Completions, type NamePart } from '../../labels/nameCompletion.ts';
import { NameCompletions } from './NameCompletions.tsx';
import { ManualLabelDialog } from './ManualLabelDialog.tsx';
import { manualToLabelPatient, type ManualLabel } from '../../labels/manualLabels.ts';

/**
 * Patient name labels for the patients in the address (?patients=id,id…), plus manual labels typed
 * here (2026-12-06 – never saved), all printed together in the same design.
 */
export function NameLabelsSection({
  ids,
  onRemove,
  manual,
  onAddManual,
  onRemoveManual,
  startWithDialog = false,
}: {
  ids: string[];
  onRemove: (id: string) => void;
  manual: ManualLabel[];
  onAddManual: (label: Omit<ManualLabel, 'key'>) => void;
  onRemoveManual: (key: number) => void;
  startWithDialog?: boolean;
}) {
  const patients = useNameLabelPatients(ids);
  const [adding, setAdding] = useState(startWithDialog);
  const settings = useInstitutionSettings();
  const canEditSettings = useCan('settings.edit');
  const [pageIndex, setPageIndex] = useState(0);
  /** Names typed in the completions panel (missing parts only). */
  const [completions, setCompletions] = useState<Completions>({});
  const changeCompletion = (patientId: string, part: NamePart, value: string) =>
    setCompletions((c) => ({ ...c, [patientId]: { ...c[patientId], [part]: value } }));

  const wanted = useMemo(() => new Set(ids), [ids]);
  const found = useMemo(() => patients.data?.filter((p) => wanted.has(p.id)) ?? [], [patients.data, wanted]);
  // What is printed: stored names, completed where a language is missing.
  const printed = useMemo(
    () => [...found.map((p) => completedPatient(p, completions[p.id])), ...manual.map(manualToLabelPatient)],
    [found, completions, manual],
  );
  const pages = useMemo(() => (settings.data ? layoutNameLabels(printed, settings.data) : []), [printed, settings.data]);

  const dialog = adding ? <ManualLabelDialog onAdd={onAddManual} onClose={() => setAdding(false)} /> : null;
  if ((ids.length > 0 && patients.isPending) || settings.isPending) return <LoadingState label="מכינים את כרטיסי השם…" />;
  if ((ids.length > 0 && patients.isError) || settings.isError) {
    return (
      <ErrorState
        onRetry={() => {
          void patients.refetch();
          void settings.refetch();
        }}
      />
    );
  }
  if (printed.length === 0) {
    if (ids.length === 0) {
      return (
        <section className={cardClass}>
          <EmptyState
            title="עדיין אין כרטיסים להדפסה"
            action={
              <button type="button" className={buttonClass('primary')} onClick={() => setAdding(true)} data-manual-add>
                <PenLine aria-hidden="true" className="size-5" />
                כרטיס ידני
              </button>
            }
          />
          {dialog}
        </section>
      );
    }
    return (
      <section className={cardClass}>
        <EmptyState
          title="המטופלים שנבחרו לא נמצאו"
          description="בחרו את המטופלים מחדש בדף המחלקה."
          action={
            <Link to="/locations" className={buttonClass('primary')}>
              מעבר למחלקות
            </Link>
          }
        />
      </section>
    );
  }

  const totalPages = pages.length;
  const shownPage = Math.min(pageIndex, totalPages - 1);
  const missing = wanted.size - found.length;
  const noLogo = !settings.data.logo;

  return (
    <div className="grid gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="space-y-6">
        <section className={`${cardClass} space-y-4 p-4 sm:p-6`} aria-labelledby="name-labels-title">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="name-labels-title" className="text-lg font-bold text-navy-950">
              כרטיסי שם
            </h2>
            <button type="button" className={buttonClass('secondary', 'min-h-10')} onClick={() => setAdding(true)} data-manual-add>
              <PenLine aria-hidden="true" className="size-5" />
              כרטיס ידני
            </button>
          </div>
          <p className="text-navy-800">
            <strong className="ltr-nums">{printed.length}</strong> {printed.length === 1 ? 'כרטיס' : 'כרטיסים'} ·{' '}
            <strong className="ltr-nums">{totalPages}</strong> {totalPages === 1 ? 'עמוד' : 'עמודים'} (2 כרטיסים בעמוד)
          </p>
          <ul className="flex flex-wrap gap-1.5" aria-label="המטופלים שיודפסו">
            {printed.filter((p) => !p.id.startsWith('manual-')).map((p) => (
              <li key={p.id} className="flex items-center rounded-full bg-navy-50 ps-3 ring-1 ring-navy-100">
                <span className="text-sm">{printed.find((x) => x.id === p.id)?.displayName ?? p.displayName}</span>
                <button
                  type="button"
                  onClick={() => onRemove(p.id)}
                  className="flex size-9 items-center justify-center rounded-full text-navy-600 hover:bg-navy-100 hover:text-navy-950"
                  aria-label={`הסרת ${p.displayName} מההדפסה`}
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </li>
            ))}
          </ul>
          {manual.length ? (
            <ul className="flex flex-wrap gap-1.5" aria-label="כרטיסים ידניים" data-manual-labels>
              {manual.map((m) => {
                const name = manualToLabelPatient(m).displayName;
                return (
                  <li key={m.key} className="flex items-center rounded-full bg-amber-50 ps-3 ring-1 ring-amber-200">
                    <span className="text-sm">
                      {name} <span className="text-amber-800">(ידנית)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveManual(m.key)}
                      className="flex size-9 items-center justify-center rounded-full text-navy-600 hover:bg-amber-100 hover:text-navy-950"
                      aria-label={`הסרת הכרטיס הידני של ${name}`}
                    >
                      <X aria-hidden="true" className="size-4" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {missing > 0 ? (
            <p role="note" className="rounded-lg bg-amber-50 p-3 text-amber-900 ring-1 ring-amber-200">
              {missing} מהמטופלים שנבחרו לא נמצאו ולא יודפסו.
            </p>
          ) : null}
          {noLogo ? (
            <p role="note" className="flex flex-wrap items-center gap-2 rounded-lg bg-navy-50 p-3 text-navy-800">
              עדיין לא הועלה לוגו של המוסד, ולכן הכרטיס יודפס בלי לוגו.
              {canEditSettings ? (
                <Link to="/admin/institution" className="inline-flex items-center gap-1 font-medium underline underline-offset-2">
                  <Settings aria-hidden="true" className="size-4" />
                  הגדרות מוסד
                </Link>
              ) : null}
            </p>
          ) : null}
          {/* Bottom left of the box (after the 4R review). */}
          <div className="flex justify-end">
            <button type="button" className={buttonClass('primary')} onClick={() => fileOutput.printPage()}>
              <Printer aria-hidden="true" className="size-5" />
              הדפסה
            </button>
          </div>
        </section>

        <NameCompletions patients={found} completions={completions} onChange={changeCompletion} />

        {/* Printing tips: computers only (phones: preview, the chosen labels and "הדפסה"). */}
        <section className={`${cardClass} hidden p-4 sm:p-6 lg:block`} aria-labelledby="name-labels-tips">
          <h2 id="name-labels-tips" className="mb-3 text-lg font-bold text-navy-950">
            איך מדפיסים
          </h2>
          <ul className="list-disc space-y-2 ps-5 text-navy-800">
            <li>
              מדפיסים <strong>בצבע</strong> על נייר A4 רגיל, ב<strong>גודל אמיתי (100%)</strong>, בלי "התאמה לדף".
            </li>
            <li>גוזרים לאורך הקו המקווקו באמצע הדף: כל חצי הוא כרטיס אחד.</li>
            <li>מכניסים לשרוול ניילון או מנילנים, ומחברים לכיסא של המטופל/ת.</li>
            <li>הכרטיס כולל רק שם, מחלקה וציוד נלווה – בלי מידע רפואי ובלי מספר זהות.</li>
          </ul>
        </section>
      </div>

      {/* Phones: the preview first (after the 4R review). */}
      <section aria-labelledby="name-preview-title" className="order-first space-y-3 lg:order-none">
        <h2 id="name-preview-title" className="text-lg font-bold text-navy-950">
          תצוגה מקדימה
        </h2>
        <PagePreview page={pages[shownPage]!} />
        {totalPages > 1 ? (
          <div className="flex items-center justify-center gap-3">
            <button type="button" className={buttonClass('ghost')} disabled={shownPage === 0} onClick={() => setPageIndex(shownPage - 1)} aria-label="העמוד הקודם">
              <ChevronRight aria-hidden="true" className="size-5" />
            </button>
            <span className="text-navy-800">
              עמוד <span className="ltr-nums">{shownPage + 1}</span> מתוך <span className="ltr-nums">{totalPages}</span>
            </span>
            <button
              type="button"
              className={buttonClass('ghost')}
              disabled={shownPage >= totalPages - 1}
              onClick={() => setPageIndex(shownPage + 1)}
              aria-label="העמוד הבא"
            >
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
          </div>
        ) : null}
      </section>
      <PrintPages pages={pages} />
      {dialog}
    </div>
  );
}
