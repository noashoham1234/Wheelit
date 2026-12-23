import {
  REPORT_DESCRIPTIONS,
  REPORT_KINDS,
  REPORT_LABELS,
  REPORT_MIN_YEAR,
  REPORT_PERIOD_LABELS,
  REPORT_PERIODS,
  type ReportKind,
  type ReportPeriod,
} from '@galgalook/shared';
import { FileDown, FileSpreadsheet, Printer } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { fileOutput } from '../../adapters/files.ts';
import { ApiError } from '../../api/http.ts';
import { useCatalogs } from '../../api/hooks.ts';
import { useInstitutionSettings } from '../../api/institution.ts';
import { useCan } from '../../auth/useCan.ts';
import { downloadReportExcel, downloadReportPdf, recordReportPrinted, useReport, type ReportChoice } from '../../api/reports.ts';
import { Field } from '../../components/Field.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { ErrorState, LoadingState } from '../../components/States.tsx';
import { useToast } from '../../components/toast-context.ts';
import { buttonClass, cardClass, inputClass } from '../../components/ui.ts';
import { ReportDocument } from './ReportDocument.tsx';
import { ReportPrint } from './ReportPrint.tsx';
import { SCREENS } from '../../app/screens.ts';

/** The quarter we are in (Israel time is close enough for a default). */
function currentQuarter(now = new Date()): ReportPeriod {
  return (['q1', 'q2', 'q3', 'q4'] as const)[Math.floor(now.getMonth() / 3)]!;
}

/** The choice lives in the address, so a report can be opened again (and the back button works). */
function useReportChoice(): [ReportChoice, (patch: Partial<ReportChoice>) => void] {
  const [params, setParams] = useSearchParams();
  const thisYear = new Date().getFullYear();
  const kind = (REPORT_KINDS as readonly string[]).includes(params.get('kind') ?? '') ? (params.get('kind') as ReportKind) : 'inventory';
  const period = (REPORT_PERIODS as readonly string[]).includes(params.get('period') ?? '') ? (params.get('period') as ReportPeriod) : currentQuarter();
  const yearParam = Number(params.get('year'));
  const year = Number.isInteger(yearParam) && yearParam >= REPORT_MIN_YEAR && yearParam <= thisYear ? yearParam : thisYear;
  const departmentId = params.get('department') || null;
  // "כולל שמות מטופלים" – not offered (and refused by the server) for "הנהלה בכירה" (2026-12-17).
  const canNames = useCan('reports.names');
  const includeNames = canNames && params.get('names') === '1';
  const choice: ReportChoice = { kind, period, year, departmentId, includeNames };
  const update = (patch: Partial<ReportChoice>) => {
    const next = { ...choice, ...patch };
    setParams(
      (current) => {
        const p = new URLSearchParams(current);
        p.set('kind', next.kind);
        p.set('year', String(next.year));
        p.set('period', next.period);
        if (next.departmentId) p.set('department', next.departmentId);
        else p.delete('department');
        if (next.includeNames) p.set('names', '1');
        else p.delete('names');
        return p;
      },
      { replace: true },
    );
  };
  return [choice, update];
}

/**
 * "דוחות" (Phase 6a, computers only, all three roles): choose the report (a list with a line that
 * explains it), the year, the period (quarter / half / year of the calendar year), optionally a
 * department and "כולל שמות מטופלים" – the choices in one row (screens group 6, 2026-12-23), at the end of the card three
 * small equal buttons "אקסל", "הדפסה", "PDF" – and under it "תצוגה מקדימה". Every file / print is audited on the
 * server; without "כולל שמות מטופלים" nothing in a report identifies a patient.
 */
export function ReportsPage() {
  const [choice, update] = useReportChoice();
  const canNames = useCan('reports.names');
  const catalogs = useCatalogs();
  const institution = useInstitutionSettings();
  const report = useReport(choice);
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: thisYear - REPORT_MIN_YEAR + 1 }, (_, i) => thisYear - i);
  const departments = (catalogs.data?.departments ?? []).filter((d) => d.active !== false);
  const toast = useToast();
  const [busy, setBusy] = useState<'xlsx' | 'pdf' | null>(null);
  const ready = report.data && !report.isPlaceholderData ? report.data : null;
  const institutionHeader = { name: institution.data?.name ?? null, logo: institution.data?.logo ?? null };

  const download = async (format: 'xlsx' | 'pdf') => {
    setBusy(format);
    try {
      const file = format === 'xlsx' ? await downloadReportExcel(choice) : await downloadReportPdf(choice);
      fileOutput.saveFile(file.fileName, file.data);
      toast.show(format === 'xlsx' ? 'קובץ האקסל ירד.' : 'קובץ ה-PDF ירד.', 'success');
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : 'ההורדה נכשלה. נסו שוב.', 'error');
    } finally {
      setBusy(null);
    }
  };
  const print = () => {
    // Recorded in the audit log; the print window opens at once (browsers block a late one).
    void recordReportPrinted(choice).catch(() => undefined);
    fileOutput.printPage();
  };
  const actionClass = buttonClass('primary', 'min-h-10! w-full gap-1.5! px-3! text-sm! whitespace-nowrap');

  return (
    <>
      <PageHeader title={SCREENS.reports.label} />
      <section className={`${cardClass} mb-6 space-y-4 p-4 sm:p-5`} aria-label="בחירת דוח" data-report-choice>
        {/* One row on a computer: year, period and department as wide as their longest choice, the report takes the rest
            (the widest). A narrower window (1024): the report on its own row, the other three under it – nothing is cut. */}
        <div className="grid gap-3 md:grid-cols-[auto_auto_minmax(0,1fr)] md:[&>*:first-child]:col-span-3 xl:grid-cols-[minmax(0,1fr)_auto_auto_auto] xl:[&>*:first-child]:col-span-1">
          <Field label="דוח">
            {(props) => (
              <select {...props} aria-describedby="report-kind-hint" className={inputClass} value={choice.kind} onChange={(e) => update({ kind: e.target.value as ReportKind })} data-report-kind>
                {REPORT_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {REPORT_LABELS[kind]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="שנה">
            {(props) => (
              <select {...props} className={inputClass} value={choice.year} onChange={(e) => update({ year: Number(e.target.value) })}>
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="תקופה">
            {(props) => (
              <select {...props} className={inputClass} value={choice.period} onChange={(e) => update({ period: e.target.value as ReportPeriod })}>
                {REPORT_PERIODS.map((p) => (
                  <option key={p} value={p}>
                    {REPORT_PERIOD_LABELS[p]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="מחלקה">
            {(props) => (
              <select {...props} className={inputClass} value={choice.departmentId ?? ''} onChange={(e) => update({ departmentId: e.target.value || null })}>
                <option value="">כל המחלקות</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        {/* One short sentence about the chosen report, under the whole row. */}
        <p id="report-kind-hint" className="-mt-2 text-sm text-navy-600" data-report-kind-hint>
          {REPORT_DESCRIPTIONS[choice.kind]}
        </p>
        {/* One row (screens group 6, 2026-12-23): "כולל שמות מטופלים" with one short line, and the three export buttons –
            equal, small, dark – at its end. A phone: the buttons in one row under the checkbox. */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-navy-100 pt-4" data-report-bottom>
          {canNames ? (
            <div className="flex min-w-0 flex-col">
            <label className="inline-flex min-h-9 cursor-pointer items-center gap-3 font-medium text-navy-900">
              <input
                type="checkbox"
                className="size-5 accent-teal-700"
                checked={choice.includeNames}
                onChange={(e) => update({ includeNames: e.target.checked })}
                aria-describedby="report-names-hint"
                data-report-names
              />
              כולל שמות מטופלים
            </label>
            <span id="report-names-hint" className="ps-8 text-sm text-navy-600" data-report-names-hint>
              לשימוש פנימי בלבד; ההפקה נרשמת ביומן
            </span>
            </div>
          ) : null}
          <div className="grid w-full grid-cols-3 gap-2 sm:ms-auto sm:w-auto sm:grid-cols-[repeat(3,7rem)]" data-report-actions>
            <button type="button" className={actionClass} disabled={!ready || busy !== null} onClick={() => void download('xlsx')} aria-label="אקסל – הורדת קובץ">
              <FileSpreadsheet aria-hidden="true" className="size-4" />
              {busy === 'xlsx' ? 'מכינים…' : 'אקסל'}
            </button>
            <button type="button" className={actionClass} disabled={!ready} onClick={print}>
              <Printer aria-hidden="true" className="size-4" />
              הדפסה
            </button>
            <button type="button" className={actionClass} disabled={!ready || busy !== null} onClick={() => void download('pdf')} aria-label="PDF – שמירת קובץ">
              <FileDown aria-hidden="true" className="size-4" />
              {busy === 'pdf' ? 'מכינים…' : 'PDF'}
            </button>
          </div>
        </div>
      </section>

      <h2 className="mb-3 text-xl font-bold text-navy-950" id="report-preview-title">
        תצוגה מקדימה
      </h2>
      <section className={`${cardClass} p-4 sm:p-6`} aria-labelledby="report-preview-title" aria-live="polite" aria-busy={report.isFetching} data-report-preview>
        {report.isPending ? (
          <LoadingState label="מכינים את הדוח…" />
        ) : report.isError ? (
          <ErrorState onRetry={() => void report.refetch()} />
        ) : (
          <div className={report.isPlaceholderData ? 'opacity-60' : undefined}>
            <ReportDocument view={report.data} institution={institutionHeader} />
          </div>
        )}
      </section>

      {ready ? <ReportPrint view={ready} institution={institutionHeader} /> : null}
    </>
  );
}
