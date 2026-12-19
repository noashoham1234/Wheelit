import {
  addChairsSchema,
  assetCodeRanges,
  formatSeatSize,
  MAX_CHAIRS_PER_ADDITION,
  requestsReceivedText,
  type ChairAdditionView,
  type ReceiptSuggestion,
} from '@galgalook/shared';
import { FileSpreadsheet, PenLine, Plus, Printer, ScanText, Trash2 } from 'lucide-react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { newIdempotencyKey, useAddChairs } from '../../api/additions.ts';
import { useCatalogs } from '../../api/hooks.ts';
import { ApiError } from '../../api/http.ts';
import { useReceiptReading } from '../../api/settings.ts';
import { useCan } from '../../auth/useCan.ts';
import { Field } from '../../components/Field.tsx';
import { PageHeader } from '../../components/PageHeader.tsx';
import { buttonClass, cardClass, inputClass } from '../../components/ui.ts';
import { focusFirstError } from '../../lib/focusError.ts';
import { todayIsoDate } from '../../lib/format.ts';
import { StorageChoice } from '../assignments/AssignmentFields.tsx';
import { NewPrivateChairForm } from '../wheelchairs/WheelchairFormPage.tsx';
import { ChairImportDialog } from './ChairImportDialog.tsx';
import { RequestChoice } from './RequestChoice.tsx';
import { ReceiptFilledBanner, ReceiptKeptNote, ReceiptScanButton } from './ScanParts.tsx';
import { AppSelect } from '../../components/AppSelect.tsx';
import { SCREENS } from '../../app/screens.ts';

type Errors = Record<string, string>;
const toErrors = (issues: ReadonlyArray<{ path: string | ReadonlyArray<PropertyKey>; message: string }>): Errors => {
  const errors: Errors = {};
  for (const i of issues) errors[typeof i.path === 'string' ? i.path : i.path.map(String).join('.')] ??= i.message;
  return errors;
};

interface Line {
  key: number;
  modelId: string;
  seatSizeId: string;
  quantity: string;
  /** "יצרן" (optional) for every chair of the line. */
  manufacturer: string;
  /** The waiting requests these chairs answer (2026-12-17). */
  requestIds: string[];
  /** The text of the order document line this was filled from. */
  fromDocument?: string;
}

const count = (q: string) => Math.min(MAX_CHAIRS_PER_ADDITION, Math.max(0, Math.trunc(Number(q) || 0)));

function WayCard({ icon, title, hint, chosen, onClick }: { icon: ReactNode; title: string; hint: string; chosen: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onClick}
      className={`flex min-h-20 items-center gap-3 rounded-xl border-2 p-4 text-start ${chosen ? 'border-teal-700 bg-teal-50' : 'border-navy-200 bg-white hover:bg-navy-50'}`}
    >
      {icon}
      <span>
        <span className="block text-lg font-bold text-navy-950">{title}</span>
        <span className="block text-sm text-navy-600">{hint}</span>
      </span>
    </button>
  );
}

/**
 * "הוספת כיסאות" (2026-12-07; replaces "הוספת כיסא" in the chair list – the institution orders in its own
 * system): by hand, from a scanned order document (only when the server has a reader), or from a CSV
 * (Excel) file. Several models at once (model, size, quantity, manufacturer); one storage room; the
 * acquisition date (today by default, any date allowed); notes. At the end: the codes and "הדפסת ברקודים".
 * 2026-12-08: no serial numbers; "של מי הכיסא" first – a private chair is one chair for its owner (the
 * chair form's fields, NewPrivateChairForm).
 */
export function AddChairsPage() {
  // Management adds chairs too (2026-12-15) – but only institution chairs (a private chair is assigned to
  // its owner at once) and without printing; the single-chair form needs chairs.edit.
  const canEditChairs = useCan('chairs.edit');
  const canPrint = useCan('labels.print');
  const catalogs = useCatalogs();
  const reading = useReceiptReading();
  const add = useAddChairs();
  const navigate = useNavigate();
  const nextKey = useRef(1);
  const newLine = (): Line => ({ key: nextKey.current++, modelId: '', seatSizeId: '', quantity: '1', manufacturer: '', requestIds: [] });
  const [way, setWay] = useState<'manual' | 'scan'>('manual');
  const [importing, setImporting] = useState(false);
  const [key, setKey] = useState(newIdempotencyKey);
  const [lines, setLines] = useState<Line[]>(() => [newLine()]);
  const [storageLocationId, setStorage] = useState<string | null>(null);
  const [receivedOn, setReceivedOn] = useState(todayIsoDate());
  const [note, setNote] = useState('');
  const [scan, setScan] = useState<{ suggestion: ReceiptSuggestion; file: string | null } | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [ownership, setOwnership] = useState<'institution' | 'private'>('institution');
  const [done, setDone] = useState<ChairAdditionView | null>(null);

  const clear = (k: string) => setErrors((e) => (e[k] ? { ...e, [k]: '' } : e));
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const applyScan = (suggestion: ReceiptSuggestion, file: string) => {
    setScan({ suggestion, file });
    const fromDocument = suggestion.lines.map(
      (l): Line => ({
        key: nextKey.current++,
        modelId: l.modelId ?? '',
        seatSizeId: l.seatSizeId ?? '',
        quantity: String(l.quantity ?? 1),
        manufacturer: '',
        requestIds: [],
        fromDocument: l.description,
      }),
    );
    setLines((ls) => [...ls.filter((l) => l.modelId || l.seatSizeId), ...fromDocument].slice(0, 50));
    setErrors({});
  };

  const submit = async () => {
    const input = {
      idempotencyKey: key,
      storageLocationId: storageLocationId ?? '',
      receivedOn,
      note,
      lines: lines.map((l) => ({ modelId: l.modelId, seatSizeId: l.seatSizeId, quantity: l.quantity, manufacturer: l.manufacturer, requestIds: l.requestIds })),
      receiptFile: scan?.file ?? null,
    };
    const parsed = addChairsSchema.safeParse(input);
    if (!parsed.success) {
      setErrors(toErrors(parsed.error.issues));
      return focusFirstError();
    }
    try {
      setDone(await add.mutateAsync(input));
      window.scrollTo(0, 0);
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.length) setErrors(toErrors(e.fieldErrors));
      else setErrors({ form: e instanceof ApiError ? e.message : 'ההוספה נכשלה. נסו שוב.' });
      focusFirstError();
    }
  };

  const restart = () => {
    setDone(null);
    setKey(newIdempotencyKey());
    setLines([newLine()]);
    setScan(null);
    setNote('');
    setErrors({});
  };


  if (done) {
    return (
      <>
        <PageHeader title={`נוספו ${done.totalChairs === 1 ? 'כיסא אחד' : `${done.totalChairs} כיסאות`}`} />
        <section className={`${cardClass} space-y-4 p-4 sm:p-6`} data-addition-done>
          <p className="text-navy-800">
            הוספה <span className="ltr-nums">{done.additionNumber}</span> · {done.storageLocationName}
          </p>
          <ul className="space-y-2">
            {done.lines.map((l) => (
              <li key={l.id} className="rounded-lg border border-navy-100 p-3">
                <p className="font-semibold text-navy-950">
                  {l.modelName} · <span className="ltr-nums">{l.seatSizeLabel}</span> × <span className="ltr-nums">{l.quantity}</span>
                </p>
                <p className="ltr-nums text-navy-800" dir="ltr" data-addition-codes>
                  {assetCodeRanges(l.chairs.map((c) => c.assetNumber))}
                </p>
              </li>
            ))}
          </ul>
          {requestsReceivedText(done.requestsReceived) ? (
            <p className="font-semibold text-teal-900" data-requests-received>
              {requestsReceivedText(done.requestsReceived)} – המבקשים קיבלו הודעה בפעמון.
            </p>
          ) : null}
          <p className="text-navy-700">הכיסאות זמינים במחסן. כדאי להדביק על כל כיסא את הברקוד שלו.</p>
          <div className="flex flex-wrap gap-2">
            {canPrint ? (
              <button type="button" className={buttonClass('primary')} onClick={() => navigate(`/labels?chairs=${done.chairIds.join(',')}`)}>
                <Printer aria-hidden="true" className="size-5" />
                הדפסת ברקודים
              </button>
            ) : null}
            <button type="button" className={buttonClass('secondary')} onClick={restart}>
              הוספה נוספת
            </button>
          </div>
        </section>
      </>
    );
  }

  const models = catalogs.data?.models.filter((m) => m.active) ?? [];
  const sizes = catalogs.data?.seatSizes.filter((s) => s.active) ?? [];
  const total = lines.reduce((s, l) => s + count(l.quantity), 0);

  return (
    <>
      <PageHeader title={SCREENS.addChairs.label} />
      <section aria-label="איך מוסיפים" className="mb-6 space-y-3">
        <div className={`grid gap-3 ${reading ? 'md:grid-cols-3' : 'md:grid-cols-2'}`} data-addition-ways>
          <WayCard icon={<PenLine aria-hidden="true" className="size-8 shrink-0 text-teal-700" />} title="ידני" hint="דגם, מידה, כמות ומחסן" chosen={way === 'manual'} onClick={() => setWay('manual')} />
          {reading ? (
            <WayCard
              icon={<ScanText aria-hidden="true" className="size-8 shrink-0 text-teal-700" />}
              title="סריקת קובץ ההזמנה"
              hint="צילום או PDF – ממלא דגמים, מידות וכמויות לבדיקה"
              chosen={way === 'scan'}
              onClick={() => setWay('scan')}
            />
          ) : null}
          <WayCard
            icon={<FileSpreadsheet aria-hidden="true" className="size-8 shrink-0 text-teal-700" />}
            title="ייבוא מקובץ אקסל"
            hint="רשימת כיסאות בקובץ CSV"
            chosen={false}
            onClick={() => setImporting(true)}
          />
        </div>
        {canEditChairs ? (
          <Link to="/wheelchairs/new" className="inline-block text-sm text-teal-800 underline underline-offset-2">
            הוספת כיסא בודד עם כל הפרטים (משענות, כיסא פרטי…)
          </Link>
        ) : null}
      </section>

      {way === 'manual' && canEditChairs ? (
        <fieldset className={`${cardClass} mb-4 p-4 sm:p-6`} data-addition-ownership>
          <legend className="sr-only">של מי הכיסא</legend>
          <p className="mb-2 font-medium text-navy-900">
            של מי הכיסא <span className="text-red-700" aria-hidden="true">*</span>
          </p>
          <div className="flex flex-wrap gap-x-6">
            {(
              [
                ['institution', 'של המוסד'],
                ['private', 'פרטי (של מטופל/ת)'],
              ] as const
            ).map(([value, label]) => (
              <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2 text-navy-900">
                <input type="radio" name="addition-ownership" className="size-5 accent-teal-700" checked={ownership === value} onChange={() => setOwnership(value)} />
                {label}
              </label>
            ))}
          </div>
          <p className="mt-1 text-sm text-navy-600">
            {ownership === 'private' ? 'כיסא פרטי נוסף אחד-אחד ומשויך מיד לבעלים שלו/ה.' : 'קודי הכיסאות ניתנים אוטומטית ומוצגים בסיכום.'}
          </p>
        </fieldset>
      ) : null}
      {way === 'manual' && ownership === 'private' ? (
        catalogs.data ? (
          <NewPrivateChairForm catalogs={catalogs.data} />
        ) : null
      ) : (
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void submit();
        }}
        noValidate
        className={`${cardClass} space-y-5 p-4 sm:p-6`}
        data-addition-form
      >
        {way === 'scan' ? (
          <>
            <ReceiptScanButton onRead={applyScan} />
            {scan ? (
              <ReceiptFilledBanner suggestion={scan.suggestion}>
                {scan.file ? <ReceiptKeptNote what="ההוספה" onRemove={() => setScan({ ...scan, file: null })} /> : null}
              </ReceiptFilledBanner>
            ) : null}
          </>
        ) : null}

        <fieldset className="space-y-3" data-invalid={errors.lines ? 'true' : undefined}>
          <legend className="mb-1 text-lg font-bold text-navy-950">מה מוסיפים</legend>
          {lines.map((line, i) => {
            const err = (k: string) => errors[`lines.${i}.${k}`] || undefined;
            return (
              <div key={line.key} data-addition-line={i} className="space-y-3 rounded-lg border border-navy-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-navy-900">דגם {i + 1}</h3>
                  {lines.length > 1 ? (
                    <button
                      type="button"
                      className={buttonClass('ghost', 'min-h-10 px-2 text-red-700')}
                      aria-label={`הסרת דגם ${i + 1}`}
                      onClick={() => {
                        setLines((ls) => ls.filter((_, j) => j !== i));
                        setErrors({});
                      }}
                    >
                      <Trash2 aria-hidden="true" className="size-5" />
                    </button>
                  ) : null}
                </div>
                {line.fromDocument ? (
                  <p className={`text-sm ${line.modelId && line.seatSizeId ? 'text-navy-600' : 'font-medium text-amber-900'}`} data-document-line>
                    בקובץ: {line.fromDocument}
                    {line.modelId && line.seatSizeId ? '' : ' – יש לבחור דגם ומידה'}
                  </p>
                ) : null}
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <Field label="דגם" required error={err('modelId')}>
                    {(p) => (
                      <AppSelect
                        {...p}
                        value={line.modelId}
                        onChange={(v) => {
                          setLine(i, { modelId: v, requestIds: [] });
                          clear(`lines.${i}.modelId`);
                        }}
                        placeholder="בחירה"
                        options={models.map((m) => ({ value: m.id, label: m.name }))}
                      />
                    )}
                  </Field>
                  <Field label="מידה" required error={err('seatSizeId')}>
                    {(p) => (
                      <AppSelect
                        {...p}
                        value={line.seatSizeId}
                        onChange={(v) => {
                          setLine(i, { seatSizeId: v, requestIds: [] });
                          clear(`lines.${i}.seatSizeId`);
                        }}
                        placeholder="בחירה"
                        options={sizes.map((s) => ({ value: s.id, label: formatSeatSize(s) }))}
                      />
                    )}
                  </Field>
                  <Field label="כמות" required error={err('quantity')}>
                    {(p) => (
                      <input
                        {...p}
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={MAX_CHAIRS_PER_ADDITION}
                        value={line.quantity}
                        onChange={(e) => {
                          setLine(i, { quantity: e.target.value });
                          clear(`lines.${i}.quantity`);
                          clear(`lines.${i}.requestIds`);
                          clear('lines');
                        }}
                        className={`${inputClass} ltr-nums`}
                      />
                    )}
                  </Field>
                  <Field label="יצרן (רשות)" error={err('manufacturer')}>
                    {(p) => <input {...p} value={line.manufacturer} onChange={(e) => setLine(i, { manufacturer: e.target.value })} className={inputClass} autoComplete="off" />}
                  </Field>
                </div>
                <RequestChoice
                  modelId={line.modelId}
                  seatSizeId={line.seatSizeId}
                  max={count(line.quantity)}
                  value={line.requestIds}
                  taken={lines.filter((l) => l.key !== line.key).flatMap((l) => l.requestIds)}
                  onChange={(requestIds) => {
                    setLine(i, { requestIds });
                    clear(`lines.${i}.requestIds`);
                  }}
                  error={err('requestIds')}
                />
              </div>
            );
          })}
          {errors.lines ? <p className="text-sm font-medium text-red-700">{errors.lines}</p> : null}
          <button type="button" className={buttonClass('secondary')} onClick={() => setLines((ls) => [...ls, newLine()])} disabled={lines.length >= 50}>
            <Plus aria-hidden="true" className="size-5" />
            הוספת דגם
          </button>
        </fieldset>

        <StorageChoice
          legend="לאיזה מחסן?"
          value={storageLocationId}
          onChange={(id) => {
            setStorage(id);
            clear('storageLocationId');
          }}
          error={errors.storageLocationId || null}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="תאריך רכישה" required hint="היום, או תאריך מוקדם או מאוחר יותר" error={errors.receivedOn || undefined}>
            {(p) => (
              <input
                {...p}
                type="date"
                value={receivedOn}
                onChange={(e) => {
                  setReceivedOn(e.target.value);
                  clear('receivedOn');
                }}
                className={inputClass}
              />
            )}
          </Field>
          <Field label="הערות (רשות)" hint="נשמרות בכל אחד מהכיסאות" error={errors.note || undefined}>
            {(p) => <input {...p} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} autoComplete="off" />}
          </Field>
        </div>

        {errors.form ? (
          <p role="alert" data-invalid="true" className="font-medium text-red-700">
            {errors.form}
          </p>
        ) : null}
        <div className="flex justify-end">
          <button type="submit" className={buttonClass('primary')} disabled={add.isPending}>
            {add.isPending ? 'מוסיפים…' : total > 0 ? `הוספת ${total === 1 ? 'כיסא אחד' : `${total} כיסאות`}` : 'הוספה'}
          </button>
        </div>
      </form>
      )}
      {importing ? <ChairImportDialog onClose={() => setImporting(false)} /> : null}
    </>
  );
}
