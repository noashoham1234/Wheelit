import type { ReactNode } from 'react';

/** One of "החלפה · למחסן · לתיקון / חזר מתיקון" – the same in the patient window, on the patient page and on the chair page. */
export function ChairButton({ icon, label, onClick, testId, disabled }: { icon: ReactNode; label: string; onClick: () => void; testId: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-chair-action={testId}
      className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-navy-200 bg-white px-1 text-sm font-semibold whitespace-nowrap text-navy-900 hover:bg-navy-50 disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span aria-hidden="true" className="text-teal-800">
        {icon}
      </span>
      {label}
    </button>
  );
}

const GRID_COLS = ['', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3'] as const;

/** The buttons as equal parts of one row, named for screen readers ("פעולות על הכיסא WC-…"). */
export function ChairButtonGroup({ assetCode, children }: { assetCode: string; children: ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <div role="group" aria-label={`פעולות על הכיסא ${assetCode}`} className={`grid gap-2 ${GRID_COLS[Math.min(children.length, 3)]}`}>
      {children}
    </div>
  );
}
