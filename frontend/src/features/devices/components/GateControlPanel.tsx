import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../../api/client';

const labels: Record<string, string> = {
  REQUESTED: 'Đã gửi lệnh', ACCEPTED: 'Pi đã nhận lệnh',
  COMPLETE: 'Pi đã hoàn tất chu kỳ', FAILED: 'Pi báo lỗi',
  UNCONFIRMED: 'Chưa nhận được xác nhận từ Pi',
};

export function GateControlPanel({ id, name, online }: { id: string; name: string; online: boolean }) {
  const [event, setEvent] = useState<{ id: string; status: string; message?: string }>();
  const send = useMutation({
    mutationFn: async () => {
      const result = await api.post<{ id: string; status: string; message?: string }>(`/api/event-history/gate/${encodeURIComponent(id)}`, {});
      if (!result.success || !result.data) throw new Error(result.message || 'Không gửi được lệnh.');
      return result.data;
    },
    onSuccess: setEvent,
  });
  const status = useQuery({
    queryKey: ['gate-command', event?.id],
    enabled: !!event,
    queryFn: async () => {
      const result = await api.get<{ status: string }>(`/api/event-history/gate/${event?.id}`);
      if (!result.success || !result.data) throw new Error(result.message || 'Không đọc được trạng thái.');
      return result.data.status;
    },
    refetchInterval: query => ['COMPLETE', 'FAILED'].includes(query.state.data ?? '') ? false : 2500,
  });

  const current = status.data ?? event?.status;
  return <section className="sf-panel p-4 space-y-3">
    <h2 className="font-semibold">Điều khiển cổng</h2>
    <p className="sf-secondary">Khi mở từ web, cổng sẽ bắt đầu đóng sau 5 giây. Hãy giữ lối đi trống.</p>
    <button type="button" className="sf-button" disabled={!online || send.isPending || current === 'ACCEPTED'}
      onClick={() => { if (window.confirm(`Mở cổng ${name} một lần?`)) send.mutate(); }}>
      {send.isPending ? 'Đang gửi lệnh…' : 'Mở cổng một lần'}
    </button>
    {!online && <p className="sf-secondary">Thiết bị đang ngoại tuyến.</p>}
    {send.isError && <p role="alert">{send.error.message}</p>}
    {current && <p role="status">{labels[current] ?? current}{event?.message && ` · ${event.message}`}</p>}
  </section>;
}
