import nodemailer from 'nodemailer';
import { ADMIN_EMAIL } from '@/lib/admin-auth';

export function adminEmailConfigured() {
  return Boolean(process.env.ADMIN_SMTP_HOST && process.env.ADMIN_SMTP_USER && process.env.ADMIN_SMTP_PASSWORD);
}

export async function sendAdminEmailCode(code: string) {
  await sendVerificationEmail(ADMIN_EMAIL, code, 'کد ورود مدیریت آرینو');
}

export async function sendVerificationEmail(email: string, code: string, subject = 'کد ورود آرینو') {
  if (!adminEmailConfigured()) throw new Error('ADMIN_EMAIL_NOT_CONFIGURED');
  const transport = nodemailer.createTransport({
    host: process.env.ADMIN_SMTP_HOST,
    port: 465,
    secure: true,
    auth: { user: process.env.ADMIN_SMTP_USER, pass: process.env.ADMIN_SMTP_PASSWORD },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 10_000,
  });
  const result = await transport.sendMail({
    from: process.env.ADMIN_SMTP_USER,
    to: email,
    subject,
    text: `کد تأیید آرینو: ${code}\nاین کد تا ۵ دقیقه معتبر است. آن را در اختیار دیگران قرار ندهید.`,
  });
  console.info('Verification email accepted by SMTP', { messageId: result.messageId, acceptedCount: result.accepted.length });
}
