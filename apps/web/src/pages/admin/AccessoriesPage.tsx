import { accessoryNameSchema, type AccessoryRow } from '@galgalook/shared';
import { Pencil, Power } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../../api/http.ts';
import { useAccessories, useAddAccessory, useUpdateAccessory } from '../../api/institution.ts';
import { useCan } from '../../auth/useCan.ts';
import { ActionMenu } from '../../components/ActionMenu.tsx';
import { Field } from '../../components/Field.tsx';
import { Modal, ModalBody, ModalFooter, modalFormClass } from '../../components/Modal.tsx';
import { HeaderAction, PageHeader } from '../../components/PageHeader.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.tsx';
import { useToast } from '../../components/toast-context.ts';
import { buttonClass, cardClass, inputClass } from '../../components/ui.ts';
import { focusFirstError } from '../../lib/focusError.ts';
import { SCREENS } from '../../app/screens.ts';

/** Add (no row) or rename (row) an accessory. */
function AccessoryDialog({ row, onClose }: { row: AccessoryRow | null; onClose: () => void }) {
  const add = useAddAccessory();
  const update = useUpdateAccessory();
  const toast = useToast();
  const [name, setName] = useState(row?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const pending = add.isPending || update.isPending;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = accessoryNameSchema.safeParse(name);
    if (!parsed.success) {
      setError(parsed.error.issues[0]!.message);
      return focusFirstError();
    }
    try {
      if (row) await update.mutateAsync({ id: row.id, input: { name: parsed.data } });
      else await add.mutateAsync(parsed.data);
      toast.show(row ? 'נשמר.' : `"${parsed.data}" נוסף.`, 'success');
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'השמירה נכשלה. נסו שוב.');
      focusFirstError();
    }
  };

  return (
    <Modal open onClose={onClose} title={row ? `שינוי שם: ${row.name}` : 'הוספת ציוד נלווה'}>
      <form onSubmit={(e) => void submit(e)} noValidate className={modalFormClass}>
        <ModalBody className="space-y-4 pt-2">
        <Field label="שם" required error={error ?? undefined}>
          {(p) => (
            <input
              {...p}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              className={inputClass}
              autoComplete="off"
              data-autofocus
            />
          )}
        </Field>
        {row && row.patients > 0 ? <p className="text-sm text-navy-600">השם החדש יופיע אצל כל המטופלים שיש להם את הציוד הזה.</p> : null}
        </ModalBody>
        <ModalFooter>
          <button type="button" className={buttonClass('secondary')} onClick={onClose}>
            ביטול
          </button>
          <button type="submit" className={buttonClass('primary')} disabled={pending}>
            {pending ? 'שומרים…' : 'שמירה'}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

const patientsLabel = (n: number) => (n === 0 ? 'אין מטופלים עם הציוד הזה' : n === 1 ? 'מטופל/ת אחד/ת' : `${n} מטופלים`);

/** "ציוד נלווה": the accessories catalog. Everyone sees it; the physio manager manages it. */
export function AccessoriesPage() {
  const list = useAccessories();
  const canManage = useCan('accessories.manage');
  const update = useUpdateAccessory();
  const toast = useToast();
  const [editing, setEditing] = useState<AccessoryRow | 'new' | null>(null);

  const setActive = async (row: AccessoryRow, active: boolean) => {
    try {
      await update.mutateAsync({ id: row.id, input: { active } });
      toast.show(active ? `"${row.name}" הופעל.` : `"${row.name}" הושבת.`, 'success');
    } catch (e) {
      toast.show(e instanceof ApiError ? e.message : 'הפעולה נכשלה. נסו שוב.', 'error');
    }
  };

  return (
    <>
      <PageHeader
        title={SCREENS.accessories.label}
        mainAction={canManage ? <HeaderAction label="הוספת ציוד" onClick={() => setEditing('new')} /> : null}
      />
      <section className={cardClass} aria-label="רשימת הציוד הנלווה">
        {list.isPending ? (
          <LoadingState />
        ) : list.isError ? (
          <ErrorState onRetry={() => void list.refetch()} />
        ) : list.data.length === 0 ? (
          <EmptyState title="הרשימה ריקה" description='הוסיפו ציוד בכפתור "הוספת ציוד".' />
        ) : (
          <ul className="divide-y divide-navy-100">
            {list.data.map((row) => (
              <li key={row.id} className={`flex items-center gap-3 px-4 py-3 ${row.active ? '' : 'bg-navy-50'}`}>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-navy-950">
                    {row.name}
                    {row.active ? null : (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-sm font-normal text-slate-700 ring-1 ring-slate-300 ring-inset">מושבת</span>
                    )}
                  </p>
                  <p className="text-sm text-navy-600">{patientsLabel(row.patients)}</p>
                </div>
                {canManage ? (
                  <ActionMenu
                    label={`פעולות עבור ${row.name}`}
                    items={[
                      { label: 'שינוי שם', icon: Pencil, onSelect: () => setEditing(row) },
                      row.active
                        ? { label: 'השבתה', icon: Power, danger: true, onSelect: () => void setActive(row, false) }
                        : { label: 'הפעלה מחדש', icon: Power, onSelect: () => void setActive(row, true) },
                    ]}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      {editing ? <AccessoryDialog row={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}
