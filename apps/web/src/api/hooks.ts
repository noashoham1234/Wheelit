import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ManagementDashboard, WheelchairFormValues, WheelchairQuery } from '@galgalook/shared';
import { authedRequest } from '../auth/session.ts';
import { api } from './index.ts';

export const queryKeys = {
  catalogs: ['catalogs'] as const,
  dashboard: ['dashboard'] as const,
  wheelchairs: ['wheelchairs'] as const,
  wheelchairList: (q: WheelchairQuery) => ['wheelchairs', 'list', q] as const,
  wheelchair: (id: string) => ['wheelchairs', 'detail', id] as const,
};

export function useCatalogs() {
  return useQuery({ queryKey: queryKeys.catalogs, queryFn: () => api.getCatalogs(), staleTime: Infinity });
}

/** The dashboard of "מנהל/ת מוסד" and "הנהלה בכירה" (2026-12-17) – always the real API. */
export function useManagementDashboard() {
  return useQuery({ queryKey: [...queryKeys.dashboard, 'management'] as const, queryFn: () => authedRequest<ManagementDashboard>('/dashboard/management') });
}

export function useDashboard() {
  return useQuery({ queryKey: queryKeys.dashboard, queryFn: () => api.getDashboard() });
}

export function useWheelchairList(query: WheelchairQuery) {
  return useQuery({
    queryKey: queryKeys.wheelchairList(query),
    queryFn: () => api.listWheelchairs(query),
    placeholderData: keepPreviousData,
  });
}

/** How many chairs "הצגת עוד" adds each time (the chair list, 2026-12-22). */
export const CHAIRS_PER_LOAD = 20;

/**
 * The chair list with "הצגת עוד (N)" instead of pages (2026-12-22): page after page of the same query, kept together.
 * Under ['wheelchairs'], so every change to chairs refreshes it.
 */
export function useWheelchairListMore(query: WheelchairQuery) {
  return useInfiniteQuery({
    queryKey: ['wheelchairs', 'more', query] as const,
    queryFn: ({ pageParam }) => api.listWheelchairs({ ...query, page: pageParam, pageSize: CHAIRS_PER_LOAD }),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (all.reduce((n, p) => n + p.items.length, 0) < last.total ? all.length + 1 : undefined),
    placeholderData: keepPreviousData,
  });
}

export function useWheelchair(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.wheelchair(id ?? ''),
    queryFn: () => api.getWheelchair(id!),
    enabled: Boolean(id),
  });
}

export function useSaveWheelchair(id: string | undefined) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (values: WheelchairFormValues & { requestId?: string | null }) =>
      id ? api.updateWheelchair(id, values) : api.createWheelchair(values),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.wheelchairs }),
        client.invalidateQueries({ queryKey: queryKeys.dashboard }),
        client.invalidateQueries({ queryKey: ['chair-requests'] }),
      ]);
    },
  });
}

/** A scanned / opened label link → the chair id (no retry: an unknown token stays unknown). */
export function useQrLookup(token: string | undefined) {
  return useQuery({
    queryKey: ['qr', token ?? ''] as const,
    queryFn: () => api.findWheelchairByQrToken(token!),
    enabled: Boolean(token),
    retry: false,
    gcTime: 0,
  });
}

/** Codes + tokens of the chairs to print (the print screen). */
export function useQrLabelChairs(ids: string[]) {
  return useQuery({
    queryKey: ['qr-labels', ids] as const,
    queryFn: () => api.getQrLabels(ids),
    enabled: ids.length > 0,
    // Taking a chair out keeps the shown labels (filtered) instead of a loading state.
    placeholderData: keepPreviousData,
  });
}

/** "החלפת ברקוד" (physio manager only; the server checks it too). */
export function useRotateWheelchairQr(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => api.rotateWheelchairQr(id),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.wheelchair(id) }),
        client.invalidateQueries({ queryKey: ['qr-labels'] }),
      ]);
    },
  });
}

/** "הוצאה משימוש" (physio manager only; the server checks it too). */
export function useRetireWheelchair(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) => api.retireWheelchair(id, reason),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: queryKeys.wheelchairs }),
        client.invalidateQueries({ queryKey: queryKeys.dashboard }),
      ]);
    },
  });
}
