import { Star } from 'lucide-react';
import { ApiError } from '../../api/http.ts';
import { setMyDepartments } from '../../auth/session.ts';
import { useToast } from '../../components/toast-context.ts';
import { useMyDepartments } from '../../lib/myDepartments.ts';

/**
 * Marking a department as "המחלקה שלי" (2026-12-22: on the department page, in its colored title – no longer on
 * the rows of "מחלקות"). Only for those who may star today (physiotherapists); the stars are saved on the server.
 */
export function MyDepartmentStarButton({ departmentId, name }: { departmentId: string; name: string }) {
  const myDepartments = useMyDepartments('locations');
  const toast = useToast();
  if (!myDepartments.canStar) return null;
  const starred = myDepartments.starred.includes(departmentId);
  const toggle = async () => {
    const next = starred ? myDepartments.starred.filter((d) => d !== departmentId) : [...myDepartments.starred, departmentId];
    try {
      await setMyDepartments(next);
      toast.show(starred ? `${name} הוסרה מהמחלקות שלך.` : `${name} נוספה למחלקות שלך.`, 'success');
    } catch (error) {
      toast.show(error instanceof ApiError ? error.message : 'השמירה נכשלה. נסו שוב.', 'error');
    }
  };
  return (
    <button
      type="button"
      aria-pressed={starred}
      onClick={() => void toggle()}
      data-star={starred ? 'on' : 'off'}
      className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-white px-3 text-sm font-semibold whitespace-nowrap text-amber-900 shadow hover:bg-white/90"
    >
      <Star aria-hidden="true" className="size-4 text-amber-500" fill={starred ? 'currentColor' : 'none'} strokeWidth={starred ? 1.5 : 2} />
      {starred ? 'המחלקה שלי' : 'סימון כמחלקה שלי'}
    </button>
  );
}
