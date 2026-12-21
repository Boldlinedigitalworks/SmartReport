/**
 * Pure targeted notification delivery & recipient filtering helpers.
 *
 * Enforces:
 * - Sender exclusion: ordinary operational notifications NEVER appear as
 *   incoming alerts for the initiating actor (`createdByUid === member.uid` or
 *   listed in `excludedUids`).
 * - Exact targeting: when `targetUid` or `targetUids` is set, ONLY those
 *   exact recipients receive the notification.
 * - Role targeting: role-based notifications only reach members holding at
 *   least one of the target roles (no unintended broadcasts).
 * - School isolation: notification.schoolId must match member.schoolId.
 */

import type {
  AppNotification,
  NotificationTargetRole,
  SchoolMember,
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
  member: Pick<SchoolMember, 'uid' | 'schoolId' | 'roleTemplates'>,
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

  // Otherwise deliver only to members holding one of the targeted roles
  const memberRoles = new Set<string>(member.roleTemplates);
  if (memberRoles.has('school_admin')) memberRoles.add('principal');
  return notification.targetRoles.some((r) => memberRoles.has(r));
}

export function countUnreadNotificationsForMember(
  notifications: AppNotification[],
  member: Pick<SchoolMember, 'uid' | 'schoolId' | 'roleTemplates'>,
  options?: { allowOwnerAudit?: boolean }
): number {
  return notifications.filter(
    (n) =>
      isNotificationVisibleToMember(n, member, options) &&
      !n.readByUids.includes(member.uid)
  ).length;
}
