import { chairQrLink } from '@galgalook/shared';
import { ChevronLeft, ChevronRight, Printer, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { fileOutput } from '../../adapters/files.ts';
import { useQrLabelChairs } from '../../api/hooks.ts';
import { useQrLinkBase } from '../../api/settings.ts';
import { Field } from '../../components/Field.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { buttonClass, cardClass } from '../../components/ui.ts';
import { PagePreview } from '../../labels/PagePreview.tsx';
import { PrintPages } from '../../labels/PrintPages.tsx';
import { layoutQrLabels, QR_LABEL_TEMPLATES, qrTemplateById } from '../../labels/qrLabels.ts';
import { AppSelect } from '../../components/AppSelect.tsx';

/** QR labels for the chairs in the address (?chairs=id,id…). */
export function QrLabelsSection({
  ids,
  templateId,
  onTemplateChange,
  onRemove,
}: {
  ids: string[];
  templateId: string;
  onTemplateChange: (id: string) => void;
  /** Takes one chair out of this print. */
  onRemove: (id: string) => void;
}) {
  const chairs = useQrLabelChairs(ids);
  const base = useQrLinkBase();
  const template = qrTemplateById(templateId);
  const [pageIndex, setPageIndex] = useState(0);

  // Chairs taken out are dropped at once (the address changes, the old answer stays until reloaded).
  const wanted = useMemo(() => new Set(ids), [ids]);
  const found = useMemo(() => chairs.data?.filter((c) => wanted.has(c.id)) ?? [], [chairs.data, wanted]);
  const pages = useMemo(
    () => layoutQrLabels(found.map((c) => ({ assetCode: c.assetCode, link: chairQrLink(base, c.qrToken) })), template),
    [found, base, template],
  );

  if (ids.length === 0) {
    return (
      <section className={cardClass}>
        <EmptyState
          title="לא נבחרו כיסאות או מטופלים להדפסה"
          description='ברקודים: ברשימת הכיסאות מסמנים כיסאות ולוחצים "הדפסת ברקודים". כרטיסי שם: בדף המטופל/ת או בחלון המטופל/ת בדף המחלקה.'
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Link to="/wheelchairs" className={buttonClass('primary')}>
                מעבר לרשימת הכיסאות
              </Link>
              <Link to="/locations" className={buttonClass('secondary')}>
                מעבר למחלקות
              </Link>
            </div>
          }
        />
      </section>
    );
  }
  if (chairs.isPending) return <LoadingState label="טוען את הכיסאות שנבחרו…" />;
  if (chairs.isError) return <ErrorState onRetry={() => void chairs.refetch()} />;
  if (found.length === 0) {
    return (
      <section className={cardClass}>
        <EmptyState title="הכיסאות שנבחרו לא נמצאו" description="ייתכן שהקישור ישן. בחרו את הכיסאות מחדש ברשימה." />
      </section>
    );
  }

  const totalPages = pages.length;
  const shownPage = Math.min(pageIndex, totalPages - 1);
  const missing = wanted.size - found.length;

  return (
    <div className="grid gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="space-y-6">
        <section className={`${cardClass} space-y-4 p-4 sm:p-6`} aria-labelledby="qr-labels-title">
          <h2 id="qr-labels-title" className="text-lg font-bold text-navy-950">
            ברקודים לכיסאות
          </h2>
          <p className="text-navy-800">
            <strong className="ltr-nums">{found.length}</strong> {found.length === 1 ? 'מדבקה' : 'מדבקות'} ·{' '}
            <strong className="ltr-nums">{totalPages}</strong> {totalPages === 1 ? 'עמוד' : 'עמודים'}
          </p>
          <ul className="flex flex-wrap gap-1.5" aria-label="הכיסאות שיודפסו">
            {found.map((c) => (
              <li key={c.id} className="flex items-center rounded-full bg-navy-50 ps-3 ring-1 ring-navy-100">
                <span className="ltr-nums text-sm">{c.assetCode}</span>
                <button
                  type="button"
                  onClick={() => onRemove(c.id)}
                  className="flex size-9 items-center justify-center rounded-full text-navy-600 hover:bg-navy-100 hover:text-navy-950"
                  aria-label={`הסרת ${c.assetCode} מההדפסה`}
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              </li>
            ))}
          </ul>
          {missing > 0 ? (
            <p role="note" className="rounded-lg bg-amber-50 p-3 text-amber-900 ring-1 ring-amber-200">
              {missing} מהכיסאות שנבחרו לא נמצאו ולא יודפסו.
            </p>
          ) : null}

          <Field label="תבנית הדפסה" hint={template.description}>
            {(props) => (
              <AppSelect {...props} value={template.id} onChange={onTemplateChange} options={QR_LABEL_TEMPLATES.map((t) => ({ value: t.id, label: t.name }))} />
            )}
          </Field>

          {/* Bottom left of the box (after the 4R review). */}
          <div className="flex justify-end">
            <button type="button" className={buttonClass('primary')} onClick={() => fileOutput.printPage()}>
              <Printer aria-hidden="true" className="size-5" />
              הדפסה
            </button>
          </div>
        </section>

        {/* Printing tips: computers only (phones: preview, the chosen labels and "הדפסה"). */}
        <section className={`${cardClass} hidden p-4 sm:p-6 lg:block`} aria-labelledby="qr-labels-tips">
          <h2 id="qr-labels-tips" className="mb-3 text-lg font-bold text-navy-950">
            איך מדפיסים ומדביקים
          </h2>
          <ul className="list-disc space-y-2 ps-5 text-navy-800">
            <li>
              בחלון ההדפסה בוחרים נייר A4 ו<strong>גודל אמיתי (100%)</strong>, בלי "התאמה לדף" / "Fit to page", כדי שהמדבקות לא יתכווצו.
            </li>
            <li>גוזרים לאורך הקווים המקווקווים. המרחק מהקו לקוד הוא שוליים בטוחים, כך ששום דבר חשוב לא ייחתך.</li>
            <li>
              מדביקים או מחברים את המדבקה על <strong>חלק קבוע של שלדת הכיסא</strong> (למשל המוט שמאחורי המשענת או מתחת למושב), לא על ריפוד,
              משענת או חלק שאפשר להוריד – ובמקום שקל לכוון אליו את הטלפון.
            </li>
            <li>בשלט מנוילן: מנילנים אחרי הגזירה ומחברים לשלדה באזיקון.</li>
            <li>מדבקה שנפגעה או אבדה: מדפיסים שוב מדף הכיסא (אותו קוד). אם יש חשש שמישהו לא מורשה צילם אותה, מנהל/ת פיזיותרפיה יכול/ה להחליף את הקוד.</li>
          </ul>
        </section>
      </div>

      {/* Phones: the preview first (after the 4R review). */}
      <section aria-labelledby="qr-preview-title" className="order-first space-y-3 lg:order-none">
        <h2 id="qr-preview-title" className="text-lg font-bold text-navy-950">
          תצוגה מקדימה
        </h2>
        <PagePreview page={pages[shownPage]!} />
        {totalPages > 1 ? (
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              className={buttonClass('ghost')}
              disabled={shownPage === 0}
              onClick={() => setPageIndex(shownPage - 1)}
              aria-label="העמוד הקודם"
            >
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
    </div>
  );
}
