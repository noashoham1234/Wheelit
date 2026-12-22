import { zodResolver } from '@hookform/resolvers/zod';
import { createPlaceSchema, defaultPlaceColor, type CreatePlaceInput } from '@galgalook/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiError } from '../../api/http.ts';
import { useAddPlace, useUpdatePlace } from '../../api/patients.ts';
import { Field } from '../../components/Field.tsx';
import { Modal, ModalBody, ModalFooter, modalFormClass } from '../../components/Modal.tsx';
import { PlaceColorPicker } from '../../components/PlaceColor.tsx';
import { useToast } from '../../components/toast-context.ts';
import { buttonClass, inputClass } from '../../components/ui.ts';
import { useFocusFirstError } from '../../lib/focusError.ts';

export type PlaceKind = 'departments' | 'storage';
/** No id = add; with an id = edit (from the place page since 2026-12-22). */
export type PlaceEditing = { kind: PlaceKind; id?: string; name?: string; floor?: string | null; color?: string };

export const PLACE_KIND_WORDS = {
  departments: { one: 'מחלקה', add: 'הוספת מחלקה' },
  storage: { one: 'מחסן', add: 'הוספת מחסן' },
} as const;

/** Add (no id) or edit (id) a department / storage room: name, floor and color. */
export function PlaceDialog({ editing, usedColors, onClose }: { editing: PlaceEditing; usedColors: string[]; onClose: () => void }) {
  const colorKind = editing.kind === 'departments' ? 'department' : 'storage';
  const [color, setColor] = useState(editing.color ?? defaultPlaceColor(colorKind, usedColors));
  const add = useAddPlace();
  const update = useUpdatePlace();
  const toast = useToast();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting, submitCount },
  } = useForm<CreatePlaceInput>({
    shouldFocusError: false,
    resolver: zodResolver(createPlaceSchema),
    defaultValues: { name: editing.name ?? '', floor: editing.floor ?? '' },
  });
  const word = PLACE_KIND_WORDS[editing.kind].one;

  useFocusFirstError(submitCount);

  const onSubmit = handleSubmit(async (values) => {
    const input = { name: values.name, floor: values.floor ?? null, color };
    try {
      if (editing.id) await update.mutateAsync({ kind: editing.kind, id: editing.id, input });
      else await add.mutateAsync({ kind: editing.kind, input });
      toast.show(editing.id ? 'נשמר.' : `${word} "${values.name}" נוספ${editing.kind === 'departments' ? 'ה' : ''}.`, 'success');
      onClose();
    } catch (error) {
      setError('name', { message: error instanceof ApiError ? error.message : 'השמירה נכשלה. נסו שוב.' });
    }
  });

  return (
    <Modal open onClose={onClose} title={editing.id ? `עריכת ${editing.name}` : PLACE_KIND_WORDS[editing.kind].add}>
      <form onSubmit={onSubmit} noValidate className={modalFormClass}>
        <ModalBody className="space-y-4 pt-2">
          <Field label={`שם ה${word}`} required error={errors.name?.message}>
            {(p) => <input {...p} {...register('name')} className={inputClass} autoComplete="off" data-autofocus />}
          </Field>
          <Field label="קומה" hint='רשות. למשל "2", "קרקע" או "מינוס 1".' error={errors.floor?.message}>
            {(p) => <input {...p} {...register('floor')} className={inputClass} autoComplete="off" />}
          </Field>
          <PlaceColorPicker kind={colorKind} value={color} onChange={setColor} />
          {editing.kind === 'departments' && !editing.id ? (
            <p className="text-sm text-navy-600">כל מחלקה היא גם מיקום: כיסאות של מטופלי המחלקה יוצגו במיקום הזה.</p>
          ) : null}
        </ModalBody>
        <ModalFooter>
          <button type="button" className={buttonClass('secondary')} onClick={onClose}>
            ביטול
          </button>
          <button type="submit" className={buttonClass('primary')} disabled={isSubmitting}>
            {isSubmitting ? 'שומרים…' : 'שמירה'}
          </button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/** "השבתה" / "הפעלה מחדש" of a place (never deleted – a place in use cannot be deactivated; the server says why). */
export function useSetPlaceActive() {
  const update = useUpdatePlace();
  const toast = useToast();
  return async (kind: PlaceKind, id: string, name: string, active: boolean) => {
    try {
      await update.mutateAsync({ kind, id, input: { active } });
      toast.show(active ? `"${name}" הופעל/ה.` : `"${name}" הושבת/ה.`, 'success');
    } catch (error) {
      toast.show(error instanceof ApiError ? error.message : 'הפעולה נכשלה. נסו שוב.', 'error');
    }
  };
}
