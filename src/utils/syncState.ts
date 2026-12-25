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

