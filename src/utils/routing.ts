/**
 * Pure URL-history routing helpers for SmartReport.
 *
 * Route formats:
 * - /                                       -> Auth landing (or auto-redirects when authenticated)
 * - /owner/<section>                        -> System Owner console section
 * - /school/<env>/<schoolId>/<section>      -> School workspace section (preserving ?role=...)
 *
 * Ensures browser refresh keeps users on their exact authorized page without
 * pulling in extra dependencies or breaking SPA hosting fallbacks.
 */

import type { PlatformEnvironment } from '../types/smartreport';
import type { SchoolNavSectionId } from './permissions';

export type OwnerNavSectionId =
  | 'overview'
  | 'schools'
  | 'approvals'
  | 'data_management'
  | 'audit'
  | 'maintenance'
  | 'profile';

export const VALID_OWNER_SECTIONS: ReadonlySet<OwnerNavSectionId> = new Set([
  'overview',
  'schools',
  'approvals',
  'data_management',
  'audit',
  'maintenance',
  'profile',
]);

export const VALID_SCHOOL_SECTIONS: ReadonlySet<SchoolNavSectionId> = new Set([
  'overview',
  'school_profile',
  'sessions',
  'departments',
  'subjects',
  'classes',
  'class_subjects',
  'teachers',
  'students',
  'academics',
  'timetable',
  'exam_schedule',
  'monitoring',
  'assessments',
  'my_submissions',
  'approvals',
  'verification',
  'report_cards',
  'student_history',
  'corrections',
  'reports_analytics',
  'signature',
  'audit',
  'notifications',
  'profile',
]);

export type ParsedRoute =
  | { kind: 'auth'; inviteToken?: string }
  | { kind: 'owner'; section: OwnerNavSectionId }
  | {
      kind: 'school';
      env: PlatformEnvironment;
      schoolId: string;
      section: SchoolNavSectionId;
    };

export function parseAppRoute(pathname: string, search: string = ''): ParsedRoute {
  const params = new URLSearchParams(search);
  const inviteToken = params.get('invite') ?? undefined;
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';

  if (cleanPath === '/' || cleanPath === '/login' || cleanPath === '/activate') {
    return { kind: 'auth', inviteToken };
  }

  const segments = cleanPath.split('/').filter(Boolean);

  if (segments[0] === 'owner') {
    const rawSegment = segments[1] ?? 'overview';
    // Legacy route redirects after Test Environment removal and Settings consolidation.
    if (rawSegment === 'testing') {
      return { kind: 'owner', section: 'data_management' };
    }
    if (rawSegment === 'releases') {
      return { kind: 'owner', section: 'maintenance' };
    }
    const rawSection = rawSegment as OwnerNavSectionId;
    return {
      kind: 'owner',
      section: VALID_OWNER_SECTIONS.has(rawSection) ? rawSection : 'overview',
    };
  }

  if (segments[0] === 'school' && segments.length >= 3) {
    const rawEnv = segments[1];
    const schoolId = decodeURIComponent(segments[2]);
    // Test Environment routes are permanently removed; redirect safely to System Owner console.
    if (rawEnv === 'testing') {
      return { kind: 'owner', section: 'overview' };
    }
    if (rawEnv === 'live' && /^[a-zA-Z0-9_-]{1,128}$/.test(schoolId)) {
      const rawSection = (segments[3] ?? 'overview') as SchoolNavSectionId;
      return {
        kind: 'school',
        env: 'live',
        schoolId,
        section: VALID_SCHOOL_SECTIONS.has(rawSection) ? rawSection : 'overview',
      };
    }
  }

  return { kind: 'auth', inviteToken };
}

export function buildOwnerPath(section: OwnerNavSectionId): string {
  return `/owner/${section}`;
}

export function buildSchoolPath(
  _env: PlatformEnvironment,
  schoolId: string,
  section: SchoolNavSectionId
): string {
  return `/school/live/${encodeURIComponent(schoolId)}/${section}`;
}

export function navigateAppPath(path: string, replace = false): void {
  if (typeof window === 'undefined') return;
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === path) return;
  if (replace) {
    window.history.replaceState({}, '', path);
  } else {
    window.history.pushState({}, '', path);
  }
}
