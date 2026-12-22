import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthStateForTests } from '../auth/session.ts';
import { MyDepartmentsToggle } from '../components/MyDepartmentsToggle.tsx';
import { useMyDepartments, type MyDepartmentsScreen } from './myDepartments.ts';

const physio = { id: 'u1', fullName: 'דנה הדגמה', role: 'physiotherapist', mustChangePassword: false, departmentIds: ['d-sapir', 'd-odem'] } as const;

function Screen({ screen: name }: { screen: MyDepartmentsScreen }) {
  const state = useMyDepartments(name);
  return (
    <>
      <MyDepartmentsToggle state={state} />
      <p data-testid="filter">{state.departmentIds ? state.departmentIds.join(',') : 'הכול'}</p>
    </>
  );
}

describe('"המחלקות שלי" (a display preference)', () => {
  beforeEach(() => {
    // A small in-memory storage (the choice is kept per screen in localStorage).
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
    });
  });
  afterEach(() => {
    setAuthStateForTests({ status: 'loading' });
    vi.unstubAllGlobals();
  });

  it('a physiotherapist with stars sees their own by default, can switch, and the screen remembers', async () => {
    setAuthStateForTests({ status: 'authenticated', user: physio });
    const { unmount } = render(<Screen screen="locations" />);
    expect(screen.getByTestId('filter')).toHaveTextContent('d-sapir,d-odem');
    expect(screen.getByRole('button', { name: 'המחלקות שלי' })).toHaveAttribute('aria-pressed', 'true');
    // ONE button (2026-12-22): pressing it again shows every department.
    await userEvent.click(screen.getByRole('button', { name: 'המחלקות שלי' }));
    expect(screen.getByRole('button', { name: 'המחלקות שלי' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: 'כל המחלקות' })).toBeNull();
    expect(screen.getByTestId('filter')).toHaveTextContent('הכול');
    unmount();
    // Remembered.
    render(<Screen screen="locations" />);
    expect(screen.getByTestId('filter')).toHaveTextContent('הכול');
  });

  it('managers, management and physiotherapists without departments see everything, with no switch', () => {
    for (const user of [
      { ...physio, role: 'physio_manager' as const },
      { ...physio, role: 'management' as const },
      { ...physio, departmentIds: [] },
    ]) {
      setAuthStateForTests({ status: 'authenticated', user });
      const { unmount } = render(<Screen screen="locations" />);
      expect(screen.getByTestId('filter')).toHaveTextContent('הכול');
      expect(screen.queryByRole('button', { name: 'המחלקות שלי' })).toBeNull();
      unmount();
    }
  });
});
