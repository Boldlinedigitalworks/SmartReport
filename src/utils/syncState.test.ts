import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canStartManualRefresh,
  mergeScopedCollectionPatch,
  resolveSchoolReadScopes,
  shouldApplySnapshotPatch,
  shouldResetSchoolWorkspace,
  shouldResetSessionState,
  shouldTreatMissingDocAsDeleted,
} from './syncState';

test('shouldApplySnapshotPatch rejects empty cache snapshot when data already exists', () => {
  assert.equal(
    shouldApplySnapshotPatch({ fromCache: true, incomingCount: 0, existingCount: 12 }),
    false
  );
  assert.equal(
    shouldApplySnapshotPatch({ fromCache: false, incomingCount: 0, existingCount: 12 }),
    true
  );
  assert.equal(
    shouldApplySnapshotPatch({ fromCache: true, incomingCount: 5, existingCount: 5 }),
    true
  );
  assert.equal(
    shouldApplySnapshotPatch({ fromCache: true, incomingCount: 0, existingCount: 0 }),
    true
  );
});

test('shouldTreatMissingDocAsDeleted only fires on confirmed server snapshots', () => {
  assert.equal(shouldTreatMissingDocAsDeleted({ fromCache: true, exists: false }), false);
  assert.equal(shouldTreatMissingDocAsDeleted({ fromCache: false, exists: false }), true);
  assert.equal(shouldTreatMissingDocAsDeleted({ fromCache: false, exists: true }), false);
});

test('canStartManualRefresh blocks duplicate and offline refresh calls cleanly', () => {
  assert.deepEqual(canStartManualRefresh({ isOnline: true, isRefreshing: false }), {
    allowed: true,
  });
  assert.deepEqual(canStartManualRefresh({ isOnline: true, isRefreshing: true }), {
    allowed: false,
  });
  const offline = canStartManualRefresh({ isOnline: false, isRefreshing: false });
  assert.equal(offline.allowed, false);
  assert.match(offline.reason ?? '', /offline/i);
});

test('resolveSchoolReadScopes mirrors Firestore rules for every role', () => {
  // Platform Owner gets all five
  assert.deepEqual(resolveSchoolReadScopes({ isPlatformOwner: true, member: null }), {
    canViewInvitations: true,
    canViewAllTimetables: true,
    canViewAuditLogs: true,
    canViewUnpublishedReportCards: true,
    canViewAllCorrections: true,
  });

  // Principal (read-only audit monitoring, cannot read unpublished report cards)
  assert.deepEqual(
    resolveSchoolReadScopes({
      isPlatformOwner: false,
      member: {
        status: 'Active',
        permissions: ['manage_school_profile', 'manage_teachers', 'manage_timetable', 'view_audit_logs'],
      },
    }),
    {
      canViewInvitations: true,
      canViewAllTimetables: true,
      canViewAuditLogs: true,
      canViewUnpublishedReportCards: false,
      canViewAllCorrections: true,
    }
  );

  // Exam Officer (cannot list invitations or draft timetables, can read audit logs, unpublished cards & all corrections)
  assert.deepEqual(
    resolveSchoolReadScopes({
      isPlatformOwner: false,
      member: {
        status: 'Active',
        permissions: ['verify_results', 'generate_report_cards', 'publish_report_cards', 'view_audit_logs', 'manage_exam_schedule'],
      },
    }),
    {
      canViewInvitations: false,
      canViewAllTimetables: false,
      canViewAuditLogs: true,
      canViewUnpublishedReportCards: true,
      canViewAllCorrections: true,
    }
  );

  // Class Master / Subject Teacher (none of the school-wide restricted collections)
  assert.deepEqual(
    resolveSchoolReadScopes({
      isPlatformOwner: false,
      member: {
        status: 'Active',
        permissions: ['manage_students', 'enter_ca', 'enter_exam', 'submit_assessments'],
      },
    }),
    {
      canViewInvitations: false,
      canViewAllTimetables: false,
      canViewAuditLogs: false,
      canViewUnpublishedReportCards: false,
      canViewAllCorrections: false,
    }
  );

  // Suspended member loses all restricted scopes even if permissions remain on doc
  assert.deepEqual(
    resolveSchoolReadScopes({
      isPlatformOwner: false,
      member: {
        status: 'Suspended',
        permissions: ['manage_school_profile', 'manage_teachers', 'manage_timetable', 'generate_report_cards', 'view_audit_logs', 'handle_corrections'],
      },
    }),
    {
      canViewInvitations: false,
      canViewAllTimetables: false,
      canViewAuditLogs: false,
      canViewUnpublishedReportCards: false,
      canViewAllCorrections: false,
    }
  );
});

test('mergeScopedCollectionPatch updates active term live without wiping historical terms', () => {
  const existing = [
    { id: 'a1', termId: 't1', score: 70 },
    { id: 'a2', termId: 't2', score: 50 },
    { id: 'a3', termId: 't2', score: 40 },
  ];
  // Active term t2 now has updated a2, deleted a3, and newly entered a4
  const incoming = [
    { id: 'a2', termId: 't2', score: 85 },
    { id: 'a4', termId: 't2', score: 92 },
  ];
  const merged = mergeScopedCollectionPatch({
    existing,
    incoming,
    matchScope: (row) => row.termId === 't2',
  });
  assert.deepEqual(merged, [
    { id: 'a1', termId: 't1', score: 70 },
    { id: 'a2', termId: 't2', score: 85 },
    { id: 'a4', termId: 't2', score: 92 },
  ]);
});

test('shouldResetSessionState clears state on sign-out and account switching', () => {
  assert.equal(shouldResetSessionState({ previousUid: 'uid_a', nextUid: null }), true);
  assert.equal(shouldResetSessionState({ previousUid: null, nextUid: null }), true);
  assert.equal(shouldResetSessionState({ previousUid: 'uid_a', nextUid: 'uid_b' }), true);
  assert.equal(shouldResetSessionState({ previousUid: 'uid_a', nextUid: 'uid_a' }), false);
  assert.equal(shouldResetSessionState({ previousUid: null, nextUid: 'uid_a' }), false);
});

test('shouldResetSchoolWorkspace enforces isolation when leaving or switching schools', () => {
  assert.equal(shouldResetSchoolWorkspace({ previousSchoolId: 'sch_a', nextSchoolId: null }), true);
  assert.equal(
    shouldResetSchoolWorkspace({ previousSchoolId: 'sch_a', nextSchoolId: 'sch_b' }),
    true
  );
  assert.equal(
    shouldResetSchoolWorkspace({ previousSchoolId: 'sch_a', nextSchoolId: 'sch_a' }),
    false
  );
  assert.equal(
    shouldResetSchoolWorkspace({ previousSchoolId: null, nextSchoolId: 'sch_a' }),
    false
  );
});
