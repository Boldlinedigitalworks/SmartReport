import type { PlatformEnvironment, SchoolMember, StaffInvitationPublicRecord } from '../types/smartreport';

export type ActivationRecoveryAction =
  | 'complete_fresh'
  | 'already_active'
  | 'resume_partial_member'
  | 'blocked_other_school'
  | 'blocked_used_by_other'
  | 'blocked_staff_id_mismatch';

export interface ActivationRecoveryInput {
  uid: string;
  invitation: Pick<
    StaffInvitationPublicRecord,
    'environment' | 'schoolId' | 'staffId' | 'status' | 'usedByUid' | 'expiresAt'
  >;
  existingUserLink: { schoolId: string; environment: PlatformEnvironment } | null;
  existingMember: Pick<SchoolMember, 'uid' | 'schoolId' | 'staffId' | 'status'> | null;
  nowMs?: number;
}

/**
 * Pure state machine deciding how to safely complete or recover a staff
 * invitation activation without creating duplicate links, hijacking accounts,
 * or mixing tenants.
 */
export function resolveActivationRecoveryAction(
  input: ActivationRecoveryInput
): ActivationRecoveryAction {
  const { uid, invitation, existingUserLink, existingMember } = input;

  // Never allow linking an account that already belongs to another school or environment.
  if (
    existingUserLink &&
    (existingUserLink.schoolId !== invitation.schoolId ||
      existingUserLink.environment !== invitation.environment)
  ) {
    return 'blocked_other_school';
  }

  // If the invitation was already redeemed by a different user, always block.
  if (invitation.status === 'Used' && invitation.usedByUid && invitation.usedByUid !== uid) {
    return 'blocked_used_by_other';
  }

  // Existing member record in this school: verify Staff ID matches strictly.
  if (existingMember) {
    const existingStaffId = existingMember.staffId.trim().toLowerCase();
    const inviteStaffId = invitation.staffId.trim().toLowerCase();
    if (existingStaffId !== inviteStaffId) {
      return 'blocked_staff_id_mismatch';
    }
    if (
      existingMember.status === 'Active' &&
      existingUserLink &&
      invitation.status === 'Used' &&
      invitation.usedByUid === uid
    ) {
      return 'already_active';
    }
    return 'resume_partial_member';
  }

  // No member record exists yet (fresh activation or interrupted after Auth user creation).
  return 'complete_fresh';
}

export function isEmailAlreadyInUseError(error: unknown): boolean {
  if (!error) return false;
  if (
    typeof error === 'object' &&
    'code' in error &&
    (error as { code?: unknown }).code === 'auth/email-already-in-use'
  ) {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error);
  return /auth\/email-already-in-use/i.test(msg);
}

/**
 * Resolves the authentication email used when redeeming a staff invitation.
 * - If the user supplied an optional real email, normalize and use it.
 * - If left blank, synthesize a unique invitation-scoped identity using the
 *   invitation's `tokenHash` prefix so re-issued Staff IDs after school resets,
 *   staff removals, or Principal takeovers never collide with leftover Auth
 *   accounts on Firebase Spark (no Admin SDK). Retrying the exact same
 *   invitation remains deterministic for safe interrupted-activation recovery.
 */
export function buildInviteAuthEmail(params: {
  optionalEmail: string;
  schoolCode: string;
  staffId: string;
  tokenHash: string;
}): string {
  const trimmedEmail = params.optionalEmail.trim().toLowerCase();
  if (trimmedEmail) {
    return trimmedEmail;
  }
  const cleanSchoolCode = params.schoolCode.toLowerCase().replace(/[^a-z0-9]/g, '') || 'school';
  const cleanStaffId = params.staffId.toLowerCase().replace(/[^a-z0-9]/g, '') || 'staff';
  const tokenSuffix = params.tokenHash.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
  if (tokenSuffix) {
    return `${cleanStaffId}.${cleanSchoolCode}.${tokenSuffix}@staff.smartreport.local`;
  }
  return `${cleanStaffId}.${cleanSchoolCode}@staff.smartreport.local`;
}

