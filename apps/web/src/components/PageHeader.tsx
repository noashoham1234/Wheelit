import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Accessibility, Plus } from 'lucide-react';
import { buttonClass } from './ui.ts';

/**
 * The page title row. `mainAction` (review 2026-12-09) = the page's one main button: always on the
 * left of the title row, never wrapped under it. `actions` = other buttons (chair page, forms),
 * which may wrap under the title as before.
 */
export function PageHeader({
  title,
  description,
  actions,
  mainAction,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  mainAction?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-4 sm:mb-6" data-page-header>
      <div className="flex w-full min-w-0 items-center justify-between gap-3 sm:w-auto sm:flex-1">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-navy-950 sm:text-3xl">{title}</h1>
          {description ? <p className="mt-1 text-navy-600">{description}</p> : null}
        </div>
        {mainAction ? (
          <div className="shrink-0" data-header-main>
            {mainAction}
          </div>
        ) : null}
      </div>
      {/* items-start: every button keeps its own height (a full-width hint line may follow them). */}
      {actions ? <div className="flex flex-wrap items-start gap-2">{actions}</div> : null}
    </div>
  );
}

/**
 * A page's main "add" button: the full text from `sm`, "+ הוספה" on a narrow phone – the full
 * text stays the accessible name (screen readers, tests).
 */
/** A wheelchair with a small + ("הוספת כיסאות", 2026-12-22) – says what the button adds. */
export function AddChairIcon({ className = 'size-5' }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`relative inline-flex shrink-0 ${className}`}>
      <Accessibility className="size-full" />
      <Plus className="absolute -end-1.5 -top-1.5 size-3 rounded-full bg-navy-900" strokeWidth={3.5} />
    </span>
  );
}

export function HeaderAction({ label, onClick, to, icon }: { label: string; onClick?: () => void; to?: string; icon?: ReactNode }) {
  const content = (
    <>
      {icon ?? <Plus aria-hidden="true" className="size-5" />}
      <span className="sm:hidden" aria-hidden="true">
        הוספה
      </span>
      <span className="max-sm:sr-only">{label}</span>
    </>
  );
  const className = `${buttonClass('primary')} whitespace-nowrap`;
  return to ? (
    <Link to={to} className={className}>
      {content}
    </Link>
  ) : (
    <button type="button" className={className} onClick={onClick}>
      {content}
    </button>
  );
}
