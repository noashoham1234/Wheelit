import { Star } from 'lucide-react';
import type { MyDepartments } from '../lib/myDepartments.ts';

/**
 * ONE button "המחלקות שלי" with a star (2026-12-22, replaces the two buttons "המחלקות שלי" / "כל המחלקות"):
 * pressed (light orange) = only the starred departments; not pressed = all of them, the starred first. Not shown
 * when nothing is starred. The choice is remembered (`useMyDepartments`).
 */
export function MyDepartmentsToggle({ state, className = '' }: { state: MyDepartments; className?: string }) {
  if (!state.available) return null;
  return (
    <button
      type="button"
      aria-pressed={state.mine}
      onClick={() => state.setMine(!state.mine)}
      data-my-departments
      className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-semibold whitespace-nowrap ${
        state.mine ? 'border-amber-500 bg-amber-50 text-amber-900' : 'border-navy-200 bg-white text-navy-900 hover:bg-navy-50'
      } ${className}`}
    >
      <Star aria-hidden="true" className="size-4 text-amber-500" fill="currentColor" strokeWidth={1.5} />
      המחלקות שלי
    </button>
  );
}
