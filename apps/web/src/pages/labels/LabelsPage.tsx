import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { ManualLabel } from '../../labels/manualLabels.ts';
import { PageHeader } from '../../components/PageHeader.tsx';
import { DEFAULT_QR_TEMPLATE_ID } from '../../labels/qrLabels.ts';
import { NameLabelsSection } from './NameLabelsSection.tsx';
import { QrLabelsSection } from './QrLabelsSection.tsx';
import { LabelsStart } from './LabelsStart.tsx';
import { SCREENS } from '../../app/screens.ts';

/**
 * "הדפסת מדבקות". The address holds the choice, so it survives a refresh:
 * ?chairs=<id>,<id>…&template=a4-6 (QR labels) or ?patients=<id>,<id>… (name labels).
 */
export function LabelsPage() {
  const [params, setParams] = useSearchParams();
  const ids = (params.get('chairs') ?? '').split(',').filter(Boolean);
  const patientIds = (params.get('patients') ?? '').split(',').filter(Boolean);
  const templateId = params.get('template') ?? DEFAULT_QR_TEMPLATE_ID;
  // Manual name labels (2026-12-06): only in this screen's memory – never in the address, never saved.
  const [manual, setManual] = useState<ManualLabel[]>([]);
  const nextKey = useRef(1);
  const manualMode = params.get('manual') === '1';
  const nameProps = {
    manual,
    onAddManual: (label: Omit<ManualLabel, 'key'>) => setManual((list) => [...list, { ...label, key: nextKey.current++ }]),
    onRemoveManual: (key: number) => setManual((list) => list.filter((m) => m.key !== key)),
  };

  const update = (change: (p: URLSearchParams) => void) =>
    setParams(
      (current) => {
        const p = new URLSearchParams(current);
        change(p);
        return p;
      },
      { replace: true },
    );

  // Nothing chosen yet: "מדבקות שם" or "ברקודים לכיסאות" (4R-f – also on phones).
  if (patientIds.length === 0 && ids.length === 0 && !manualMode && manual.length === 0) {
    return (
      <>
        <PageHeader title={SCREENS.labels.label} />
        <LabelsStart
          onPatients={(chosen) => update((p) => p.set('patients', chosen.join(',')))}
          onChairs={(chosen) => update((p) => p.set('chairs', chosen.join(',')))}
          onManual={(label, chosen) => {
            nameProps.onAddManual(label);
            update((p) => (chosen.length ? p.set('patients', chosen.join(',')) : p.set('manual', '1')));
          }}
        />
      </>
    );
  }

  if (patientIds.length > 0 || manualMode || manual.length > 0) {
    return (
      <>
        <PageHeader title={SCREENS.labels.label} />
        <NameLabelsSection
          ids={patientIds}
          onRemove={(id) => update((p) => p.set('patients', patientIds.filter((x) => x !== id).join(',')))}
          {...nameProps}
          startWithDialog={manualMode && patientIds.length === 0 && manual.length === 0}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader title={SCREENS.labels.label} />
      <QrLabelsSection
        ids={ids}
        templateId={templateId}
        onTemplateChange={(id) => update((p) => p.set('template', id))}
        onRemove={(id) => update((p) => p.set('chairs', ids.filter((x) => x !== id).join(',')))}
      />
    </>
  );
}
