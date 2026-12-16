// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Employee } from '@/features/employees';
import type { WorkShift } from '@/features/schedules';
import type { AttendanceRecord } from '../../types';
import { useAttendancePairs, type AttendancePairItem } from '../records/useAttendancePairs';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const sampleEmployees: Employee[] = [
  {
    id: 'emp-uuid-1',
    employee_id: 'NV-001',
    full_name: 'Nguyễn Văn An',
    email: 'an@smartface.local',
    phone: '0901000001',
    department: 'Kỹ thuật',
    position: 'Kỹ sư',
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    face_enrolled: true,
    fingerprint_enrolled: false,
  },
  {
    id: 'emp-uuid-2',
    employee_id: 'NV-002',
    full_name: 'Trần Thị Bình',
    email: 'binh@smartface.local',
    phone: '0901000002',
    department: 'Nhân sự',
    position: 'Chuyên viên',
    status: 'ACTIVE',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    face_enrolled: true,
    fingerprint_enrolled: true,
  },
];

const sampleShifts: WorkShift[] = [
  {
    shift_id: 'shift-1',
    employee_id: 'NV-001',
    shift_type: 'OFFICE_HOURS',
    date: '2026-05-10',
    start_time: '08:00:00',
    end_time: '17:00:00',
    department: 'Kỹ thuật',
  },
  {
    shift_id: 'shift-2',
    employee_id: 'NV-002',
    shift_type: 'OFFICE_HOURS',
    date: '2026-05-10',
    start_time: '08:00:00',
    end_time: '17:00:00',
    department: 'Nhân sự',
  },
];

const sampleAttendance: AttendanceRecord[] = [
  {
    attendance_id: 'att-1',
    employee_id: 'NV-001',
    employee_name: 'Nguyễn Văn An',
    type: 'CHECK_IN',
    timestamp: '2026-05-10T07:55:00+07:00',
    work_date: '2026-05-10',
    method: 'FACE',
    device_id: 'PI-01',
    verification_score: 0.92,
    status: 'VALID',
    punctuality: 'ON_TIME',
  },
  {
    attendance_id: 'att-2',
    employee_id: 'NV-001',
    employee_name: 'Nguyễn Văn An',
    type: 'CHECK_OUT',
    timestamp: '2026-05-10T17:05:00+07:00',
    work_date: '2026-05-10',
    method: 'FACE',
    device_id: 'PI-01',
    verification_score: 0.91,
    status: 'VALID',
    punctuality: 'ON_TIME',
  },
];

describe('useAttendancePairs core pairing and filtering', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('pairs check-in and check-out events for an employee shift and applies department filter', async () => {
    let latest: AttendancePairItem[] = [];

    const Harness: React.FC<{ department?: string }> = ({ department = 'ALL' }) => {
      latest = useAttendancePairs(
        sampleEmployees,
        sampleShifts,
        sampleAttendance,
        '2026-05-10',
        '2026-05-10',
        '',
        'ALL',
        {},
        {},
        department,
        'ALL',
        {}
      );
      return null;
    };

    await act(async () => {
      root.render(<Harness />);
    });

    expect(latest.length).toBe(2);
    const nv1 = latest.find(item => item.employee.employee_id === 'NV-001');
    const nv2 = latest.find(item => item.employee.employee_id === 'NV-002');
    expect(nv1?.hasCheckedIn).toBe(true);
    expect(nv1?.hasCheckedOut).toBe(true);
    expect(nv2?.hasCheckedIn).toBe(false);
    expect(nv2?.hasCheckedOut).toBe(false);

    await act(async () => {
      root.render(<Harness department="Kỹ thuật" />);
    });

    expect(latest.length).toBe(1);
    expect(latest[0].employee.employee_id).toBe('NV-001');
  });
});
