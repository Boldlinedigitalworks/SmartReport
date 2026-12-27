/**
 * Central user-facing message mapper and safe internal diagnostic logger.
 * Ensures ordinary users never see internal vendor names, raw error codes,
 * database paths, or stack traces while preserving safe diagnostics for logs.
 */

export type AuthMessageContext =
  | 'sign_in'
  | 'google_sign_in'
  | 'invite_lookup'
  | 'invite_activation'
  | 'password_setup'
  | 'password_change'
  | 'school_registration'
  | 'general';

function extractErrorCode(error: unknown): string {
  if (!error) return '';
  if (typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string') {
    return (error as { code: string }).code;
  }
  const raw = error instanceof Error ? error.message : String(error);
  const match = raw.match(/\(?(auth\/[a-z0-9-]+)\)?/i);
  if (match) return match[1].toLowerCase();
  if (/permission[-_ ]denied|missing or insufficient permissions/i.test(raw)) {
    return 'permission-denied';
  }
  if (/resource[-_ ]exhausted|quota exceeded|free daily/i.test(raw)) {
    return 'resource-exhausted';
  }
  if (/offline|network-request-failed|failed to fetch|unavailable/i.test(raw)) {
    return 'network-request-failed';
  }
  return '';
}

function extractSafeErrorHint(error: unknown): string {
  if (!error) return '';
  const code = extractErrorCode(error);
  if (code) return code;
  if (error instanceof Error) {
    return error.name || 'Error';
  }
  return 'UnknownError';
}

const EXPECTED_USER_AUTH_CODES = new Set([
  'auth/invalid-credential',
  'auth/wrong-password',
  'auth/user-not-found',
  'auth/invalid-email',
  'auth/too-many-requests',
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
]);

export function logSafeDiagnostic(
  context: string,
  error: unknown,
  meta?: Record<string, string | number | boolean | null | undefined>
): void {
  const code = extractSafeErrorHint(error);
  const payload = {
    context,
    code,
    timestamp: new Date().toISOString(),
    ...(meta ?? {}),
  };
  if (EXPECTED_USER_AUTH_CODES.has(code)) {
    console.warn('[SmartReport diagnostic]', payload);
  } else {
    console.error('[SmartReport diagnostic]', payload);
  }
}

/**
 * Maps internal authentication, permission, and service errors to calm,
 * professional messages safe to display to end users.
 */
export function toUserFriendlyMessage(
  error: unknown,
  context: AuthMessageContext = 'general'
): string {
  const code = extractErrorCode(error);

  if (code === 'resource-exhausted') {
    return 'The daily service limit has been reached. Your school records remain safe. Please try again later.';
  }
  if (
    code === 'network-request-failed' ||
    code === 'auth/network-request-failed' ||
    code === 'unavailable' ||
    code === 'deadline-exceeded'
  ) {
    return 'Unable to connect right now. Please check your internet connection and try again.';
  }
  if (code === 'permission-denied') {
    return 'You do not have permission to perform this action. Please contact your school Principal or System Administrator.';
  }

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return context === 'password_change'
        ? 'Your current password is incorrect. Please check and try again.'
        : 'Invalid Staff ID, email, or password. Please check your details and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid Staff ID or email address.';
    case 'auth/too-many-requests':
      return 'Too many unsuccessful attempts. Please wait a few minutes and try again.';
    case 'auth/user-disabled':
      return 'This account has been suspended. Please contact your school Principal or System Administrator.';
    case 'auth/email-already-in-use':
      return context === 'invite_activation'
        ? 'An account is already registered with this email address. Please sign in directly using your existing credentials or contact your school Principal for help.'
        : 'An account already exists with this email address. Please sign in instead.';
    case 'auth/operation-not-allowed':
      return 'Password sign-in is currently unavailable. Please use Google Sign-In or contact your System Administrator.';
    case 'auth/weak-password':
      return 'Please choose a stronger password with at least 8 characters.';
    case 'auth/requires-recent-login':
      return 'For your security, please enter your current password or sign out and sign in again before changing your password.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Sign-in was cancelled before completing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Please allow pop-ups for SmartReport and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'This email address is linked to a different sign-in method. Please sign in with your original method or contact your school Principal.';
    case 'auth/credential-already-in-use':
    case 'auth/provider-already-linked':
      return 'A password login is already configured for this account.';
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return 'This link is no longer valid or has expired. Please request a new invitation from your school Principal.';
    default:
      break;
  }

  switch (context) {
    case 'sign_in':
      return 'Unable to sign in right now. Please check your credentials and try again.';
    case 'google_sign_in':
      return 'Google sign-in could not be completed. Please try again.';
    case 'invite_lookup':
      return 'We could not verify that invitation right now. Please check the code or link and try again.';
    case 'invite_activation':
      return 'Account activation could not be completed. Please try again or contact your school Principal for a fresh invitation.';
    case 'password_setup':
      return 'Your password could not be saved right now. Please verify your entries and try again.';
    case 'password_change':
      return 'Unable to update your password. Please verify your current password and try again.';
    case 'school_registration':
      return 'Your school registration request could not be submitted. Please check your details and try again.';
    default:
      return 'Unable to complete your request right now. Please try again.';
  }
}

export function getInvitationStatusMessage(
  status: 'Used' | 'Revoked' | 'Expired' | 'NotFound' | 'Invalid'
): string {
  switch (status) {
    case 'Used':
      return 'This invitation has already been used. Please sign in with your Staff ID and password.';
    case 'Revoked':
      return 'This invitation has been revoked. Please contact your school Principal for a new invitation.';
    case 'Expired':
      return 'This invitation has expired. Please contact your school Principal for a fresh invitation.';
    case 'Invalid':
      return 'This invitation link or code is invalid. Please check it and try again.';
    case 'NotFound':
    default:
      return 'No matching invitation was found. Please check your activation code or link, or contact your school Principal.';
  }
}

export function validateNewPassword(
  password: string,
  confirmPassword: string
): { valid: boolean; error?: string } {
  if (!password || password.length < 8) {
    return {
      valid: false,
      error: 'Password must be at least 8 characters long.',
    };
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return {
      valid: false,
      error: 'Password must include at least one letter and one number.',
    };
  }
  if (password !== confirmPassword) {
    return {
      valid: false,
      error: 'Password and confirmation do not match.',
    };
  }
  return { valid: true };
}
