import { skipToken, useQuery } from '@tanstack/react-query';
import { api } from '../../../api/client';
import type { Employee } from '../types';

export function useOwnEmployeeProfile(employeeId?: string) {
  return useQuery({
    queryKey: ['ownEmployeeProfile', employeeId],
    queryFn: employeeId ? async () => {
      const res = await api.get<Employee>(`/api/employees/${encodeURIComponent(employeeId)}`);
      if (!res.success || !res.data) throw new Error(res.message || 'Không tải được hồ sơ nhân viên');
      return res.data;
    } : skipToken,
  });
}
