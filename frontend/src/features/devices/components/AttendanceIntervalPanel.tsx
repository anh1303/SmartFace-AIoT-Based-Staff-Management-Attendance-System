import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../api/client';

const endpoint = '/api/devices/attendance-interval';
const key = ['attendance-interval'];

export function AttendanceIntervalPanel() {
  const cache = useQueryClient();
  const value = useQuery({
    queryKey: key,
    queryFn: async () => {
      const result = await api.get<{ seconds: number }>(endpoint);
      if (!result.success || !result.data) throw new Error(result.message || 'Không đọc được khoảng chờ.');
      return result.data.seconds;
    },
  });
  const [draft, setDraft] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async (seconds: number) => {
      const result = await api.patch<{ seconds: number }>(endpoint, { seconds });
      if (!result.success || !result.data) throw new Error(result.message || 'Không lưu được khoảng chờ.');
      return result.data.seconds;
    },
    onSuccess: seconds => {
      cache.setQueryData(key, seconds);
      setDraft(null);
    },
  });

  return <section className="sf-panel p-4 space-y-3">
    <h2 className="font-semibold">Cài đặt chấm công</h2>
    <p className="sf-secondary">Áp dụng toàn hệ thống cho mỗi nhân viên, kể cả khi đổi cổng hoặc đổi giữa vào ca và ra ca.</p>
    <form onSubmit={event => {
      event.preventDefault();
      const seconds = Number(draft);
      if (Number.isInteger(seconds) && seconds >= 1 && seconds <= 1800
        && window.confirm(`Áp dụng khoảng chờ ${seconds} giây cho toàn hệ thống?`)) save.mutate(seconds);
    }} className="flex flex-wrap items-end gap-3">
      <label className="sf-field">Khoảng chờ giữa hai lần chấm công (giây)
        <input className="sf-input" type="number" min={1} max={1800} step={1} required
          disabled={value.isPending || value.isError || save.isPending}
          value={draft ?? value.data ?? ''} onChange={event => { setDraft(event.target.value); save.reset(); }}/>
      </label>
      <button className="sf-button" disabled={draft === null || save.isPending || value.isError}>Lưu</button>
    </form>
    {value.isError && <p role="alert">{value.error.message}</p>}
    {save.isError && <p role="alert">{save.error.message}</p>}
    {save.isSuccess && <p role="status">Đã lưu khoảng chờ.</p>}
  </section>;
}
