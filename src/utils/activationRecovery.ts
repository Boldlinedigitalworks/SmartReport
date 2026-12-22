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
