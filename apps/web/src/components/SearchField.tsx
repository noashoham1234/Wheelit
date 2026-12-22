import { Search } from 'lucide-react';
import { useId, useState } from 'react';
import { searchText } from '../lib/searchText.ts';
import { inputClass } from './ui.ts';

/**
 * Every search box in the app. The box keeps exactly what is typed (so a space between
 * two words survives while typing), and reports only the trimmed text (`searchText`).
 * When the committed value changes from outside (e.g. "ניקוי הכול"), the box follows it
 * (only while the box is not in use – see below).
 */
export function SearchField({
  label,
  placeholder,
  value,
  onChange,
  id: givenId,
  className = 'flex flex-1 flex-col gap-1.5',
  hideLabel = false,
}: {
  label: string;
  /** The label only for screen readers (2026-12-22: "מחלקות" – the placeholder says it on screen). */
  hideLabel?: boolean;
  placeholder?: string;
  /** The committed (trimmed) search text. */
  value: string | undefined;
  onChange: (value: string | undefined) => void;
  id?: string;
  className?: string;
}) {
  const ownId = useId();
  const id = givenId ?? ownId;
  const [text, setText] = useState(value ?? '');
  /**
   * While the cursor is in the box, the box belongs to the person typing: a committed value
   * that arrives late (the chair list keeps it in the address, which updates a moment later)
   * must never put old text back. When the box is not in use, it follows outside changes
   * ("ניקוי הכול", a filter tag, the back button).
   */
  const [typing, setTyping] = useState(false);
  if (!typing && searchText(text) !== (value || undefined)) {
    const next = value ?? '';
    if (next !== text) setText(next);
  }
  return (
    <div className={className}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'font-medium text-navy-900'}>
        {label}
      </label>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-navy-400" />
        <input
          id={id}
          type="search"
          className={`${inputClass} ps-10`}
          placeholder={placeholder}
          value={text}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          onChange={(e) => {
            setText(e.target.value);
            onChange(searchText(e.target.value));
          }}
        />
      </div>
    </div>
  );
}
