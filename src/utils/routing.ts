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
  | 'approvals'
  | 'schools'
  | 'testing'
  | 'maintenance'
  | 'releases'
  | 'audit'
  | 'profile';

export const VALID_OWNER_SECTIONS: ReadonlySet<OwnerNavSectionId> = new Set([
  'overview',
  'approvals',
  'schools',
  'testing',
  'maintenance',
  'releases',
  'audit',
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
      testRole?: 'platform_owner' | 'principal' | 'exam_officer' | 'class_master' | 'subject_teacher';
    };

const VALID_TEST_ROLES = new Set([
  'platform_owner',
  'principal',
  'exam_officer',
  'class_master',
  'subject_teacher',
]);

export function parseAppRoute(pathname: string, search: string = ''): ParsedRoute {
  const params = new URLSearchParams(search);
  const inviteToken = params.get('invite') ?? undefined;
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';

  if (cleanPath === '/' || cleanPath === '/login' || cleanPath === '/activate') {
    return { kind: 'auth', inviteToken };
  }

  const segments = cleanPath.split('/').filter(Boolean);

  if (segments[0] === 'owner') {
    const rawSection = (segments[1] ?? 'overview') as OwnerNavSectionId;
    return {
      kind: 'owner',
      section: VALID_OWNER_SECTIONS.has(rawSection) ? rawSection : 'overview',
    };
  }

  if (segments[0] === 'school' && segments.length >= 3) {
    const rawEnv = segments[1];
    const schoolId = decodeURIComponent(segments[2]);
    if ((rawEnv === 'live' || rawEnv === 'testing') && /^[a-zA-Z0-9_-]{1,128}$/.test(schoolId)) {
      const rawSection = (segments[3] ?? 'overview') as SchoolNavSectionId;
      const roleParam = params.get('role') ?? undefined;
      const testRole =
        rawEnv === 'testing' && roleParam && VALID_TEST_ROLES.has(roleParam)
          ? (roleParam as ParsedRoute & { kind: 'school' } extends { testRole?: infer R } ? R : never)
          : undefined;
      return {
        kind: 'school',
        env: rawEnv,
        schoolId,
        section: VALID_SCHOOL_SECTIONS.has(rawSection) ? rawSection : 'overview',
        testRole,
      };
    }
  }

  return { kind: 'auth', inviteToken };
}

export function buildOwnerPath(section: OwnerNavSectionId): string {
  return `/owner/${section}`;
}

export function buildSchoolPath(
  env: PlatformEnvironment,
  schoolId: string,
  section: SchoolNavSectionId,
  testRole?: string
): string {
  const base = `/school/${env}/${encodeURIComponent(schoolId)}/${section}`;
  if (env === 'testing' && testRole && testRole !== 'platform_owner' && VALID_TEST_ROLES.has(testRole)) {
    return `${base}?role=${encodeURIComponent(testRole)}`;
  }
  return base;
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
