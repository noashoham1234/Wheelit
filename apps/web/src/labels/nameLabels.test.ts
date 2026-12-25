// @vitest-environment node
import type { NameLabelPatient } from '@galgalook/shared';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@galgalook/shared';
import { labelColors, labelInk, layoutNameLabels, NAME_LABEL, nameLabelFrame, type NameLabelStyle } from './nameLabels.ts';
import type { PageItem } from './types.ts';

/** Fictional patients only. */
const patient = (n: number, over: Partial<NameLabelPatient> = {}): NameLabelPatient => ({
  id: `p${n}`,
  firstName: `מטופל/ת ${n}`,
  lastName: 'הדגמה',
  firstNameEn: `Patient ${n}`,
  lastNameEn: 'Hadgama',
  displayName: `הדגמה מטופל/ת ${n}`,
  departmentName: 'ספיר',
  englishName: `HADGAMA PATIENT ${n}`,
  firstNameEnAuto: false,
  lastNameEnAuto: false,
  accessories: ['כרית ויסקואלסטית'],
  ...over,
});
const style = {
  logo: 'data:image/png;base64,AAAA',
  background: null,
  backgroundMode: 'none',
  backgroundColor: null,
  stripColor: '#a9b7a0',
  departmentColor: '#8b1a1a',
} satisfies NameLabelStyle;
const texts = (items: PageItem[]) => items.filter((i): i is Extract<PageItem, { kind: 'text' }> => i.kind === 'text');
const lines = (items: PageItem[]) => items.filter((i): i is Extract<PageItem, { kind: 'line' }> => i.kind === 'line');

describe('patient name labels', () => {
  it('two labels per A4 page, smaller than half a page with the same proportions, white margins around and between them', () => {
    const [top, bottom] = [nameLabelFrame(0), nameLabelFrame(1)];
    expect(top.w).toBe(180);
    expect(top.w / top.h).toBeCloseTo(210 / 148.5);
    expect(top.x).toBeCloseTo(15); // white on both sides
    expect(top.y).toBeGreaterThanOrEqual(10); // white above
    expect(bottom.y - (top.y + top.h)).toBeCloseTo(NAME_LABEL.gapMm); // white between
    expect(297 - (bottom.y + bottom.h)).toBeCloseTo(top.y); // white below, the same as above

    const pages = layoutNameLabels([patient(1), patient(2), patient(3)], style);
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({ widthMm: 210, heightMm: 297 });
    // A dashed cut frame (4 lines) around each label.
    expect(lines(pages[0]!.items)).toHaveLength(8);
    expect(lines(pages[1]!.items)).toHaveLength(4);
    expect(lines(pages[0]!.items).every((l) => l.dashMm)).toBe(true);
  });

  it('top to bottom: strip + white box with "מחלקת X" in the department color, Hebrew name, English name, accessories; logo bottom left', () => {
    const [page] = layoutNameLabels([patient(1)], style);
    const items = page!.items;
    // The first rect is the light grey background of "ללא רקע".
    const [, strip, box] = items.filter((i): i is Extract<PageItem, { kind: 'rect' }> => i.kind === 'rect');
    expect(strip).toMatchObject({ fill: '#a9b7a0' });
    expect(box).toMatchObject({ fill: '#ffffff', stroke: expect.any(String) });
    const [dept, hebrew, english, accessories] = texts(items);
    expect(dept).toMatchObject({ text: 'מחלקת ספיר', color: '#8b1a1a', align: 'center' });
    expect(hebrew).toMatchObject({ text: 'הדגמה מטופל/ת 1', align: 'center' });
    expect(hebrew!.sizePt).toBeGreaterThanOrEqual(40);
    expect(english).toMatchObject({ text: 'HADGAMA PATIENT 1', font: 'serif-bold' });
    expect(accessories).toMatchObject({ text: 'ציוד נלווה: כרית ויסקואלסטית', align: 'right' });
    expect(dept!.y).toBeLessThan(hebrew!.y);
    expect(hebrew!.y).toBeLessThan(english!.y);
    expect(english!.y).toBeLessThan(accessories!.y);
    const logo = items.find((i) => i.kind === 'image')!;
    expect(logo).toMatchObject({ fit: 'contain', align: 'left' });
    expect((logo as { x: number }).x).toBeLessThan(105);
  });

  it('leaves out the English line, the accessories line, the logo and the background when there are none', () => {
    const [page] = layoutNameLabels([patient(1, { englishName: null, accessories: [] })], { ...style, logo: null });
    expect(texts(page!.items).map((t) => t.text)).toEqual(['מחלקת ספיר', 'הדגמה מטופל/ת 1']);
    expect(page!.items.some((i) => i.kind === 'image')).toBe(false);
  });

  it('a background picture is printed semi-transparent, exactly over the label', () => {
    const [page] = layoutNameLabels([patient(1)], { ...style, backgroundMode: 'image', background: 'data:image/jpeg;base64,BBBB' });
    const f = nameLabelFrame(0);
    const bg = page!.items[0]!;
    expect(bg).toMatchObject({ kind: 'image', fit: 'cover' });
    const b = bg as { x: number; y: number; w: number; h: number; opacity: number };
    expect([b.x, b.y, b.w, b.h]).toEqual([f.x, f.y, f.w, expect.closeTo(f.h)]);
    expect(b.opacity).toBeLessThanOrEqual(0.3);
  });

  it('a kept picture is not printed while another background is chosen', () => {
    const [page] = layoutNameLabels([patient(1)], { ...style, backgroundMode: 'none', background: 'data:image/jpeg;base64,BBBB' });
    expect(page!.items.some((i) => i.kind === 'image' && i.fit === 'cover')).toBe(false);
  });

  it('"אפור בהיר" (mode none) is a very light grey (#f7f7f7) under the whole label', () => {
    const [page] = layoutNameLabels([patient(1)], { ...style, backgroundMode: 'none' });
    expect(page!.items[0]).toMatchObject({ kind: 'rect', fill: '#f7f7f7' });
  });

  it('"צבע רקע" fills the label under the strip, and the text stays readable on any color', () => {
    const f = nameLabelFrame(0);
    for (const color of ['#f6f1e3', '#ffe08a', '#1b3354', '#000000', '#8b1a1a', '#2f855a', '#808080']) {
      const colored = { ...style, backgroundMode: 'color' as const, backgroundColor: color };
      const [page] = layoutNameLabels([patient(1)], colored);
      const bg = page!.items[0] as { kind: string; fill: string; x: number; y: number; w: number; h: number };
      // The color itself, or a softer shade of it when neither dark nor white text would read well.
      expect(bg).toMatchObject({ kind: 'rect', fill: labelColors(colored).fill });
      expect([bg.x, bg.y, bg.w]).toEqual([f.x, f.y, f.w]);
      // The names and "ציוד נלווה" use one ink with at least 4.5:1 contrast on this color.
      const ink = labelInk(colored);
      expect(contrastRatio(bg.fill, ink)).toBeGreaterThanOrEqual(4.5);
      for (const t of texts(page!.items).filter((t) => !t.text.startsWith('מחלקת'))) expect(t.color).toBe(ink);
    }
    expect(labelInk({ backgroundMode: 'color', backgroundColor: '#1b3354' })).toBe('#ffffff');
    expect(labelInk({ backgroundMode: 'color', backgroundColor: '#f6f1e3' })).not.toBe('#ffffff');
    expect(labelColors({ backgroundMode: 'color', backgroundColor: '#f6f1e3' }).fill).toBe('#f6f1e3');
    expect(labelColors({ backgroundMode: 'color', backgroundColor: '#808080' }).fill).not.toBe('#808080');
  });

  it('every text stays inside its label, away from the edges; long text may shrink to fit', () => {
    const [page] = layoutNameLabels([patient(1), patient(2)], style);
    for (const slot of [0, 1]) {
      const f = nameLabelFrame(slot);
      const safe = NAME_LABEL.marginMm * f.scale;
      const mine = texts(page!.items).filter((t) => t.y > f.y && t.y < f.y + f.h);
      expect(mine).toHaveLength(4);
      for (const t of mine) {
        expect(t.y).toBeLessThanOrEqual(f.y + f.h - safe);
        expect(t.y - (t.sizePt * 25.4) / 72).toBeGreaterThanOrEqual(f.y + safe);
        expect(t.maxWidth).toBeLessThanOrEqual(f.w - 2 * safe);
      }
    }
  });
});
