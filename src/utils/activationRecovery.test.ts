import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isEmailAlreadyInUseError,
  resolveActivationRecoveryAction,
} from './activationRecovery';

const baseInvite = {
  environment: 'live' as const,
  schoolId: 'sch_live_001',
  staffId: 'SMR-STF-004',
  status: 'Pending' as const,
  expiresAt: '2099-01-01T00:00:00.000Z',
};

test('resolveActivationRecoveryAction handles fresh activation cleanly', () => {
  assert.equal(
    resolveActivationRecoveryAction({
      uid: 'uid_teacher_1',
      invitation: baseInvite,
      existingUserLink: null,
      existingMember: null,
    }),
    'complete_fresh'
  );
});

test('resolveActivationRecoveryAction resumes partial activation when member matches Staff ID', () => {
  assert.equal(
    resolveActivationRecoveryAction({
      uid: 'uid_teacher_1',
      invitation: baseInvite,
      existingUserLink: null,
      existingMember: {
        uid: 'uid_teacher_1',
        schoolId: 'sch_live_001',
        staffId: 'SMR-STF-004',
        status: 'Active',
      },
    }),
    'resume_partial_member'
  );
});

test('resolveActivationRecoveryAction detects already completed activation by same user', () => {
  assert.equal(
    resolveActivationRecoveryAction({
      uid: 'uid_teacher_1',
      invitation: { ...baseInvite, status: 'Used', usedByUid: 'uid_teacher_1' },
      existingUserLink: { schoolId: 'sch_live_001', environment: 'live' },
      existingMember: {
        uid: 'uid_teacher_1',
        schoolId: 'sch_live_001',
        staffId: 'SMR-STF-004',
        status: 'Active',
      },
    }),
    'already_active'
  );
});

test('resolveActivationRecoveryAction blocks cross-school, mismatched Staff ID, and other-user reuse', () => {
  assert.equal(
    resolveActivationRecoveryAction({
      uid: 'uid_teacher_1',
      invitation: baseInvite,
      existingUserLink: { schoolId: 'sch_other', environment: 'live' },
      existingMember: null,
    }),
    'blocked_other_school'
  );

  assert.equal(
    resolveActivationRecoveryAction({
      uid: 'uid_teacher_1',
      invitation: baseInvite,
      existingUserLink: { schoolId: 'sch_live_001', environment: 'live' },
      existingMember: {
        uid: 'uid_teacher_1',
        schoolId: 'sch_live_001',
        staffId: 'SMR-STF-999',
        status: 'Active',
      },
    }),
    'blocked_staff_id_mismatch'
  );

  assert.equal(
    resolveActivationRecoveryAction({
      uid: 'uid_teacher_1',
      invitation: { ...baseInvite, status: 'Used', usedByUid: 'uid_someone_else' },
      existingUserLink: null,
      existingMember: null,
    }),
    'blocked_used_by_other'
  );
});

test('isEmailAlreadyInUseError matches structured code and raw message', () => {
  assert.equal(isEmailAlreadyInUseError({ code: 'auth/email-already-in-use' }), true);
  assert.equal(
    isEmailAlreadyInUseError(new Error('Firebase: Error (auth/email-already-in-use).')),
    true
  );
  assert.equal(isEmailAlreadyInUseError({ code: 'auth/wrong-password' }), false);
});
