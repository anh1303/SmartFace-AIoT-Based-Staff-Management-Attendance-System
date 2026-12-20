import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, resolveApiUrl } from '../../api/client';

interface Entry {
  id: string;
  kind: 'attendance' | 'gate';
  at: string;
  device: string;
  actor: string;
  status: string;
  method: string;
  action: string;
  photo_key: string | null;
  photo_status: string;
}

const photoLabels: Record<string, string> = {
  MISSING: 'Không có ảnh', PENDING: 'Đang xử lý ảnh',
  FAILED: 'Lưu ảnh thất bại', EXPIRED: 'Ảnh đã hết hạn',
};
const actionLabels: Record<string, string> = { OPEN_GATE: 'Mở cổng từ web', CHECK_IN: 'Vào ca', CHECK_OUT: 'Ra ca' };
const methodLabels: Record<string, string> = { FACE: 'Khuôn mặt', FINGERPRINT: 'Vân tay', MANUAL: 'Nhập thủ công', WEB: 'Web' };
const statuses: Record<string, string> = {
  VALID: 'Đã ghi nhận', FLAGGED: 'Cần kiểm tra', REQUESTED: 'Đã gửi lệnh',
  ACCEPTED: 'Pi đã nhận lệnh', COMPLETE: 'Hoàn tất', FAILED: 'Thất bại', UNCONFIRMED: 'Chưa xác nhận',
};

function dayBoundary(day: string, following = false) {
  const time = Date.parse(day + 'T00:00:00+07:00');
  return new Date(time + (following ? 86400000 : 0)).toISOString();
}

export function ManagerEventHistory() {
  const [kind, setKind] = useState('all');
  const [device, setDevice] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [photo, setPhoto] = useState<string>();
  const history = useQuery({
    queryKey: ['device-event-history', kind, device, from, to, page],
    queryFn: async () => {
      const params = new URLSearchParams({ kind, device: device.trim(), page: String(page) });
      if (from) params.set('from', dayBoundary(from));
      if (to) params.set('to', dayBoundary(to, true));
      const result = await api.get<Entry[]>(`/api/event-history?${params}`);
      if (!result.success || !result.data) throw new Error(result.message || 'Không đọc được lịch sử.');
      return result.data;
    },
  });
  const time = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'Asia/Ho_Chi_Minh' });
  return <div className="space-y-4">
    <h1 className="text-xl font-semibold">Lịch sử chấm công</h1>
    <div className="sf-panel flex flex-wrap items-end gap-3 p-4">
      <label className="sf-field">Loại sự kiện<select className="sf-input" value={kind} onChange={e => { setKind(e.target.value); setPage(1); }}>
        <option value="all">Tất cả</option><option value="attendance">Chấm công</option><option value="gate">Mở cổng từ web</option>
      </select></label>
      <label className="sf-field">Tên thiết bị<input className="sf-input" value={device} maxLength={100} onChange={e => { setDevice(e.target.value); setPage(1); }}/></label>
      <label className="sf-field">Từ ngày<input className="sf-input" type="date" value={from} max={to || undefined} onChange={e => { setFrom(e.target.value); setPage(1); }}/></label>
      <label className="sf-field">Đến ngày<input className="sf-input" type="date" value={to} min={from || undefined} onChange={e => { setTo(e.target.value); setPage(1); }}/></label>
      <button type="button" className="sf-button" onClick={() => void history.refetch()}>Tải lại</button>
    </div>
    {history.isPending && <p role="status">Đang tải…</p>}
    {history.isError && <p role="alert">{history.error.message}</p>}
    {history.data?.length === 0 && <p>Không có sự kiện phù hợp.</p>}
    {!!history.data?.length && <div className="sf-panel overflow-auto">
      <table className="sf-table">
        <thead><tr><th>Thời gian</th><th>Thiết bị</th><th>Sự kiện</th><th>Nhân viên / Người thao tác</th><th>Kết quả</th><th>Ảnh</th></tr></thead>
        <tbody>{history.data.map(row => <tr key={`${row.kind}:${row.id}`}>
          <td>{time.format(new Date(row.at))}</td><td>{row.device || '—'}</td>
          <td>{actionLabels[row.action] ?? row.action}<br/>{methodLabels[row.method] ?? row.method}</td>
          <td>{row.actor}</td><td>{statuses[row.status] ?? row.status}</td>
          <td>{row.photo_status === 'READY' && row.photo_key
            ? <button className="sf-button" onClick={() => setPhoto(row.photo_key!)}>Xem ảnh</button>
            : photoLabels[row.photo_status] ?? 'Không có ảnh'}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    <div className="flex items-center gap-3">
      <button className="sf-button" disabled={page === 1} onClick={() => setPage(page - 1)}>Trước</button>
      <span>Trang {page}</span>
      <button className="sf-button" disabled={history.data?.length !== 25} onClick={() => setPage(page + 1)}>Tiếp</button>
    </div>
    {photo && <div role="dialog" aria-modal="true" aria-label="Ảnh khu vực cổng"
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" onClick={() => setPhoto(undefined)}>
      <div className="sf-panel p-4" onClick={e => e.stopPropagation()}>
        <button type="button" className="sf-button mb-2" autoFocus onClick={() => setPhoto(undefined)}>Đóng ảnh</button>
        <img crossOrigin="use-credentials" className="max-h-[70vh] max-w-full" src={resolveApiUrl(`/api/event-history/photo/${encodeURIComponent(photo)}`)}
          alt="Ảnh khu vực cổng tại thời điểm sự kiện"/>
      </div>
    </div>}
  </div>;
}
