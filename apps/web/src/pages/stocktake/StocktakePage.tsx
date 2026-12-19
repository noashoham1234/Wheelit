import { useState } from 'react';
import { useCan } from '../../auth/useCan.ts';
import { HeaderAction, PageHeader } from '../../components/PageHeader.tsx';
import { StocktakeList } from './StocktakeList.tsx';
import { SCREENS } from '../../app/screens.ts';

/**
 * "ספירת מלאי" (Phase 5d): the open stocktakes and the history, on phones and computers – for
 * everyone who counts (physiotherapists too); the physio manager and management open and close.
 */
export function StocktakePage() {
  const canManage = useCan('stocktake.manage');
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader
        title={SCREENS.stocktake.label}
        mainAction={canManage ? <HeaderAction label="ספירה חדשה" onClick={() => setCreating(true)} /> : null}
      />
      <StocktakeList creating={creating} setCreating={setCreating} />
    </>
  );
}
