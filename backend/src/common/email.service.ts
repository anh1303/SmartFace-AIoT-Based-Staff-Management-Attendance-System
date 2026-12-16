import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { Logger } from './logger.js';

const emailLogger = new Logger('EmailService');

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolvePrimaryOrigin(raw: string): string {
  return raw.split(',')[0]?.trim().replace(/\/+$/, '') || '';
}

export interface SendAccountCredentialsOptions {
  to: string;
  fullName: string;
  employeeCode: string;
  rawPassword: string;
  loginUrl?: string;
  subject?: string;
  type?: 'create' | 'reset';
  simulate?: boolean;
}

export interface EmailSendResult {
  success: boolean;
  simulated?: boolean;
  messageId?: string;
  error?: string;
}

async function sendViaGas(params: {
  url: string;
  secret: string;
  to: string;
  subject: string;
  textContent: string;
  htmlContent?: string;
}): Promise<{ messageId?: string }> {
  const response = await fetch(params.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'follow',
    body: JSON.stringify({
      secret: params.secret,
      to: params.to,
      subject: params.subject,
      text: params.textContent,
      html: params.htmlContent,
      senderName: 'SmartFace AIoT',
    }),
    signal: AbortSignal.timeout(15000),
  });
  const rawText = await response.text().catch(() => '');
  if (!response.ok) {
    throw new Error(`GAS Email ${response.status}: ${rawText.slice(0, 200)}`);
  }
  let data: { ok?: boolean; error?: string } = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error(`GAS Email invalid JSON: ${rawText.slice(0, 200)}`);
  }
  if (!data.ok) {
    throw new Error(`GAS Email error: ${data.error || 'Unknown error'}`);
  }
  return { messageId: `gas-${Date.now()}` };
}

async function sendViaResend(params: {
  apiKey: string;
  to: string;
  subject: string;
  textContent: string;
  htmlContent?: string;
}): Promise<{ messageId?: string }> {
  const from = env.RESEND_FROM?.trim() || 'SmartFace AIoT <onboarding@resend.dev>';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [params.to],
      subject: params.subject,
      text: params.textContent,
      ...(params.htmlContent ? { html: params.htmlContent } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Resend API ${response.status}: ${body.slice(0, 200)}`);
  }
  const data = (await response.json().catch(() => ({}))) as { id?: string };
  return { messageId: data.id };
}

export async function sendPasswordChangedEmail(to: string): Promise<'sent' | 'unavailable' | 'failed'> {
  const gasUrl = env.GAS_EMAIL_URL?.trim();
  const resendApiKey = env.RESEND_API_KEY?.trim();
  const smtpUser = env.SMTP_USER?.trim();
  const smtpPass = env.SMTP_PASS?.trim();
  if (!gasUrl && !resendApiKey && (!smtpUser || !smtpPass)) return 'unavailable';
  const subject = '[SmartFace AIoT] Mật khẩu tài khoản đã được thay đổi';
  const text = `Xin chào,

Mật khẩu tài khoản truy cập hệ thống SmartFace AIoT của bạn đã được thay đổi thành công.

Nếu bạn không thực hiện thay đổi này, vui lòng liên hệ ngay với Quản trị viên hệ thống để được hỗ trợ bảo vệ tài khoản.

Vui lòng không chia sẻ mật khẩu với bất kỳ ai.

Trân trọng,
Bộ phận Quản trị Hệ thống
SmartFace AIoT Attendance System`;
  try {
    if (gasUrl) {
      await sendViaGas({ url: gasUrl, secret: env.GAS_EMAIL_SECRET?.trim() || '', to, subject, textContent: text });
      return 'sent';
    }
    if (resendApiKey) {
      await sendViaResend({ apiKey: resendApiKey, to, subject, textContent: text });
      return 'sent';
    }
    const transporter = nodemailer.createTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_SECURE, auth: { user: smtpUser, pass: smtpPass }, connectionTimeout: 10000, greetingTimeout: 5000, socketTimeout: 15000 });
    await transporter.sendMail({
      from: env.SMTP_FROM,
      to,
      subject,
      text,
    });
    return 'sent';
  } catch (error) {
    emailLogger.error('Không thể gửi thông báo đổi mật khẩu:', error);
    return 'failed';
  }
}

/**
 * Gửi email thông báo tài khoản truy cập hệ thống cho nhân viên mới.
 * Tiêu đề thư (Subject) được định dạng chuẩn: [SmartFace AIoT] Thông tin tài khoản truy cập hệ thống - {Họ tên} ({Mã NV})
 * Nếu chưa cấu hình SMTP_USER / SMTP_PASS trong .env hoặc bật cờ simulate, hệ thống sẽ log thông tin ra console
 * để đảm bảo luồng tạo nhân viên không bị gián đoạn hay phát sinh lỗi 500.
 */
export async function sendAccountCredentialsEmail(
  options: SendAccountCredentialsOptions
): Promise<EmailSendResult> {
  const { to, fullName, employeeCode, rawPassword, type = 'create' } = options;
  const isReset = type === 'reset';
  const loginUrl = options.loginUrl || `${resolvePrimaryOrigin(env.CLIENT_URL || env.CORS_ORIGIN)}/login`;
  
  // Tiêu đề email súc tích, chuyên nghiệp, rõ danh tính và mục đích
  const emailSubject = options.subject || (isReset
    ? `[SmartFace AIoT] Đặt lại mật khẩu tài khoản truy cập hệ thống - ${fullName} (${employeeCode})`
    : `[SmartFace AIoT] Thông tin tài khoản truy cập hệ thống - ${fullName} (${employeeCode})`);
  const safeSubject = escapeHtml(emailSubject);
  const safeFullName = escapeHtml(fullName);
  const safeEmployeeCode = escapeHtml(employeeCode);
  const safeRawPassword = escapeHtml(rawPassword);
  const safeLoginUrl = escapeHtml(loginUrl);

  const textHeader = isReset
    ? 'THÔNG BÁO ĐẶT LẠI MẬT KHẨU TÀI KHOẢN HỆ THỐNG SMARTFACE AIoT'
    : 'THÔNG BÁO KHỞI TẠO TÀI KHOẢN TRUY CẬP HỆ THỐNG SMARTFACE AIoT';
  const htmlHeading = isReset
    ? 'Đặt lại mật khẩu tài khoản'
    : 'Khởi tạo tài khoản nhân viên mới';
  const introText = isReset
    ? 'Mật khẩu tài khoản truy cập hệ thống Quản lý Nhân sự & Chấm công của bạn vừa được Quản trị viên đặt lại thành công.'
    : 'Chào mừng bạn gia nhập đội ngũ của chúng tôi. Tài khoản truy cập hệ thống Quản lý Nhân sự & Chấm công của bạn đã được khởi tạo thành công để phục vụ cho việc theo dõi lịch phân ca, dữ liệu chấm công và bảng lương hàng tháng.';
  const passwordLabel = isReset ? 'Mật khẩu tạm thời:' : 'Mật khẩu khởi tạo:';
  const securityNote = isReset
    ? 'Để bảo mật thông tin cá nhân và dữ liệu lương, vui lòng đăng nhập bằng mật khẩu tạm thời trên và đổi lại mật khẩu mới ngay lập tức. Nếu bạn không yêu cầu đặt lại mật khẩu, hãy liên hệ ngay với Quản trị viên hệ thống.'
    : 'Để bảo mật thông tin cá nhân và dữ liệu lương, vui lòng đăng nhập và đổi lại mật khẩu mới ngay trong lần truy cập đầu tiên. Tuyệt đối không chia sẻ mật khẩu này cho bất kỳ ai khác.';

  const textContent = `============================================================
${textHeader}
============================================================

Xin chào ${fullName},

${introText}

Bạn có thể đăng nhập vào hệ thống tại địa chỉ ${loginUrl} bằng thông tin dưới đây:

Tên đăng nhập: ${employeeCode}
${passwordLabel} ${rawPassword}

${securityNote}

Nếu bạn gặp khó khăn trong quá trình đăng nhập hoặc thông tin hồ sơ có sai sót, vui lòng liên hệ bộ phận Nhân sự hoặc Quản trị viên hệ thống để được hỗ trợ kịp thời.

Trân trọng,
Bộ phận Quản trị Hệ thống Nhân sự
SmartFace AIoT Attendance System`;

  const htmlContent = `
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeSubject}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #1e293b; background-color: #f8fafc; margin: 0; padding: 24px; }
    .card { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .header { background: linear-gradient(135deg, #4f46e5, #7c3aed); padding: 28px 24px; text-align: center; color: #ffffff; }
    .header h1 { margin: 0; font-size: 20px; font-weight: 700; letter-spacing: 0.5px; }
    .header p { margin: 6px 0 0; font-size: 13px; opacity: 0.9; }
    .content { padding: 32px 28px; }
    .greeting { font-size: 16px; font-weight: 600; color: #0f172a; margin-bottom: 16px; }
    .credentials-box { background-color: #f1f5f9; border-left: 4px solid #6366f1; padding: 18px 20px; border-radius: 8px; margin: 24px 0; }
    .cred-row { margin: 8px 0; font-size: 15px; display: flex; align-items: center; }
    .cred-label { color: #64748b; font-weight: 500; min-width: 140px; }
    .cred-value { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-weight: 700; color: #1e293b; font-size: 16px; background: #e2e8f0; padding: 3px 10px; border-radius: 6px; letter-spacing: 0.5px; }
    .btn-container { text-align: center; margin: 30px 0; }
    .btn { display: inline-block; background: linear-gradient(135deg, #4f46e5, #7c3aed); color: #ffffff !important; padding: 12px 32px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 15px; box-shadow: 0 2px 4px rgba(79, 70, 229, 0.3); }
    .warning { font-size: 13px; color: #92400e; background-color: #fef3c7; border: 1px solid #fde68a; padding: 14px 18px; border-radius: 8px; margin-top: 24px; line-height: 1.5; }
    .footer { border-top: 1px solid #e2e8f0; padding: 20px 28px; font-size: 13px; color: #64748b; background-color: #fafafa; }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <h1>HỆ THỐNG QUẢN LÝ NHÂN SỰ & CHẤM CÔNG</h1>
      <p>SmartFace AIoT Attendance System</p>
    </div>
    <div class="content">
      <div style="margin-bottom: 22px; padding-bottom: 14px; border-bottom: 1px solid #f1f5f9;">
        <span style="display: inline-block; background-color: #e0e7ff; color: #4338ca; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 9999px; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 6px;">
          Thông Báo Chính Thức
        </span>
        <h2 style="margin: 6px 0 0; font-size: 18px; color: #0f172a; font-weight: 700;">
          ${escapeHtml(htmlHeading)}
        </h2>
      </div>

      <div class="greeting">Xin chào ${safeFullName},</div>
      <p>${escapeHtml(introText)}</p>
      
      <p>Bạn có thể đăng nhập vào hệ thống tại địa chỉ <a href="${safeLoginUrl}" target="_blank" rel="noopener noreferrer" style="color: #4f46e5; font-weight: 600; text-decoration: underline;">${safeLoginUrl}</a> bằng thông tin dưới đây:</p>

      <div class="credentials-box">
        <div class="cred-row">
          <span class="cred-label">Tên đăng nhập:</span> 
          <span class="cred-value">${safeEmployeeCode}</span>
        </div>
        <div class="cred-row">
          <span class="cred-label">${escapeHtml(passwordLabel)}</span> 
          <span class="cred-value">${safeRawPassword}</span>
        </div>
      </div>

      <div class="btn-container">
        <a href="${safeLoginUrl}" class="btn" target="_blank" rel="noopener noreferrer">Đăng Nhập Vào Hệ Thống</a>
      </div>

      <div class="warning">
        <strong>⚠️ Lưu ý bảo mật:</strong> ${escapeHtml(securityNote)}
      </div>

      <p style="margin-top: 24px; font-size: 14px; color: #475569;">Nếu bạn gặp khó khăn trong quá trình đăng nhập hoặc thông tin hồ sơ có sai sót, vui lòng liên hệ bộ phận Nhân sự hoặc Quản trị viên hệ thống để được hỗ trợ kịp thời.</p>
    </div>
    <div class="footer">
      Trân trọng,<br>
      <strong>Bộ phận Quản trị Hệ thống Nhân sự</strong><br>
      <span style="font-size: 12px; color: #94a3b8;">SmartFace AIoT Attendance System</span>
    </div>
  </div>
</body>
</html>`;

  // Kiểm tra cờ mô phỏng hoặc cấu hình GAS / Resend / SMTP
  const gasUrl = env.GAS_EMAIL_URL?.trim();
  const resendApiKey = env.RESEND_API_KEY?.trim();
  const smtpUser = env.SMTP_USER?.trim();
  const smtpPass = env.SMTP_PASS?.trim();

  if (options.simulate || (!gasUrl && !resendApiKey && (!smtpUser || !smtpPass))) {
    emailLogger.warn(`[Simulated Mode] ${options.simulate ? 'Chế độ test mô phỏng được kích hoạt' : 'Chưa cấu hình GAS_EMAIL_URL, RESEND_API_KEY hoặc SMTP_USER / SMTP_PASS trong .env'}`);
    emailLogger.info(`Mô phỏng gửi email tài khoản: To=${to}, Username=${employeeCode}, LoginUrl=${loginUrl} (password redacted)`);
    return { success: true, simulated: true };
  }

  if (gasUrl) {
    try {
      const info = await sendViaGas({
        url: gasUrl,
        secret: env.GAS_EMAIL_SECRET?.trim() || '',
        to,
        subject: emailSubject,
        textContent,
        htmlContent,
      });
      emailLogger.info(`Đã gửi email tài khoản qua Google Apps Script thành công tới ${to} (MessageId: ${info.messageId ?? 'n/a'})`);
      return { success: true, simulated: false, messageId: info.messageId };
    } catch (error: any) {
      emailLogger.error(`Lỗi khi gửi email qua Google Apps Script tới ${to}:`, error?.message || error);
      return { success: false, simulated: false, error: error?.message || 'Lỗi gửi email qua Google Apps Script' };
    }
  }

  if (resendApiKey) {
    try {
      const info = await sendViaResend({
        apiKey: resendApiKey,
        to,
        subject: emailSubject,
        textContent,
        htmlContent,
      });
      emailLogger.info(`Đã gửi email tài khoản qua Resend thành công tới ${to} (MessageId: ${info.messageId ?? 'n/a'})`);
      return { success: true, simulated: false, messageId: info.messageId };
    } catch (error: any) {
      emailLogger.error(`Lỗi khi gửi email qua Resend tới ${to}:`, error?.message || error);
      return { success: false, simulated: false, error: error?.message || 'Lỗi gửi email qua Resend' };
    }
  }

  try {
    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST || 'smtp.gmail.com',
      port: env.SMTP_PORT || 587,
      secure: env.SMTP_SECURE,
      auth: {
        user: smtpUser,
        pass: smtpPass,
      },
      connectionTimeout: 10000,
      greetingTimeout: 5000,
      socketTimeout: 15000,
    });

    const info = await transporter.sendMail({
      from: env.SMTP_FROM || `"SmartFace AIoT" <${smtpUser}>`,
      to,
      subject: emailSubject,
      text: textContent,
      html: htmlContent,
    });

    emailLogger.info(`Đã gửi email kích hoạt tài khoản thành công tới ${to} (MessageId: ${info.messageId})`);
    return { success: true, simulated: false, messageId: info.messageId };
  } catch (error: any) {
    emailLogger.error(`Lỗi khi gửi email qua SMTP tới ${to}:`, error?.message || error);
    return { success: false, simulated: false, error: error?.message || 'Lỗi gửi email không xác định' };
  }
}
