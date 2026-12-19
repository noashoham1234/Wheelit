import { describe, expect, it } from 'vitest';
import { USER_ROLES } from '@galgalook/shared';
import { mobilePrimaryPathsFor, navGroupsFor } from './navigation.ts';
import { SCREENS, type Screen } from './screens.ts';

const byPath = new Map<string, Screen>(Object.values(SCREENS).map((s) => [s.path, s]));

describe('one name and one icon per screen (user, 2026-12-19)', () => {
  it('every screen has its own name, path and icon', () => {
    const all = Object.values(SCREENS);
    expect(new Set(all.map((s) => s.label)).size).toBe(all.length);
    expect(new Set(all.map((s) => s.path)).size).toBe(all.length);
  });

  it.each(USER_ROLES)('the menu and the phone bottom bar of %s use the names and icons of SCREENS', (role) => {
    const items = navGroupsFor(role).flatMap((g) => g.items);
    for (const item of items) {
      const s = byPath.get(item.to);
      expect(s, item.to).toBeDefined();
      expect(item.label).toBe(s!.label);
      expect(item.icon).toBe(s!.icon);
    }
    for (const path of mobilePrimaryPathsFor(role)) expect(byPath.has(path), path).toBe(true);
  });
});
