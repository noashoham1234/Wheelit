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
 * department and "כולל שמות מטופלים"; then a row of three buttons of one size – "הורדה לאקסל", "הדפסה", "שמירה כ-PDF" –
 * and under it "תצוגה מקדימה" (user, 2026-12-09). Every file / print is audited on the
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
  const actionClass = buttonClass('primary', 'w-full justify-center');

  return (
    <>
      <PageHeader title={SCREENS.reports.label} />
      <section className={`${cardClass} mb-6 space-y-5 p-4 sm:p-6`} aria-label="בחירת דוח" data-report-choice>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr]">
          <Field label="דוח" hint={REPORT_DESCRIPTIONS[choice.kind]}>
            {(props) => (
              <select {...props} className={inputClass} value={choice.kind} onChange={(e) => update({ kind: e.target.value as ReportKind })} data-report-kind>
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
        {canNames ? (
        <div>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 font-medium text-navy-900">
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
          <p id="report-names-hint" className="text-sm text-navy-600">
            רשימות הכיסאות יכללו את שם המטופל/ת שהכיסא משויך אליו/ה בסוף התקופה. דוח כזה מיועד לשימוש פנימי בלבד, וההפקה שלו נרשמת ביומן.
          </p>
        </div>
        ) : null}
      </section>

      {/* Above the preview, one row of three equal buttons (user, 2026-12-09). */}
      <div className="mb-6 grid grid-cols-3 gap-3" data-report-actions>
        <button type="button" className={actionClass} disabled={!ready || busy !== null} onClick={() => void download('xlsx')}>
          <FileSpreadsheet aria-hidden="true" className="size-5" />
          {busy === 'xlsx' ? 'מכינים את הקובץ…' : 'הורדה לאקסל'}
        </button>
        <button type="button" className={actionClass} disabled={!ready} onClick={print}>
          <Printer aria-hidden="true" className="size-5" />
          הדפסה
        </button>
        <button type="button" className={actionClass} disabled={!ready || busy !== null} onClick={() => void download('pdf')}>
          <FileDown aria-hidden="true" className="size-5" />
          {busy === 'pdf' ? 'מכינים את הקובץ…' : 'שמירה כ-PDF'}
        </button>
      </div>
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
