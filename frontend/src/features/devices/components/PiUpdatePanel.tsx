import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../../api/client';

interface UpdateJob {
  id: string;
  version: string;
  status: string;
  scheduled_at: string | null;
  bytes: number;
  total: number;
  message: string | null;
}
interface UpdateState {
  online: boolean;
  state?: { current_version: string; previous_version: string | null };
  releases: { version: string; notes: string }[];
  jobs: UpdateJob[];
}
const active = ['QUEUED', 'DOWNLOADING', 'READY', 'INSTALLING'];
const statusLabels: Record<string, string> = {
  QUEUED: 'Chờ thiết bị', DOWNLOADING: 'Đang tải và kiểm tra gói', READY: 'Sẵn sàng cài',
  INSTALLING: 'Đang chuyển phiên bản', COMPLETE: 'Hoàn tất', FAILED: 'Thất bại',
  ROLLED_BACK: 'Đã quay về bản trước', EXPIRED: 'Đã hết hạn', CANCELLED: 'Đã hủy',
};
const vnTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const dateAtVn = (value: string) => new Date(value + ':00+07:00').toISOString();

export function PiUpdatePanel({ device }: { device: string }) {
  const endpoint = `/api/pi-updates/${encodeURIComponent(device)}`;
  const query = useQuery({
    queryKey: ['pi-update', device],
    queryFn: async () => {
      const result = await api.get<UpdateState>(endpoint);
      if (!result.success || !result.data) throw new Error(result.message || 'Không đọc được trạng thái cập nhật.');
      return result.data;
    },
    refetchInterval: 3000,
  });
  const [version, setVersion] = useState('');
  const [schedule, setSchedule] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  const [newTime, setNewTime] = useState('');
  const job = query.data?.jobs.find(row => active.includes(row.status));
  const selected = query.data?.releases.find(release => release.version === version);
  const action = useMutation({
    mutationFn: async (input: { jobId?: string; body: Record<string, unknown> }) => {
      const result = input.jobId ? await api.patch(`${endpoint}/${input.jobId}`, input.body) : await api.post(endpoint, input.body);
      if (!result.success) throw new Error(result.message || 'Không thực hiện được cập nhật.');
    },
    onSuccess: () => { setNewTime(''); void query.refetch(); },
  });
  const current = query.data?.state?.current_version;
  return <section className="sf-panel space-y-3 p-4">
    <h2 className="font-semibold">Cập nhật ứng dụng Pi</h2>
    <p className="sf-secondary">{current ? `Phiên bản đang chạy: ${current === 'initial' ? 'Bản ban đầu' : current}` : 'Pi chưa báo phiên bản.'}</p>
    {query.isError && <p role="alert">{query.error.message}</p>}
    {action.isError && <p role="alert">{action.error.message}</p>}
    {query.data && !query.data.online && <p className="sf-secondary">Bộ cập nhật Pi đang ngoại tuyến.</p>}
    <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
      event.preventDefault();
      if (!selected || (schedule && !scheduledAt)) return;
      if (window.confirm(`${schedule ? 'Hẹn giờ cài' : 'Cài ngay'} phiên bản ${version} trên ${device}?`)) {
        action.mutate({ body: { version, ...(schedule ? { scheduledAt: dateAtVn(scheduledAt) } : {}) } });
      }
    }}>
      <label className="sf-field">Phiên bản<select className="sf-input" value={version} required onChange={e => setVersion(e.target.value)}>
        <option value="">Chọn phiên bản</option>
        {query.data?.releases.filter(release => release.version !== current).map(release =>
          <option key={release.version} value={release.version}>{release.version}</option>)}
      </select></label>
      <label className="sf-field">Thời điểm<select className="sf-input" value={schedule ? 'later' : 'now'} onChange={e => setSchedule(e.target.value === 'later')}>
        <option value="now">Cập nhật ngay</option><option value="later">Hẹn giờ cập nhật</option>
      </select></label>
      {schedule && <label className="sf-field">Giờ Việt Nam<input type="datetime-local" required className="sf-input" value={scheduledAt} onChange={e => setScheduledAt(e.target.value)}/></label>}
      <button className="sf-button" disabled={!selected || !current || !!job || action.isPending || (!schedule && !query.data?.online)}>
        {schedule ? 'Lưu lịch' : 'Cập nhật ngay'}
      </button>
      <button className="sf-button" type="button" disabled={!query.data?.online || !query.data.state?.previous_version || !!job || action.isPending}
        onClick={() => { if (window.confirm(`Quay về bản trước trên ${device}?`)) action.mutate({ body: { rollback: true } }); }}>Quay về bản trước</button>
    </form>
    {selected?.notes && <p className="whitespace-pre-wrap text-sm">{selected.notes}</p>}
    {query.data?.jobs.map(row => <div key={row.id} className="border-t pt-2 text-sm">
      <p>Phiên bản {row.version} · {statusLabels[row.status] ?? row.status}{row.scheduled_at && ` · ${vnTime.format(new Date(row.scheduled_at))}`}</p>
      {row.total > 0 && active.includes(row.status) && <div className="flex items-center gap-2">
        <progress aria-label="Tiến trình tải bản cập nhật" value={row.bytes} max={row.total}/>
        <span>{Math.floor(row.bytes * 100 / row.total)}%</span>
      </div>}
      {row.message && <p>{row.message}</p>}
      {row.id === job?.id && row.status !== 'INSTALLING' && <div className="my-2 flex flex-wrap items-end gap-2">
        {row.scheduled_at && <form className="flex items-end gap-2" onSubmit={e => {
          e.preventDefault(); action.mutate({ jobId: row.id, body: { scheduledAt: dateAtVn(newTime) } });
        }}>
          <label className="sf-field">Đổi giờ Việt Nam<input required type="datetime-local" className="sf-input" value={newTime} onChange={e => setNewTime(e.target.value)}/></label>
          <button className="sf-button" disabled={action.isPending}>Đổi giờ</button>
        </form>}
        <button className="sf-button" type="button" disabled={action.isPending}
          onClick={() => action.mutate({ jobId: row.id, body: { cancel: true } })}>Hủy</button>
      </div>}
    </div>)}
  </section>;
}
