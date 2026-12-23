import { useQuery } from '@tanstack/react-query';
import { formatReportDate, type AccessibilityStatementInfo } from '@galgalook/shared';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router';
import { rawRequest } from '../../api/http.ts';
import { BrandLogo } from '../../components/BrandLogo.tsx';
import { cardClass } from '../../components/ui.ts';

/**
 * "הצהרת נגישות" (6c, user decision 2026-12-08): a public page (no login – it is linked from the
 * login screen and from the menu). The institution's accessibility coordinator comes from "הגדרות
 * מוסד"; the server sends only the institution name and the coordinator.
 */
export function AccessibilityStatementPage() {
  const info = useQuery({
    queryKey: ['accessibility-statement'],
    queryFn: () => rawRequest<AccessibilityStatementInfo>('/settings/accessibility'),
    staleTime: 5 * 60_000,
  });
  const institution = info.data?.institutionName ?? null;
  const coordinator = info.data?.coordinator ?? null;
  const hasCoordinator = Boolean(coordinator && (coordinator.name || coordinator.phone || coordinator.email));
  const h2 = 'mb-2 mt-6 text-lg font-bold text-navy-950';

  return (
    <main id="main" className="min-h-dvh bg-[#f8fafc] px-4 py-8">
      <div className="mx-auto max-w-3xl">
        <div className="mb-6 flex items-center gap-3">
          <BrandLogo className="h-12" />
        </div>
        <article className={`${cardClass} p-6 leading-relaxed text-navy-900 sm:p-8`} aria-labelledby="statement-title" data-accessibility-statement>
          <h1 id="statement-title" className="text-2xl font-bold text-navy-950">
            הצהרת נגישות
          </h1>
          <p className="mt-3">
            Wheelit היא מערכת לניהול כיסאות גלגלים ולשיוך שלהם למטופלים{institution ? ` ב${institution}` : ''}. המערכת משמשת את צוות המוסד, במחשב
            ובטלפון.
          </p>

          <h2 className={h2}>רמת הנגישות</h2>
          <p>
            המערכת נבנתה והותאמה כדי לעמוד ברמה AA של תקן ישראלי 5568 (&quot;קווים מנחים לנגישות תכנים באינטרנט&quot;), המבוסס על הנחיות WCAG 2.0 של
            ארגון W3C.
          </p>

          <h2 className={h2}>מה הותאם</h2>
          <ul className="list-disc space-y-1 ps-6">
            <li>אפשר לעבוד עם המקלדת בלבד: קישור &quot;דילוג לתוכן הראשי&quot; בראש כל מסך, מעבר בין חלונות ותפריטים, וסגירת חלון במקש Esc.</li>
            <li>לכל שדה בטופס יש שם ברור. הודעת שגיאה מוקראת, והסמן עובר לשדה הראשון שיש בו בעיה.</li>
            <li>המבנה של כל מסך – כותרות, טבלאות, רשימות ותפריטים – מסומן כך שקוראי מסך יכולים להציג אותו.</li>
            <li>הטקסט הבסיסי גדול מהרגיל, ואפשר להגדיל את התצוגה עד 200% בהגדלת הדפדפן בלי לאבד תוכן.</li>
            <li>הצבעים עומדים ביחס הניגודיות הנדרש, ומצב של כיסא תמיד כתוב במילים, לא רק בצבע.</li>
            <li>לכל תרשים יש טבלה עם אותם נתונים.</li>
            <li>
              לכל פעולה בגרירה או בהחלקה יש דרך נוספת בתפריט הפעולות (⋮), ולסריקת ברקוד במצלמה יש תמיד אפשרות להקליד את קוד הכיסא.
            </li>
            <li>דוחות שנשמרים כקובץ PDF הם קבצים נגישים, עם מבנה של כותרות וטבלאות.</li>
          </ul>

          <h2 className={h2}>הסתייגויות</h2>
          <p>
            כרטיסי השם ומדבקות הברקוד נועדו להדפסה על נייר, והתצוגה המקדימה שלהם במסך היא תמונה. השמות שעל הכרטיסים מופיעים גם ברשימה שליד התצוגה המקדימה.
            אם נתקלתם בקושי בשימוש במערכת, נשמח לשמוע ולתקן.
          </p>

          <h2 className={h2}>בדיקת הנגישות</h2>
          <p>
            הנגישות נבדקה ב-<span className="ltr-nums">{formatReportDate(info.data?.reviewedOn ?? '2026-12-09')}</span>: בדיקה אוטומטית של כל המסכים,
            במחשב ובטלפון, ובדיקה של עבודה עם מקלדת.
          </p>

          <h2 className={h2}>רכז/ת הנגישות</h2>
          {info.isPending ? (
            <p>טוען…</p>
          ) : hasCoordinator ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1" data-coordinator>
              {coordinator?.name ? (
                <>
                  <dt className="font-semibold">שם</dt>
                  <dd>{coordinator.name}</dd>
                </>
              ) : null}
              {coordinator?.phone ? (
                <>
                  <dt className="font-semibold">טלפון</dt>
                  <dd>
                    <a href={`tel:${coordinator.phone.replace(/[^\d+]/g, '')}`} className="ltr-nums text-teal-800 underline underline-offset-2">
                      {coordinator.phone}
                    </a>
                  </dd>
                </>
              ) : null}
              {coordinator?.email ? (
                <>
                  <dt className="font-semibold">דוא&quot;ל</dt>
                  <dd>
                    <a href={`mailto:${coordinator.email}`} dir="ltr" className="text-teal-800 underline underline-offset-2">
                      {coordinator.email}
                    </a>
                  </dd>
                </>
              ) : null}
            </dl>
          ) : (
            <p data-no-coordinator>פרטי רכז/ת הנגישות עוד לא הוזנו. בינתיים אפשר לפנות להנהלת המוסד.</p>
          )}

          <p className="mt-6 text-sm text-navy-600">
            ההצהרה עודכנה ב-<span className="ltr-nums">{formatReportDate(info.data?.reviewedOn ?? '2026-12-09')}</span>.
          </p>
        </article>
        <p className="mt-6">
          <Link to="/" className="inline-flex items-center gap-1.5 font-medium text-teal-800 underline underline-offset-2 hover:text-teal-950">
            <ArrowRight aria-hidden="true" className="size-4" />
            חזרה ל-Wheelit
          </Link>
        </p>
      </div>
    </main>
  );
}
