/**
 * Pure realtime synchronization guards preventing stale cached snapshots
 * from wiping confirmed server state or firing false deletion redirects.
 */

export function shouldApplySnapshotPatch(params: {
  fromCache: boolean;
  incomingCount: number;
  existingCount: number;
}): boolean {
  // Never overwrite already-loaded records with an empty cache snapshot.
  if (params.fromCache && params.incomingCount === 0 && params.existingCount > 0) {
    return false;
  }
  return true;
}

export function shouldTreatMissingDocAsDeleted(params: {
  fromCache: boolean;
  exists: boolean;
}): boolean {
  if (params.exists) return false;
  // Offline/local cache misses must never kick active users out of their school workspace.
  return !params.fromCache;
}

export function canStartManualRefresh(params: {
  isOnline: boolean;
  isRefreshing: boolean;
}): { allowed: boolean; reason?: string } {
  if (params.isRefreshing) {
    return { allowed: false };
  }
  if (!params.isOnline) {
    return {
      allowed: false,
      reason: 'You are currently offline. Showing your last loaded records until your connection returns.',
    };
  }
  return { allowed: true };
}

export interface SchoolReadScopes {
  canViewInvitations: boolean;
  canViewAllTimetables: boolean;
  canViewAuditLogs: boolean;
  canViewUnpublishedReportCards: boolean;
  canViewAllCorrections: boolean;
}

/**
 * Mirrors Firestore `allow list` rules for role-restricted school subcollections so
 * clients never open listeners or queries that would trigger permission-denied errors.
 */
export function resolveSchoolReadScopes(params: {
  isPlatformOwner: boolean;
  member?: { status?: string; permissions?: string[] } | null;
}): SchoolReadScopes {
  if (params.isPlatformOwner) {
    return {
      canViewInvitations: true,
      canViewAllTimetables: true,
      canViewAuditLogs: true,
      canViewUnpublishedReportCards: true,
      canViewAllCorrections: true,
    };
  }
  const isActive = params.member?.status === 'Active';
  const perms = isActive ? params.member?.permissions ?? [] : [];
  const has = (perm: string) => perms.includes(perm);
  const isAdmin = has('manage_school_profile') || has('manage_permissions');
  return {
    canViewInvitations: isAdmin || has('manage_teachers'),
    canViewAllTimetables: has('manage_timetable') || has('manage_school_profile'),
    canViewAuditLogs: isAdmin || has('view_audit_logs'),
    canViewUnpublishedReportCards:
      has('generate_report_cards') ||
      has('publish_report_cards') ||
      has('print_download_report_cards'),
    canViewAllCorrections:
      has('verify_results') ||
      has('approve_results') ||
      has('handle_corrections') ||
      has('authorize_corrections') ||
      has('view_audit_logs'),
  };
}

/**
 * Resolves up to 10 Class Master class IDs eligible for scoped `corrections` list
 * queries. Mirrors `isClassMasterForClass()` in `firestore.rules`, which requires
 * `assign_subject_teachers` permission in addition to active membership.
 */
export function resolveEffectiveClassMasterIds(params: {
  actorUid?: string | null;
  member?: {
    status?: string;
    permissions?: string[];
    classMasterClassIds?: string[];
  } | null;
  classes?: Array<{ id: string; classMasterUid?: string | null }>;
  maxCount?: number;
}): string[] {
  const uid = params.actorUid?.trim() || '';
  if (!uid || params.member?.status !== 'Active') return [];
  const perms = params.member.permissions ?? [];
  if (!perms.includes('assign_subject_teachers')) return [];
  const cap = Math.max(1, Math.min(10, params.maxCount ?? 10));
  return Array.from(
    new Set([
      ...(params.member.classMasterClassIds ?? []),
      ...(params.classes ?? [])
        .filter((c) => Boolean(c.classMasterUid && c.classMasterUid === uid))
        .map((c) => c.id),
    ])
  )
    .filter(Boolean)
    .sort()
    .slice(0, cap);
}

/**
 * Replaces only records inside the live listener's scope (for example activeTermId
 * or Published status) so historical/out-of-scope records loaded on open remain intact
 * while in-scope additions, updates, and deletions sync in real time.
 */
export function mergeScopedCollectionPatch<T>(params: {
  existing: T[];
  incoming: T[];
  matchScope: (item: T) => boolean;
}): T[] {
  const outsideScope = params.existing.filter((item) => !params.matchScope(item));
  return [...outsideScope, ...params.incoming];
}

/**
 * Determines whether in-memory user/school/owner state must be purged due to
 * sign-out or switching Firebase Auth accounts on the same browser.
 */
export function shouldResetSessionState(params: {
  previousUid: string | null;
  nextUid: string | null;
}): boolean {
  if (!params.nextUid) return true;
  if (params.previousUid && params.previousUid !== params.nextUid) return true;
  return false;
}

/**
 * Determines whether active school state must be cleared before loading or switching
 * to another school workspace.
 */
export function shouldResetSchoolWorkspace(params: {
  previousSchoolId: string | null;
  nextSchoolId: string | null;
}): boolean {
  if (!params.nextSchoolId) return true;
  if (params.previousSchoolId && params.previousSchoolId !== params.nextSchoolId) return true;
  return false;
}
