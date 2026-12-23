import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AssignChairInput, AssignmentResult, ChainChairInput, ChainResult, PatientDetail, PatientViews, ReturnChairInput } from '@galgalook/shared';
import { authedRequest } from '../auth/session.ts';

/** Assign / return / the transfer chain (Phase 4, 4R-c) and the patient page – always the real API. */

export const patientKey = (id: string) => ['patients', 'detail', id] as const;

/** `page`: the patient page itself – the server records the opening for "מי צפה בדף" (6d). */
export function usePatient(id: string | undefined, options: { page?: boolean } = {}) {
  return useQuery({
    queryKey: options.page ? [...patientKey(id ?? ''), 'page'] : patientKey(id ?? ''),
    queryFn: () => authedRequest<PatientDetail>(`/patients/${encodeURIComponent(id!)}${options.page ? '?view=1' : ''}`),
    enabled: Boolean(id),
  });
}

/** "מי צפה בדף" (6d): only for the physio manager (`patients.views`, 2026-12-23). */
export function usePatientViews(id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['patients', 'views', id ?? ''],
    queryFn: () => authedRequest<PatientViews>(`/patients/${encodeURIComponent(id!)}/views`),
    enabled: Boolean(id) && enabled,
  });
}

/** Every flow changes chairs, patients, places and the dashboard: refresh them all (also after a refusal – the data was out of date). */
function useAssignmentMutation<TVars, TResult>(fn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () =>
      Promise.all(['patients', 'wheelchairs', 'places', 'dashboard', 'chair-requests', 'notifications', 'repairs'].map((key) => client.invalidateQueries({ queryKey: [key] }))),
  });
}

export const useAssignChair = () =>
  useAssignmentMutation((input: AssignChairInput) => authedRequest<AssignmentResult>('/assignments', { method: 'POST', body: input }));

export const useReturnChair = () =>
  useAssignmentMutation(({ wheelchairId, input }: { wheelchairId: string; input: ReturnChairInput }) =>
    authedRequest<AssignmentResult>(`/wheelchairs/${encodeURIComponent(wheelchairId)}/return`, { method: 'POST', body: input }),
  );

/** The transfer chain: assign / replace / take someone's chair and on down the chain, saved together. */
export const useChainChairs = () =>
  useAssignmentMutation((input: ChainChairInput) => authedRequest<ChainResult>('/assignments/chain', { method: 'POST', body: input }));

/** "לא צריך/ה כיסא": removes "ממתין/ה לכיסא". */
export const useClearWaiting = () =>
  useAssignmentMutation((patientId: string) => authedRequest<{ ok: true }>(`/patients/${encodeURIComponent(patientId)}/waiting/clear`, { method: 'POST' }));
