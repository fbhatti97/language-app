// Pure helpers for the in-app email-code sign-up / sign-in flow (no Supabase import,
// so they are unit-testable in node).

// Supabase email OTP length is configurable (6-10 digits); this project sends 8.
export const CODE_MIN_LENGTH = 6;
export const CODE_MAX_LENGTH = 10;
/** Auto-verify only at this length, so typing a longer code isn't cut off early. */
export const CODE_AUTO_SUBMIT_LENGTH = 8;
export const RESEND_COOLDOWN_S = 60;

/** Keep digits only (handles pasted "123 456" or "Code: 123-456"), capped at CODE_MAX_LENGTH. */
export function normalizeCode(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, CODE_MAX_LENGTH);
}

/** Verify button enabled: 6 to 10 digits. */
export function isCompleteCode(code: string): boolean {
  return new RegExp(`^\\d{${CODE_MIN_LENGTH},${CODE_MAX_LENGTH}}$`).test(code);
}

export function shouldAutoSubmit(code: string): boolean {
  return new RegExp(`^\\d{${CODE_AUTO_SUBMIT_LENGTH}}$`).test(code);
}

export const CODE_INVALID_TEXT = 'That code is wrong or has expired. Check the newest email, or tap Resend code.';

/** Seconds Supabase asks us to wait ("…you can only request this after 42 seconds."), else null. */
export function retryAfterSeconds(message: string): number | null {
  const m = /after (\d+) seconds?/i.exec(message);
  return m ? Number(m[1]) : null;
}

/** Supabase returns an obfuscated user with no identities when the email is already registered. */
export function isExistingUserSignup(user: { identities?: unknown[] | null } | null | undefined): boolean {
  return !!user && Array.isArray(user.identities) && user.identities.length === 0;
}

export function isEmailNotConfirmed(message: string): boolean {
  return /not confirmed/i.test(message);
}

/** Turn a Supabase auth error message into friendly, actionable copy. */
export function friendlyAuthError(message: string): string {
  const msg = (message || '').trim();
  if (/token has expired|expired or is invalid|invalid.*(otp|token|code)|otp.*(expired|invalid)/i.test(msg)) return CODE_INVALID_TEXT;
  const wait = retryAfterSeconds(msg);
  if (wait !== null) return `Please wait ${wait} second${wait === 1 ? '' : 's'} before asking for another code.`;
  if (/rate limit|too many/i.test(msg)) return 'Too many emails were requested. Wait a few minutes, then try again.';
  if (/invalid login credentials/i.test(msg)) return 'Wrong email or password. Check them and try again, or tap Email me a code.';
  if (isEmailNotConfirmed(msg)) return 'Your email is not confirmed yet. Enter the code we emailed you.';
  if (/already (been )?registered|already exists/i.test(msg)) return 'This email already has an account. Tap Back and use Sign in.';
  if (/signups? not allowed|user not found/i.test(msg)) return 'No account found for this email. Tap Back and use Create account.';
  if (/failed to fetch|network|load failed/i.test(msg)) return "Couldn't reach the server. Check your connection and try again.";
  if (/password/i.test(msg) && /at least|characters|weak/i.test(msg)) return msg.endsWith('.') ? msg : msg + '.';
  return msg || 'Something went wrong. Please try again.';
}
