import type {
  GradeBand,
  MaintenanceModuleKey,
  MaintenanceModuleState,
  PlatformSettings,
  RemarkBand,
  SoftwareRelease,
} from '../types/smartreport';
import { MAINTENANCE_MODULES } from './permissions';

export const DEFAULT_GRADE_BANDS: GradeBand[] = [
  { label: 'A', minScore: 70, maxScore: 100, description: 'Distinction', remark: 'Distinction' },
  { label: 'B', minScore: 60, maxScore: 69, description: 'Very Good', remark: 'Very Good' },
  { label: 'C', minScore: 50, maxScore: 59, description: 'Credit', remark: 'Credit' },
  { label: 'D', minScore: 45, maxScore: 49, description: 'Pass', remark: 'Pass' },
  { label: 'E', minScore: 40, maxScore: 44, description: 'Fair', remark: 'Fair' },
  { label: 'F', minScore: 0, maxScore: 39, description: 'Needs Improvement', remark: 'Needs Improvement' },
];

export const DEFAULT_REMARK_BANDS: RemarkBand[] = [
  {
    minAverage: 70,
    maxAverage: 100,
    teacherRemark: 'Excellent performance across subjects.',
    principalRemark: 'Excellent result. Keep maintaining this standard.',
  },
  {
    minAverage: 60,
    maxAverage: 69,
    teacherRemark: 'Very good academic performance.',
    principalRemark: 'Very good progress. Aim even higher next term.',
  },
  {
    minAverage: 50,
    maxAverage: 59,
    teacherRemark: 'Good performance with room for growth.',
    principalRemark: 'Continue improving through consistent study.',
  },
  {
    minAverage: 40,
    maxAverage: 49,
    teacherRemark: 'Fair performance; closer focus advised.',
    principalRemark: 'More effort is required to strengthen core subjects.',
  },
  {
    minAverage: 0,
    maxAverage: 39,
    teacherRemark: 'Needs improvement in foundational topics.',
    principalRemark: 'Serious improvement and supervised revision are needed.',
  },
];

export function buildDefaultPlatformSettings(updatedBy = 'Platform Owner'): PlatformSettings {
  const now = new Date().toISOString();
  const maintenanceModules = {} as Record<MaintenanceModuleKey, MaintenanceModuleState>;
  for (const mod of MAINTENANCE_MODULES) {
    maintenanceModules[mod.key] = {
      key: mod.key,
      label: mod.label,
      description: mod.description,
      underMaintenance: false,
      reason: '',
      updatedBy,
      updatedAt: now,
    };
  }
  return {
    registrationOpen: false,
    maintenanceModules,
    activeLiveReleaseId: 'rel_1_0_0',
    previousStableReleaseId: '',
    quotaReadEstimate: 0,
    quotaWriteEstimate: 0,
    dailyReadLimit: 50000,
    dailyWriteLimit: 40000,
    testEnvironmentRemovedAt: now,
    updatedAt: now,
    updatedBy,
  };
}

export const DEFAULT_CLASS_ARMS: string[] = ['JSS 1', 'JSS 2', 'JSS 3', 'SS 1', 'SS 2', 'SS 3'];

export const DEFAULT_DEPARTMENT_TEMPLATES: { code: string; name: string; description: string }[] = [
  { code: 'GEN', name: 'General Studies', description: 'Core junior and compulsory cross-department subjects.' },
  { code: 'SCI', name: 'Sciences', description: 'Physics, Chemistry, Biology, Further Mathematics, and ICT.' },
  { code: 'ART', name: 'Arts & Humanities', description: 'Literature, Government, History, CRS/IRS, and Languages.' },
  { code: 'COM', name: 'Commercial', description: 'Accounting, Commerce, Economics, and Office Practice.' },
];

export function mergePlatformSettingsDefaults(raw: Partial<PlatformSettings> | null | undefined): PlatformSettings {
  const defaults = buildDefaultPlatformSettings(raw?.updatedBy ?? 'System Administrator');
  if (!raw) return defaults;
  const mergedModules = { ...defaults.maintenanceModules };
  if (raw.maintenanceModules) {
    for (const mod of MAINTENANCE_MODULES) {
      const existing = raw.maintenanceModules[mod.key];
      if (existing) {
        mergedModules[mod.key] = {
          ...defaults.maintenanceModules[mod.key],
          ...existing,
          key: mod.key,
          label: mod.label,
          description: mod.description,
        };
      }
    }
  }
  return {
    ...defaults,
    ...raw,
    maintenanceModules: mergedModules,
  };
}

export function buildDefaultReleases(): SoftwareRelease[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'rel_1_0_0',
      versionNumber: '1.0.0',
      releaseName: 'Production Academic Core',
      description:
        'Multi-school tenant isolation, CA 1 + CA 2 + Exam processing, configurable grading and remarks, 3-step post-approval corrections, QR & code staff invitations, role-ordered dashboards, and full A4 portrait report cards.',
      changes: [
        'Enforced 5 official roles with strict separation of duties',
        'Full 8-stage result workflow with Exam Officer verification and Principal approval',
        'Auto-generated continuous Student IDs and Staff IDs with QR & code activation',
        'Central Staff ID/Email login, registration approval queue, and role notifications',
      ],
      testingResults: 'Verified calculations, role boundaries, workflow transitions, and A4 PDF generation.',
      testingPassed: true,
      approvalStatus: 'Approved',
      deploymentStatus: 'Live',
      deploymentDate: now,
      createdAt: now,
      createdBy: 'System Administrator (System Owner)',
    },
  ];
}
