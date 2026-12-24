/**
 * Pure targeted notification delivery & recipient filtering helpers.
 *
 * Enforces:
 * - Sender exclusion: ordinary operational notifications NEVER appear as
 *   incoming alerts for the initiating actor (`createdByUid === member.uid` or
 *   listed in `excludedUids`).
 * - Effective permission matching: combined-role accounts (e.g.,
 *   "Exam Officer + Subject Teacher + Class Master") match notification targets
 *   based on BOTH `roleTemplates` AND effective `permissions`.
 * - Exact targeting: when `targetUid` or `targetUids` is set, ONLY those
 *   exact recipients receive the notification (deduplicated).
 * - School isolation: notification.schoolId must match member.schoolId.
 */

import type {
  AppNotification,
  NotificationTargetRole,
  SchoolMember,
  SchoolPermission,
} from '../types/smartreport';

export interface TargetedNotificationInput {
  id: string;
  schoolId: string;
  title: string;
  message: string;
  category: AppNotification['category'];
  targetRoles: NotificationTargetRole[];
  targetUid?: string;
  targetUids?: string[];
  excludedUids?: string[];
  targetSection?: string;
  recordType?: string;
  recordId?: string;
  actorUid: string;
  actorName: string;
  createdAt?: string;
}

const ROLE_EQUIVALENT_PERMISSIONS: Record<
  Exclude<NotificationTargetRole, 'all'>,
  SchoolPermission[]
> = {
  principal: ['manage_school_profile'],
  exam_officer: [
    'verify_results',
    'publish_report_cards',
    'generate_report_cards',
    'handle_corrections',
  ],
  class_master: ['submit_class_for_approval', 'assign_subject_teachers'],
  subject_teacher: ['enter_ca', 'enter_exam', 'submit_assessments'],
};

/**
 * Checks whether an active school member effectively holds a target role
 * either via `roleTemplates` or via effective `permissions`.
 */
export function memberMatchesTargetRole(
  member: Pick<SchoolMember, 'roleTemplates' | 'permissions'>,
  role: NotificationTargetRole
): boolean {
  if (role === 'all') return true;
  const roleSet = new Set<string>(member.roleTemplates ?? []);
  if (roleSet.has('school_admin')) roleSet.add('principal');
  if (roleSet.has(role)) return true;
  const perms = member.permissions ?? [];
  if (perms.length === 0) return false;
  const eqPerms = ROLE_EQUIVALENT_PERMISSIONS[role] ?? [];
  return eqPerms.some((p) => perms.includes(p));
}

/**
 * Resolves deduplicated active recipient UIDs in the same school matching any of
 * the supplied effective roles, strictly excluding the initiating actor.
 */
export function resolveNotificationRecipientsByRoles(params: {
  members: Array<Pick<SchoolMember, 'uid' | 'schoolId' | 'status' | 'roleTemplates' | 'permissions'>>;
  schoolId: string;
  targetRoles: NotificationTargetRole[];
  actorUid: string;
  excludedUids?: string[];
}): string[] {
  const excluded = new Set([params.actorUid, ...(params.excludedUids ?? [])].filter(Boolean));
  const recipients = new Set<string>();
  for (const m of params.members) {
    if (!m.uid || excluded.has(m.uid)) continue;
    if (m.status !== 'Active') continue;
    if (m.schoolId && params.schoolId && m.schoolId !== params.schoolId) continue;
    if (params.targetRoles.some((r) => memberMatchesTargetRole(m, r))) {
      recipients.add(m.uid);
    }
  }
  return Array.from(recipients);
}

export function buildTargetedNotification(input: TargetedNotificationInput): AppNotification {
  const dedupedTargets = Array.from(
    new Set(
      [...(input.targetUids ?? []), ...(input.targetUid ? [input.targetUid] : [])].filter(
        (uid): uid is string => Boolean(uid) && uid !== input.actorUid
      )
    )
  );
  const excluded = Array.from(
    new Set([input.actorUid, ...(input.excludedUids ?? [])].filter(Boolean))
  );

  const ntf: AppNotification = {
    id: input.id,
    schoolId: input.schoolId,
    title: input.title,
    message: input.message,
    category: input.category,
    targetRoles: dedupedTargets.length > 0 && input.targetRoles.length === 0 ? [] : input.targetRoles,
    ...(dedupedTargets.length === 1 ? { targetUid: dedupedTargets[0] } : {}),
    ...(dedupedTargets.length > 0 ? { targetUids: dedupedTargets } : {}),
    excludedUids: excluded,
    ...(input.targetSection ? { targetSection: input.targetSection } : {}),
    ...(input.recordType ? { recordType: input.recordType } : {}),
    ...(input.recordId ? { recordId: input.recordId } : {}),
    readByUids: [],
    createdByUid: input.actorUid,
    createdByName: input.actorName,
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
  return ntf;
}

export function isNotificationVisibleToMember(
  notification: AppNotification,
  member: Pick<SchoolMember, 'uid' | 'schoolId' | 'roleTemplates'> & {
    permissions?: SchoolPermission[];
  },
  options?: { allowOwnerAudit?: boolean }
): boolean {
  if (notification.schoolId && member.schoolId && notification.schoolId !== member.schoolId) {
    return false;
  }

  // Strictly exclude initiating actor / explicitly excluded UIDs from ordinary incoming alerts
  if (!options?.allowOwnerAudit) {
    if (notification.createdByUid && notification.createdByUid === member.uid) {
      return false;
    }
    if (notification.excludedUids?.includes(member.uid)) {
      return false;
    }
  } else {
    // Even for System Owner viewing a school, exclude notifications they themselves triggered
    if (notification.createdByUid && notification.createdByUid === member.uid) {
      return false;
    }
  }

  // Direct user-targeted notifications go ONLY to those exact users
  const hasExplicitRecipients =
    Boolean(notification.targetUid) ||
    (Array.isArray(notification.targetUids) && notification.targetUids.length > 0);
  if (hasExplicitRecipients) {
    if (notification.targetUid === member.uid) return true;
    if (notification.targetUids?.includes(member.uid)) return true;
    return false;
  }

  // Announcements explicitly targeting 'all' (excluding sender, handled above)
  if (notification.targetRoles.includes('all')) {
    return true;
  }

  // Match by effective role templates OR effective permissions (supports combined roles cleanly)
  const memberWithPerms = {
    roleTemplates: member.roleTemplates ?? [],
    permissions: member.permissions ?? [],
  };
  return notification.targetRoles.some((r) => memberMatchesTargetRole(memberWithPerms, r));
}

export function countUnreadNotificationsForMember(
  notifications: AppNotification[],
  member: Pick<SchoolMember, 'uid' | 'schoolId' | 'roleTemplates'> & {
    permissions?: SchoolPermission[];
  },
  options?: { allowOwnerAudit?: boolean }
): number {
  return notifications.filter(
    (n) =>
      isNotificationVisibleToMember(n, member, options) &&
      !n.readByUids.includes(member.uid)
  ).length;
}
