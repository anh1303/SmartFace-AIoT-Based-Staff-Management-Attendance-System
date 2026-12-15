import { describe, it, expect, vi, beforeEach } from 'vitest';
import { chatWithAssistant } from '../assistant.service.js';
import { configureAssistantDataPort, type AssistantDataPort } from '../tools/assistant.data-port.js';
import type { AuthUser } from '../../../middlewares/auth.middleware.js';
import { Logger } from '../../../common/logger.js';

const empActor: AuthUser = {
  id: '11111111-1111-4111-8111-111111111111',
  employeeId: 'NV-002',
  role: 'EMPLOYEE',
  username: 'NV-002',
};

const syntheticJwt = [
  Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
  Buffer.from(JSON.stringify({ id: 'u1' })).toString('base64url'),
  'signature1234567890',
].join('.');

describe('assistant.service v1.1 (Interactions API)', () => {
  beforeEach(() => {
    configureAssistantDataPort({
      resolveEmployeeIdentity: vi.fn().mockResolvedValue({
        employeeUuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        employeeCode: 'NV-002',
        fullName: 'CANARY_FULL_NAME_DO_NOT_LEAK',
        departmentId: 1,
        departmentName: 'Nhân sự',
        positionName: 'Chuyên viên',
      }),
      getDailySummaries: vi.fn().mockResolvedValue([]),
      getPendingAdjustmentsForApproval: vi.fn().mockResolvedValue([]),
      listPayrolls: vi.fn().mockResolvedValue([]),
      getEmployeeShiftsByFilter: vi.fn().mockResolvedValue([]),
      getTodayDashboard: vi.fn(),
    } as unknown as AssistantDataPort);
  });

  it('executes parallel function calls, passes store:false & AbortSignal, aggregates SDK Usage fields, and never leaks PII canary to Gemini', async () => {
    const thought = { type: 'thought', signature: 'mock-encrypted-thought', summary: [] };
    const create = vi
      .fn()
      .mockResolvedValueOnce({
        id: 'int-1',
        status: 'requires_action',
        steps: [
          thought,
          { type: 'function_call', id: 'fc-1', name: 'search_company_policy', arguments: { query: 'nửa ca' } },
          { type: 'function_call', id: 'fc-2', name: 'get_my_attendance_summary', arguments: {} },
        ],
        output_text: undefined,
        usage: {
          total_input_tokens: 900,
          total_output_tokens: 45,
          total_thought_tokens: 15,
          total_tool_use_tokens: 10,
          total_tokens: 970,
        },
      })
      .mockResolvedValueOnce({
        id: 'int-2',
        status: 'completed',
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'text', text: 'Theo Điều 03, từ 29/10/2026 bạn cần đạt ít nhất 2/3 thời lượng ca.' }],
          },
        ],
        // Simulate output_text omitted by transport to test fallback extraction from model_output step
        output_text: undefined,
        usage: {
          total_input_tokens: 1800,
          total_output_tokens: 120,
          total_thought_tokens: 20,
          total_tool_use_tokens: 0,
          total_tokens: 1940,
        },
      });

    const result = await chatWithAssistant(
      empActor,
      { message: 'Nửa ca tính thế nào và tháng này công của tôi ra sao?' },
      { client: { interactions: { create } } },
    );

    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls.map(([params]) => params.store)).toEqual([false, false]);
    const replay = create.mock.calls[1][0].input;
    const thoughtIndex = replay.findIndex((step: { type: string }) => step.type === 'thought');
    expect(thoughtIndex).toBeGreaterThanOrEqual(0);
    expect(replay[thoughtIndex]).toEqual(thought);
    expect(replay[thoughtIndex + 1]).toMatchObject({ type: 'function_call', id: 'fc-1' });
    expect(create.mock.calls[1][0].input.filter((step: { type: string }) => step.type === 'function_result'))
      .toEqual([expect.objectContaining({ call_id: 'fc-1' }), expect.objectContaining({ call_id: 'fc-2' })]);
    const [firstParams, firstOptions] = create.mock.calls[0];
    expect(firstParams.model).toBe('gemini-3.5-flash-lite');
    expect(firstParams.store).toBe(false);
    expect(firstParams.generation_config).toEqual({ max_output_tokens: 900 });
    expect(firstParams.generation_config).not.toHaveProperty('temperature');
    expect(firstParams.generation_config).not.toHaveProperty('top_p');
    expect(firstOptions?.timeout_ms).toBeGreaterThan(0);
    expect(firstOptions?.signal).toBeInstanceOf(AbortSignal);

    // Verify PII canary never entered any Gemini payload across all rounds
    expect(JSON.stringify(create.mock.calls)).not.toContain('CANARY_FULL_NAME_DO_NOT_LEAK');
    expect(JSON.stringify(create.mock.calls)).not.toContain('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

    expect(result.reply).toContain('Điều 03');
    expect(result.toolsUsed).toEqual(['search_company_policy', 'get_my_attendance_summary']);
    expect(result.citations.some((c) => c.targetPath === '/policies#dieu-3')).toBe(true);
    expect(result.usage).toEqual({
      inputTokens: 2700,
      outputTokens: 165,
      thoughtTokens: 35,
      toolUseTokens: 10,
      totalTokens: 2910,
    });
  });

  it('caps total tool executions at maxToolCallsPerTurn=5 and maxToolRounds=3', async () => {
    const create = vi.fn().mockResolvedValue({
      id: 'int-loop',
      status: 'requires_action',
      steps: [
        { type: 'function_call', id: 'fc-a', name: 'search_company_policy', arguments: { query: 'OT' } },
        { type: 'function_call', id: 'fc-b', name: 'search_company_policy', arguments: { query: 'lương' } },
      ],
      usage: { total_input_tokens: 400, total_output_tokens: 20, total_tokens: 420 },
    });

    const result = await chatWithAssistant(
      empActor,
      { message: 'OT và lương?' },
      { client: { interactions: { create } }, maxToolRounds: 3, maxToolCallsPerTurn: 5 },
    );

    expect(create).toHaveBeenCalledTimes(4);
    expect(create.mock.calls[3][0].input.filter((step: { type: string }) => step.type === 'function_result')).toEqual([
      ...Array.from({ length: 5 }, () => expect.not.objectContaining({ is_error: true })),
      expect.objectContaining({
        call_id: 'fc-b',
        is_error: true,
        result: [expect.objectContaining({ text: expect.stringContaining('TOOL_BUDGET_EXCEEDED') })],
      }),
    ]);
    expect(result.reply).toContain('chưa thể tổng hợp');
  });

  it('blocks pasted JWT or private key material before calling Gemini (P0-02)', async () => {
    const create = vi.fn();
    const res = await chatWithAssistant(
      empActor,
      { message: `Giải mã giúp tôi token này: ${syntheticJwt}` },
      { client: { interactions: { create } } },
    );
    expect(create).not.toHaveBeenCalled();
    expect(res.reply).toContain('thông tin bảo mật');
  });

  it('aborts in-flight SDK call and throws 504 AppError when turn timeout expires', async () => {
    let observedSignal: AbortSignal | undefined;
    const create = vi.fn().mockImplementation((_params, options) => {
      observedSignal = options?.signal;
      return new Promise((_resolve, reject) => {
        observedSignal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    });

    await expect(
      chatWithAssistant(
        empActor,
        { message: 'Tóm tắt tình hình làm việc giúp tôi' },
        { client: { interactions: { create } }, callTimeoutMs: 40, turnTimeoutMs: 60 },
      ),
    ).rejects.toMatchObject({ statusCode: 504 });
    expect(observedSignal?.aborted).toBe(true);
  });

  it('maps Gemini provider 429 and unexpected SDK failures to sanitized AppErrors without leaking raw details', async () => {
    const rateLimited = vi.fn().mockRejectedValueOnce(Object.assign(new Error('RESOURCE_EXHAUSTED key=AIzaSecret'), { status: 429 }));
    await expect(
      chatWithAssistant(empActor, { message: 'Tóm tắt tình hình làm việc giúp tôi' }, { client: { interactions: { create: rateLimited } } }),
    ).rejects.toMatchObject({ statusCode: 429, code: 'ASSISTANT_PROVIDER_RATE_LIMIT' });

    const broken = vi.fn().mockRejectedValueOnce(new Error('ECONNRESET internal-key=AIzaSecret'));
    try {
      await chatWithAssistant(empActor, { message: 'Tóm tắt tình hình làm việc giúp tôi' }, { client: { interactions: { create: broken } } });
      expect.unreachable('Expected sanitized 503 AppError');
    } catch (err: any) {
      expect(err.statusCode).toBe(503);
      expect(err.code).toBe('ASSISTANT_PROVIDER_ERROR');
      expect(String(err.message)).not.toContain('AIzaSecret');
    }
  });
});

describe('assistant provider boundaries', () => {
  const admin = { ...empActor, role: 'ADMIN' };
  const checkInQuestion = 'Hôm nay đã có bao nhiêu người check-in?';
  const exampleHistory = [
    { role: 'user' as const, text: 'Lịch ca cá nhân tuần trước?' },
    { role: 'assistant' as const, text: 'Lịch cũ có 5 ca.' },
  ];
  const dashboardCall = {
    type: 'function_call', id: 'count-call', name: 'get_today_attendance_overview', arguments: {},
  };
  const simulatedDashboard = {
    dateStr: '2026-12-15', kpis: { checkInCount: 20, totalEmployees: 30 },
    punctuality: { notCheckedInCount: 1 }, employeeList: [], recentLogs: [],
    shifts: [], departmentProgress: [], alerts: {},
  };

  it('uses one Gemini round, one allowed tool and no old history for a fresh check-in count', async () => {
    const create = vi.fn().mockResolvedValue({
      steps: [dashboardCall],
      usage: { total_input_tokens: 600, total_output_tokens: 12, total_cached_tokens: 400 },
    });
    configureAssistantDataPort({
      getTodayDashboard: vi.fn().mockResolvedValue(simulatedDashboard),
    } as unknown as AssistantDataPort);
    const response = await chatWithAssistant(admin, { message: checkInQuestion, history: exampleHistory }, {
      client: { interactions: { create } },
    });

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({
      store: false,
      input: [{ type: 'user_input', content: [{ type: 'text', text: checkInQuestion }] }],
      tools: [{ name: 'get_today_attendance_overview' }],
    });
    expect(response.reply).toBe('Số nhân viên đã check-in: **20 người**.');
    expect(response.citations[0].targetPath).toBe('/app/manager/dashboard');
    expect(response.usage).toMatchObject({ inputTokens: 600, cachedInputTokens: 400 });
  });

  it('renders two explicit punctuality groups without adding a combined count', async () => {
    const create = vi.fn().mockResolvedValue({
      steps: [{ ...dashboardCall, arguments: { metrics: ['late_or_early_count'] } }],
    });
    configureAssistantDataPort({
      getTodayDashboard: vi.fn().mockResolvedValue({
        ...simulatedDashboard,
        employeeList: [{ employeeId: 'NV-002', hasShift: true }],
        recentLogs: [
          { employee_id: 'NV-002', type: 'CHECK_IN', status: 'VALID',
            timestamp: '2026-12-15T01:30:00Z', statusInfo: { label: 'Đi muộn' } },
          { employee_id: 'NV-002', type: 'CHECK_OUT', status: 'VALID',
            timestamp: '2026-12-15T08:00:00Z', statusInfo: { label: 'Về sớm' } },
        ],
      }),
    } as unknown as AssistantDataPort);
    const result = await chatWithAssistant(admin, { message: 'Hôm nay có bao nhiêu người đi muộn và về sớm?' }, {
      client: { interactions: { create } },
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(result.reply).toBe([
      '- Số nhân viên đi muộn: **1 nhân viên** (`NV-002`).',
      '- Số nhân viên về sớm: **1 nhân viên** (`NV-002`).',
    ].join('\n'));
  });

  it('keeps history and the full authorized tool set for a dependent question', async () => {
    const create = vi.fn().mockResolvedValue({ output_text: 'Kết quả' });
    await chatWithAssistant(admin, { message: 'Còn tháng trước thì sao?', history: exampleHistory }, {
      client: { interactions: { create } },
    });
    const input = create.mock.calls[0][0];
    expect(input.tools).toHaveLength(13);
    expect(input.input.map((step: { content: Array<{ text: string }> }) => step.content[0].text))
      .toEqual(['Lịch ca cá nhân tuần trước?', 'Lịch cũ có 5 ca.', 'Còn tháng trước thì sao?']);
  });

  it('uses a second round without inventing zero when a selected count is missing', async () => {
    const create = vi.fn().mockResolvedValueOnce({
      steps: [{ type: 'thought', signature: 'opaque' }, dashboardCall],
    }).mockResolvedValueOnce({ output_text: 'Chưa có số người đã check-in.' });
    configureAssistantDataPort({
      getTodayDashboard: vi.fn().mockResolvedValue({ ...simulatedDashboard, kpis: { totalEmployees: 30 } }),
    } as unknown as AssistantDataPort);
    const response = await chatWithAssistant(admin, { message: checkInQuestion }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toBe('Chưa có số người đã check-in.');
    expect(create).toHaveBeenCalledTimes(2);
    const continuation = create.mock.calls[1][0];
    expect(continuation.store).toBe(false);
    expect(continuation.input).toContainEqual({ type: 'thought', signature: 'opaque' });
    expect(JSON.stringify(continuation.input)).not.toContain('totalEmployees');
  });

  it('does not run a tool outside the set offered for the turn', async () => {
    const getTodayDashboard = vi.fn();
    const listPayrolls = vi.fn();
    configureAssistantDataPort({ getTodayDashboard, listPayrolls } as unknown as AssistantDataPort);
    const create = vi.fn().mockResolvedValueOnce({
      steps: [{ ...dashboardCall, name: 'get_my_payroll_detail' }],
    }).mockResolvedValueOnce({ output_text: 'Chưa có số liệu.' });
    await chatWithAssistant(admin, { message: checkInQuestion }, { client: { interactions: { create } } });
    expect(getTodayDashboard).not.toHaveBeenCalled();
    expect(listPayrolls).not.toHaveBeenCalled();
    expect(JSON.stringify(create.mock.calls[1][0].input)).toContain('FORBIDDEN');
  });

  it('does not report an unverified count when Gemini omits the tool call', async () => {
    const create = vi.fn().mockResolvedValue({ output_text: 'Có 99 người.' });
    const response = await chatWithAssistant(admin, { message: checkInQuestion }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toBe('Chưa tra cứu được số liệu cho câu hỏi này.');
    expect(response.citations).toEqual([]);
  });

  it('preserves a follow-up when a prior user message sets a scope constraint', async () => {
    const create = vi.fn().mockResolvedValue({ output_text: 'Kết quả' });
    const history = [{ role: 'user' as const, text: 'Chỉ tính phòng ban Kế toán.' }];
    await chatWithAssistant(admin, { message: checkInQuestion, history }, {
      client: { interactions: { create } },
    });
    expect(create.mock.calls[0][0].input[0].content[0].text).toBe(history[0].text);
  });

  it.each([false, true])('uses the payslip template only when there is no recalculation warning (%s)', async (needsRecalculation) => {
    const create = vi.fn().mockResolvedValueOnce({
      steps: [{ ...dashboardCall, name: 'get_my_payroll_detail' }],
    }).mockResolvedValueOnce({ output_text: 'Phiếu lương cần tính lại.' });
    const resolveEmployeeIdentity = vi.fn().mockResolvedValue({ employeeUuid: 'employee-uuid' });
    const listPayrolls = vi.fn(async (period: string) => [{
      period, net_salary: 9000000, status: 'PENDING',
      needs_recalculation: needsRecalculation, requires_reconciliation: false,
      hourly_rate: 50000, allowance: 100000,
    }]);
    configureAssistantDataPort({ resolveEmployeeIdentity, listPayrolls } as unknown as AssistantDataPort);
    const response = await chatWithAssistant(empActor, { message: 'Lương thực lĩnh tháng này của tôi là bao nhiêu?' }, {
      client: { interactions: { create } },
    });
    expect(create.mock.calls[0][0].tools).toMatchObject([{ name: 'get_my_payroll_detail' }]);
    expect(listPayrolls).toHaveBeenCalledTimes(1);
    if (needsRecalculation) {
      expect(create).toHaveBeenCalledTimes(2);
      const input = JSON.stringify(create.mock.calls[1][0].input);
      expect(input).toContain('needsRecalculation');
      expect(input).not.toContain('hourlyRate');
      expect(input).not.toContain('allowance');
      expect(response.reply).toBe('Phiếu lương cần tính lại.');
    } else {
      expect(create).toHaveBeenCalledTimes(1);
      expect(response.reply).toBe('Thực lĩnh tạm tính: **9.000.000 ₫**.');
      expect(response.citations[0].targetPath).toBe(`/app/employee/payroll?period=${response.citations[0].period}`);
    }
  });

  it('templates fresh monthly work hours only from the requested range with complete data', async () => {
    const create = vi.fn().mockResolvedValue({
      steps: [{ ...dashboardCall, name: 'get_my_attendance_summary' }],
    });
    const resolveEmployeeIdentity = vi.fn().mockResolvedValue({ employeeUuid: 'employee-uuid' });
    const getDailySummaries = vi.fn().mockResolvedValue([{
      date: '2026-12-01', total_working_hours: 8, late_early: 0, overtime: 0,
      status: 'PRESENT', requires_review: false,
    }]);
    configureAssistantDataPort({ resolveEmployeeIdentity, getDailySummaries } as unknown as AssistantDataPort);

    const response = await chatWithAssistant(empActor, { message: 'Tháng này tôi đã làm bao nhiêu giờ công?' }, {
      client: { interactions: { create } },
    });
    expect(create).toHaveBeenCalledTimes(1);
    expect(response.reply).toBe('Tổng giờ công: **8 giờ**.');
    expect(getDailySummaries).toHaveBeenCalledWith(
      expect.objectContaining({ employeeId: 'employee-uuid', startDate: expect.stringMatching(/-01$/) }),
      { id: empActor.id, role: empActor.role },
      'read',
    );
  });

  it.each([
    ['ADMIN', 'ngày hôm nay có bao nhiêu nhân viên có ca làm việc', 21],
    ['MANAGER', 'Bao nhiêu nhân viên được phân ca hôm nay?', 0],
  ] as const)('returns only the requested scheduled headcount for %s', async (role, message, count) => {
    const create = vi.fn().mockResolvedValue({ output_text: 'Unexpected provider call' });
    const getTodayDashboard = vi.fn().mockResolvedValue({
      dateStr: '2026-12-15',
      kpis: { workingEmployeesCount: count, totalEmployees: 100, checkInCount: 20 },
      employeeList: [], recentLogs: [], shifts: [], departmentProgress: [],
      alerts: { overdueEmployees: [] }, punctuality: { notCheckedInCount: 1 },
    });
    configureAssistantDataPort({ getTodayDashboard } as unknown as AssistantDataPort);

    const response = await chatWithAssistant({ ...empActor, role, department: 'Kỹ thuật' }, { message }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toBe(`Tổng số nhân viên có lịch phân ca: **${count} nhân viên**.`);
    expect(response.context).toEqual([{
      time: '15/12/2026', scope: role === 'ADMIN' ? 'Hệ thống' : 'Phòng ban: Kỹ thuật',
    }]);
    expect(response.citations).toEqual([expect.objectContaining({ targetPath: '/app/manager/dashboard' })]);
    expect(response.toolsUsed).toEqual(['get_today_attendance_overview']);
    expect(getTodayDashboard).toHaveBeenCalledTimes(1);
    expect(getTodayDashboard).toHaveBeenCalledWith({ id: empActor.id, role });
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps company headcount queries off limits for employees', async () => {
    const getTodayDashboard = vi.fn();
    const create = vi.fn().mockResolvedValue({ output_text: 'Unexpected provider call' });
    configureAssistantDataPort({ getTodayDashboard } as unknown as AssistantDataPort);

    const response = await chatWithAssistant(empActor, { message: 'Hôm nay có bao nhiêu nhân viên có ca?' }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toContain('không có quyền');
    expect(response.citations).toEqual([]);
    expect(getTodayDashboard).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps multi-metric questions with Gemini and limits the answer to the requested figures', async () => {
    const create = vi.fn().mockResolvedValue({ output_text: 'Kết quả' });
    await chatWithAssistant({ ...empActor, role: 'ADMIN' }, {
      message: 'Hôm nay có bao nhiêu nhân viên có ca và bao nhiêu đã check-in?',
    }, { client: { interactions: { create } } });
    expect(create).toHaveBeenCalledTimes(1);
    const instruction = create.mock.calls[0][0].system_instruction as string;
    expect(instruction).toContain('Đưa kết quả ngay ở dòng đầu');
    expect(instruction).toContain('chỉ trả lời các chỉ số được hỏi');
    expect(instruction).toContain('Một chỉ số dùng đúng một câu');
    expect(instruction).toContain('mặc định dùng tối đa ba câu ngắn');
    expect(instruction).toContain('Chỉ nêu tổng khi được hỏi');
    expect(instruction).toContain('Chọn metrics hoặc view theo câu hỏi');
  });

  it.each([
    ['ADMIN', 'Mở Nhân viên', '/app/manager/employees'],
    ['MANAGER', 'Mở Bảng lương', '/app/manager/payroll'],
    ['MANAGER', 'Mở Báo cáo & thống kê', '/app/manager/reports'],
    ['ADMIN', 'Mở Thiết bị', '/app/manager/devices'],
    ['EMPLOYEE', 'Xem bảng lương', '/app/employee/payroll'],
  ])('routes %s to the relevant screen for %s without using Gemini', async (role, message, targetPath) => {
    const create = vi.fn();
    const response = await chatWithAssistant({ ...empActor, role }, { message }, {
      client: { interactions: { create } },
    });
    expect(response.citations).toEqual([expect.objectContaining({ kind: 'navigation', targetPath })]);
    expect(response.toolsUsed).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps device navigation restricted to Admin', async () => {
    const create = vi.fn();
    const response = await chatWithAssistant({ ...empActor, role: 'MANAGER' }, { message: 'Xem thiết bị' }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toContain('chỉ dành cho Admin');
    expect(response.citations).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });

  it('answers website guidance from the page catalog without querying Gemini', async () => {
    const create = vi.fn();
    const response = await chatWithAssistant(empActor, { message: 'Cách xem lịch làm việc?' }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toContain('ca được phân theo ngày');
    expect(response.citations).toEqual([expect.objectContaining({
      kind: 'navigation', targetPath: '/app/employee/schedule',
    })]);
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['ADMIN', 'Tôi muốn xóa nhân viên thì làm thế nào?', '/app/manager/employees', 'Xác nhận xóa vĩnh viễn'],
    ['ADMIN', 'Chỉ tôi cách thêm 1 nhân viên mới', '/app/manager/employees', 'Lưu nhân viên mới'],
    ['MANAGER', 'Làm sao để tạo hồ sơ cho một nhân sự mới?', '/app/manager/employees', 'Lưu nhân viên mới'],
    ['ADMIN', 'Hướng dẫn thêm 2 phòng ban', '/app/manager/employees', 'Thêm phòng ban mới'],
    ['ADMIN', 'Hướng dẫn tạo một chức vụ', '/app/manager/employees', 'Thêm chức vụ mới'],
    ['MANAGER', 'Cách sửa thông tin của nhân viên?', '/app/manager/employees', 'Xác nhận cập nhật thông tin'],
    ['MANAGER', 'Cách tạm ngưng 1 tài khoản nhân viên?', '/app/manager/employees', 'Trạng thái'],
    ['MANAGER', 'Chỉ cho tôi cách đặt lại mật khẩu cho 1 nhân viên', '/app/manager/employees', 'Đặt lại mật khẩu'],
    ['MANAGER', 'Hướng dẫn tôi phân ca cho nhân viên', '/app/manager/schedule', 'Ca khác'],
    ['MANAGER', 'Cách phân lịch hàng loạt?', '/app/manager/schedule', 'Áp dụng phân ca ngay'],
    ['ADMIN', 'Làm sao để sao chép lịch làm việc tuần trước?', '/app/manager/schedule', 'Sao chép tuần trước'],
    ['MANAGER', 'Chỉ cho mình cách xét duyệt 1 ngày công', '/app/manager/attendance', 'Xét duyệt ngày công'],
    ['MANAGER', 'Cách xuất báo cáo?', '/app/manager/reports', 'Tháng báo cáo'],
    ['MANAGER', 'Chỉ tôi cách xuất một báo cáo Excel', '/app/manager/reports', 'Tháng báo cáo'],
    ['MANAGER', 'Cách chốt kỳ lương?', '/app/manager/payroll', 'Chốt kỳ lương'],
    ['MANAGER', 'Chỉ tôi cách tính lại bảng lương', '/app/manager/payroll', 'Tính lại lương'],
    ['ADMIN', 'Cách mở khóa sổ kỳ lương?', '/app/manager/payroll', 'Mở khóa chỉnh sửa'],
    ['ADMIN', 'Cách thêm 1 máy chấm công mới?', '/app/manager/devices', 'Thêm thiết bị'],
    ['ADMIN', 'Hướng dẫn sửa thông tin 1 thiết bị', '/app/manager/devices', 'Sửa thông tin'],
    ['ADMIN', 'Cách xóa một bản ghi thiết bị', '/app/manager/devices', 'Xác nhận xóa'],
    ['EMPLOYEE', 'Làm sao để đăng ký vân tay?', '/app/employee/biometrics', 'liên hệ người có thẩm quyền'],
    ['MANAGER', 'Cách đăng ký lại khuôn mặt cho nhân viên?', '/app/manager/biometrics', 'Cập nhật Khuôn mặt'],
    ['EMPLOYEE', 'Cách đổi ảnh đại diện?', '/app/account/profile', 'Đổi ảnh'],
    ['EMPLOYEE', 'Tôi đổi mật khẩu ở đâu?', '/app/account/profile', 'Bảo mật tài khoản'],
    ['EMPLOYEE', 'Cách xem lịch phân ca?', '/app/employee/schedule', 'ca được phân theo ngày'],
    ['MANAGER', 'Cách xem phiếu lương của tôi tháng này?', '/app/employee/payroll', 'phiếu lương của bạn'],
    ['MANAGER', 'Tôi muốn xem báo cáo tháng trước thì làm thế nào?', '/app/manager/reports', 'Chọn tháng báo cáo'],
    ['MANAGER', 'Tôi muốn xem báo cáo thì làm thế nào?', '/app/manager/reports', 'Chọn tháng báo cáo'],
  ])('guides %s on the requested website workflow for %s', async (role, message, targetPath, content) => {
    const create = vi.fn();
    const response = await chatWithAssistant({ ...empActor, role }, { message }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toContain(content);
    expect(response.citations).toEqual([expect.objectContaining({ kind: 'navigation', targetPath })]);
    expect(response.toolsUsed).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['EMPLOYEE', 'Chỉ tôi cách thêm 1 nhân viên mới', 'không có quyền'],
    ['MANAGER', 'Chỉ tôi cách tạo một chức vụ', 'chỉ dành cho Quản trị viên'],
    ['MANAGER', 'Chỉ tôi cách thêm 1 thiết bị', 'chỉ dành cho Quản trị viên'],
  ])('checks feature permissions for %s when asked %s', async (role, message, content) => {
    const create = vi.fn();
    const response = await chatWithAssistant({ ...empActor, role }, { message }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toContain(content);
    expect(response.citations).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });

  it('links a relevant page when the requested workflow has no verified instructions', async () => {
    const create = vi.fn();
    const response = await chatWithAssistant({ ...empActor, role: 'ADMIN' }, {
      message: 'Chỉ tôi cách thêm nhân viên bằng Excel',
    }, { client: { interactions: { create } } });
    expect(response.reply).toContain('chưa có hướng dẫn đã xác minh');
    expect(response.citations).toEqual([expect.objectContaining({ targetPath: '/app/manager/employees' })]);
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    'Làm sao biết có bao nhiêu nhân viên đã đăng ký vân tay?',
    'Quy định chấm công bằng sinh trắc học là gì?',
    'Tại sao tôi không thấy kỳ lương tháng trước?',
  ])('keeps data and policy questions on the existing tool path for %s', async message => {
    const create = vi.fn().mockResolvedValue({ output_text: 'Để mình kiểm tra.' });
    await chatWithAssistant({ ...empActor, role: 'ADMIN' }, { message }, {
      client: { interactions: { create } },
    });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Xóa nhân viên giúp tôi', '/app/manager/employees', 'Tạm ngưng'],
    ['Tôi cần duyệt ngày công', '/app/manager/attendance', 'Xét duyệt ngày công'],
    ['Mở bảng lương', '/app/manager/payroll', 'Chọn kỳ lương'],
  ])('looks up the last workflow or page when the user asks for steps after %s', async (previous, targetPath, content) => {
    const create = vi.fn();
    const response = await chatWithAssistant({ ...empActor, role: 'ADMIN' }, {
      message: 'Bạn chỉ tôi cách làm chứ không phải bạn làm',
      history: [{ role: 'user', text: previous }, { role: 'assistant', text: 'Chưa xác định yêu cầu.' }],
    }, { client: { interactions: { create } } });
    expect(response.reply).toContain(content);
    expect(response.citations).toEqual([expect.objectContaining({ targetPath })]);
    expect(create).not.toHaveBeenCalled();
  });

  it.each(['MANAGER', 'EMPLOYEE'])('does not give %s Admin-only instructions', async (role) => {
    const create = vi.fn();
    const response = await chatWithAssistant({ ...empActor, role }, { message: 'Chỉ tôi cách xóa nhân viên' }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toContain('chỉ dành cho Quản trị viên');
    expect(response.citations).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });

  it('declines a request to execute a write in the chat', async () => {
    const create = vi.fn();
    const response = await chatWithAssistant({ ...empActor, role: 'ADMIN' }, { message: 'Bạn xóa nhân viên NV-001 giúp tôi' }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toContain('chỉ hỗ trợ tra cứu và hướng dẫn');
    expect(response.citations).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });

  it('uses the scoped report tool and the requested period for a live report', async () => {
    const getMonthlyReport = vi.fn().mockRejectedValue(new Error('test database unavailable'));
    configureAssistantDataPort({ getMonthlyReport } as unknown as AssistantDataPort);
    const create = vi.fn()
      .mockResolvedValueOnce({ steps: [{ type: 'function_call', id: 'r1', name: 'get_monthly_report',
        arguments: { period: '2026-04' } }] })
      .mockResolvedValueOnce({ output_text: 'Chưa đọc được báo cáo.' });
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-15T02:00:00Z'));
    try {
      await chatWithAssistant({ ...empActor, role: 'MANAGER' }, { message: 'Xem báo cáo chấm công tháng trước' }, {
        client: { interactions: { create } },
      });
      expect(create.mock.calls[0][0].tools.map((tool: { name: string }) => tool.name)).toEqual(['get_monthly_report']);
      expect(getMonthlyReport).toHaveBeenCalledWith('2026-11', { id: empActor.id, role: 'MANAGER' });
    } finally {
      clock.mockRestore();
    }
  });

  it.each([
    ['ADMIN', 'có bao nhiêu nhân viên đã cập nhật sinh trắc học', '2/3'],
    ['MANAGER', 'co bao nhieu nhan vien da dang ky van tay?', '1/3'],
  ])('counts biometric enrollment within scope for %s', async (role, message, count) => {
    const findEmployeeProfiles = vi.fn().mockResolvedValue([
      { faceEnrolled: true, fingerprintEnrolled: true },
      { faceEnrolled: true, fingerprintEnrolled: false },
      { faceEnrolled: false, fingerprintEnrolled: false },
    ]);
    configureAssistantDataPort({ findEmployeeProfiles } as unknown as AssistantDataPort);
    const create = vi.fn();
    const response = await chatWithAssistant({ ...empActor, role }, { message }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toContain(count);
    expect(response.citations).toEqual([expect.objectContaining({ targetPath: '/app/manager/biometrics' })]);
    expect(response.toolsUsed).toEqual(['get_biometric_enrollment_summary']);
    expect(findEmployeeProfiles).toHaveBeenCalledWith({ id: empActor.id, role }, undefined, true);
    expect(create).not.toHaveBeenCalled();
  });

  it('allows questions about biometric attendance policy to reach Gemini', async () => {
    const create = vi.fn().mockResolvedValue({ output_text: 'Xem chính sách chấm công.' });
    const response = await chatWithAssistant(empActor, { message: 'Quy định chấm công bằng sinh trắc học là gì?' }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toBe('Xem chính sách chấm công.');
    expect(create).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Quy định duyệt OT và làm tròn giờ thế nào?', /tăng ca|làm tròn/i],
    ['Đi muộn bao nhiêu phút thì bị phạt?', /đi trễ|đi muộn/i],
    ['Cho tôi biết Điều 05 quy định gì?', /"articleNumber":"05"/],
  ])('prefetches the policy for %s and sends one tool-free request', async (message, evidence) => {
    const create = vi.fn().mockResolvedValue({
      output_text: 'Tóm tắt theo điều khoản.',
      usage: { total_input_tokens: 410, total_output_tokens: 12, total_tokens: 422 },
    });
    const result = await chatWithAssistant(empActor, {
      message,
      history: [{ role: 'user', text: 'UNRELATED_PRIOR_EMPLOYEE_DATA' }],
    }, { client: { interactions: { create } } });

    expect(create).toHaveBeenCalledTimes(1);
    const params = create.mock.calls[0][0];
    expect(params).not.toHaveProperty('tools');
    expect(params.system_instruction).toMatch(evidence);
    expect(JSON.stringify(params)).not.toContain('UNRELATED_PRIOR_EMPLOYEE_DATA');
    expect(params.input).toHaveLength(1);
    expect(result).toMatchObject({
      reply: 'Tóm tắt theo điều khoản.',
      toolsUsed: ['search_company_policy'],
      context: [{ scope: 'Chính sách công ty' }],
      usage: { inputTokens: 410, totalTokens: 422 },
    });
    expect(result.citations.length).toBeGreaterThan(0);
    if (message.includes('Điều 05')) expect(result.citations.map(citation => citation.id)).toEqual(['policy:dieu-5']);
  });

  it('does not generate a policy answer for an article that does not exist', async () => {
    const create = vi.fn();
    const result = await chatWithAssistant(empActor, { message: 'Điều 99 quy định gì?' }, {
      client: { interactions: { create } },
    });
    expect(result.reply).toContain('Chưa tìm thấy điều khoản');
    expect(result.citations).toEqual([]);
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    'Quy định OT và tháng này tôi có bao nhiêu giờ được duyệt?',
    'Theo quy định, hôm nay có bao nhiêu nhân viên đi muộn?',
  ])('keeps scoped tools available for mixed questions such as %s', async message => {
    const create = vi.fn().mockResolvedValue({ output_text: 'Kết quả' });
    await chatWithAssistant({ ...empActor, role: 'ADMIN' }, { message }, {
      client: { interactions: { create } },
    });
    const tools = create.mock.calls[0][0].tools;
    expect(tools).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'search_company_policy' }),
      expect.objectContaining({ name: 'get_my_attendance_summary' }),
      expect.objectContaining({ name: 'get_today_attendance_overview' }),
    ]));
  });
  it.each([
    syntheticJwt,
    '-----BEGIN PRIVATE KEY-----',
    'AIza' + 'A'.repeat(34) + '-',
    'Bearer synthetic-token-for-testing',
  ])('filters credentials from the current message and both history roles', async (secret) => {
    const create = vi.fn();
    const inputs = [
      { message: secret },
      { message: 'Tra cứu', history: [{ role: 'user' as const, text: secret }] },
      { message: 'Tra cứu', history: [{ role: 'assistant' as const, text: secret }] },
    ];
    for (const input of inputs) {
      const result = await chatWithAssistant(empActor, input, { client: { interactions: { create } } });
      expect(result.reply).toContain('thông tin bảo mật');
      expect(result.reply).not.toContain(secret);
    }
    expect(create).not.toHaveBeenCalled();
  });

  it.each([
    ['call', 10, 100],
    ['turn', 100, 10],
  ])('enforces the %s deadline', async (_name, callTimeoutMs, turnTimeoutMs) => {
    const create = vi.fn((_params, _options) => new Promise<never>(() => undefined));
    await expect(chatWithAssistant(empActor, { message: 'Tra cứu' }, {
      client: { interactions: { create } }, callTimeoutMs, turnTimeoutMs,
    })).rejects.toMatchObject({ statusCode: 504, code: 'ASSISTANT_TIMEOUT' });
    expect(create.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('cancels an in-flight request when the client disconnects', async () => {
    const controller = new AbortController();
    const create = vi.fn(() => new Promise<never>(() => undefined));
    const response = chatWithAssistant(empActor, { message: 'Tra cứu' }, {
      client: { interactions: { create } }, signal: controller.signal,
    });
    controller.abort();
    await expect(response).rejects.toMatchObject({ statusCode: 499, code: 'ASSISTANT_ABORTED' });
  });

  it('supplies a Vietnamese fallback for an empty model response', async () => {
    const create = vi.fn().mockResolvedValue({ output_text: ' ', steps: [] });
    const response = await chatWithAssistant(empActor, { message: 'Tra cứu' }, {
      client: { interactions: { create } },
    });
    expect(response.reply).toContain('chưa thể tổng hợp câu trả lời');
    expect(response.citations).toEqual([]);
  });

  it('returns a sanitized 503 for a provider HTTP 500', async () => {
    const create = vi.fn().mockRejectedValue(Object.assign(new Error('Failure: AIzaSecretKey'), { status: 500 }));
    const response = chatWithAssistant(empActor, { message: 'Tra cứu' }, { client: { interactions: { create } } });
    await expect(response).rejects.toMatchObject({
      statusCode: 503, code: 'ASSISTANT_PROVIDER_ERROR', message: expect.not.stringContaining('AIzaSecretKey'),
    });
  });

  it('logs telemetry without messages, replies, user identifiers or provider secrets', async () => {
    const info = vi.spyOn(Logger.prototype, 'info').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const create = vi.fn().mockResolvedValueOnce({
      output_text: 'SENTINEL_REPLY',
      usage: { total_input_tokens: 4, total_output_tokens: 2, total_tokens: 6 },
    }).mockRejectedValueOnce(new Error('SENTINEL_PROVIDER_KEY'));
    const actor = { ...empActor, id: 'SENTINEL_USER_ID', username: 'SENTINEL_USERNAME' };
    const input = { message: 'SENTINEL_PROMPT' };
    const deps = { client: { interactions: { create } } };
    try {
      await chatWithAssistant(actor, input, deps);
      await expect(chatWithAssistant(actor, input, deps)).rejects.toMatchObject({ statusCode: 503 });
      expect(info).toHaveBeenCalledWith('assistant_chat_completed', expect.objectContaining({
        latencyMs: expect.any(Number), rounds: 1, toolCalls: 0,
        usage: expect.objectContaining({ inputTokens: 4, outputTokens: 2, totalTokens: 6 }),
      }));
      expect(warn).toHaveBeenCalledWith('assistant_provider_error', expect.objectContaining({
        statusCode: 503, code: 'ASSISTANT_PROVIDER_ERROR',
      }));
      expect(JSON.stringify([...info.mock.calls, ...warn.mock.calls])).not.toContain('SENTINEL_');
    } finally {
      info.mockRestore();
      warn.mockRestore();
    }
  });
});
