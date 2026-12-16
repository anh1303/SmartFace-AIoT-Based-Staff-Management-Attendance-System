import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { fetchShiftsApi, assignShiftApi, type FetchShiftsParams } from '../api/shiftApi';
import type { WorkShift } from '../types';


export const SHIFTS_QUERY_KEY = ['shifts'] as const;

/**
 * Feature Hook: Quản lý lịch ca làm việc và phân ca nhân sự.
 */
export function useShifts(enabled = true, params?: FetchShiftsParams) {
  const queryClient = useQueryClient();

  const { startDate, endDate, employeeId } = params ?? {};
  const filters = startDate || endDate || employeeId
    ? { startDate: startDate || undefined, endDate: endDate || undefined, employeeId: employeeId || undefined }
    : undefined;

  const query = useQuery({
    queryKey: filters ? [...SHIFTS_QUERY_KEY, filters] : SHIFTS_QUERY_KEY,
    enabled,
    queryFn: () => fetchShiftsApi(filters),
    staleTime: 1000 * 60 * 5,
    retry: 1,
  });

  const assignShiftMutation = useMutation({
    mutationFn: (shiftData: Omit<WorkShift, 'shift_id'> & { shift_id?: string }) => assignShiftApi(shiftData),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: SHIFTS_QUERY_KEY });
    },
  });

  return {
    workShifts: query.data || [],
    isLoading: query.isLoading,
    isError: query.isError,
    refetchShifts: query.refetch,
    assignOrUpdateShift: (shift: Omit<WorkShift, 'shift_id'> & { shift_id?: string }) => assignShiftMutation.mutateAsync(shift),
  };
}
