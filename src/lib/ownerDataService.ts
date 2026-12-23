import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { db, testConnection } from './firebase';
import {
  buildResetSummaryText,
  isExplicitlyFlaggedTestRecord,
  SCHOOL_SUBCOLLECTIONS,
  TEST_DATA_SCANNABLE_SUBCOLLECTIONS,
} from '../utils/dataManagement';
import { sha256Hex } from '../utils/security';

const DELETE_BATCH_SIZE = 200;

export interface PlatformDataSummary {
  totalSchools: number;
  activeSchools: number;
  suspendedSchools: number;
  pendingRegistrations: number;
  totalRegistrations: number;
  totalActiveStaff: number;
  totalStudents: number;
  totalSchoolActivities: number;
  totalPlatformActivities: number;
  legacyTestingSchools: number;
  dbConnected: boolean;
  dbCheckedAt: string;
  perSchoolCounts: Record<
    string,
    {
      activeStaff: number;
      students: number;
      activities: number;
    }
  >;
}

export interface BackupExportResult {
  filename: string;
  createdAt: string;
  checksumHex: string;
  totalBytes: number;
  counts: {
    liveSchools: number;
    legacyTestingSchools: number;
    registrations: number;
    staffInvitations: number;
    activationCodes: number;
    staffIdIndex: number;
    userSchoolLinks: number;
    platformAuditLogs: number;
    platformReleases: number;
    totalSubcollectionDocs: number;
  };
}

export interface ResetProgressEvent {
  stage: string;
  completedDocs: number;
  detail?: string;
}

export interface SystemResetResult {
  success: boolean;
  completedAt: string;
  deleted: {
    liveSchools: number;
    legacyTestingSchools: number;
    schoolSubDocs: number;
    registrations: number;
    staffInvitations: number;
    activationCodes: number;
    staffIdIndex: number;
    userSchoolLinks: number;
    totalDocuments: number;
  };
  remaining: {
    liveSchools: number;
    legacyTestingSchools: number;
    registrations: number;
    userSchoolLinks: number;
    staffInvitations: number;
    activationCodes: number;
    staffIdIndex: number;
  };
  errors: string[];
  summaryText: string;
}

export interface ExplicitTestDataItemRef {
  path: string;
  env: 'live';
  schoolId: string;
  schoolName: string;
  category: string;
  docId: string;
}

export interface ExplicitTestDataScanResult {
  scannedAt: string;
  scannedSchools: number;
  flaggedSchools: Array<{ schoolId: string; schoolName: string }>;
  countsBySchoolAndCategory: Array<{
    schoolId: string;
    schoolName: string;
    category: string;
    count: number;
  }>;
  totalFlaggedDocs: number;
  excludedUnmarkedDocs: number;
  items: ExplicitTestDataItemRef[];
}

export interface ExplicitTestDataClearResult {
  success: boolean;
  deletedCount: number;
  failedCount: number;
  errors: string[];
}

async function fetchAllDocsInCollection(path: string): Promise<Array<{ id: string; ref: DocumentReference; data: Record<string, unknown> }>> {
  const snap = await getDocs(collection(db, path));
  return snap.docs.map((d) => ({
    id: d.id,
    ref: d.ref,
    data: d.data() as Record<string, unknown>,
  }));
}

async function deleteCollectionInChunks(
  colPath: string,
  onDeleted?: (count: number) => void
): Promise<number> {
  let totalDeleted = 0;
  while (true) {
    const snap = await getDocs(query(collection(db, colPath), limit(DELETE_BATCH_SIZE)));
    if (snap.empty) break;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    totalDeleted += snap.size;
    onDeleted?.(snap.size);
    if (snap.size < DELETE_BATCH_SIZE) break;
  }
  return totalDeleted;
}

export async function fetchPlatformDataSummary(): Promise<PlatformDataSummary> {
  const now = new Date().toISOString();
  const conn = await testConnection();
  const dbConnected = Boolean(conn.ok);

  const [liveSchoolsSnap, testingSchoolsSnap, regSnap, platformAuditSnap] = await Promise.all([
    getDocs(collection(db, 'environments/live/schools')).catch(() => null),
    getDocs(collection(db, 'environments/testing/schools')).catch(() => null),
    getDocs(collection(db, 'school_registrations')).catch(() => null),
    getDocs(collection(db, 'platform_audit_logs')).catch(() => null),
  ]);

  const liveSchools = liveSchoolsSnap?.docs ?? [];
  const activeSchools = liveSchools.filter((d) => (d.data() as { status?: string }).status === 'Active').length;
  const suspendedSchools = liveSchools.filter((d) => (d.data() as { status?: string }).status === 'Suspended').length;
  const pendingRegistrations = regSnap
    ? regSnap.docs.filter((d) => (d.data() as { status?: string }).status === 'Pending').length
    : 0;

  let totalActiveStaff = 0;
  let totalStudents = 0;
  let totalSchoolActivities = 0;
  const perSchoolCounts: PlatformDataSummary['perSchoolCounts'] = {};

  for (const schDoc of liveSchools) {
    const root = `environments/live/schools/${schDoc.id}`;
    const [membersSnap, studentsSnap, logsSnap] = await Promise.all([
      getDocs(collection(db, `${root}/members`)).catch(() => null),
      getDocs(collection(db, `${root}/students`)).catch(() => null),
      getDocs(collection(db, `${root}/audit_logs`)).catch(() => null),
    ]);
    const activeStaff = membersSnap
      ? membersSnap.docs.filter((m) => (m.data() as { status?: string }).status === 'Active').length
      : 0;
    const students = studentsSnap?.size ?? 0;
    const activities = logsSnap?.size ?? 0;
    totalActiveStaff += activeStaff;
    totalStudents += students;
    totalSchoolActivities += activities;
    perSchoolCounts[schDoc.id] = { activeStaff, students, activities };
  }

  return {
    totalSchools: liveSchools.length,
    activeSchools,
    suspendedSchools,
    pendingRegistrations,
    totalRegistrations: regSnap?.size ?? 0,
    totalActiveStaff,
    totalStudents,
    totalSchoolActivities,
    totalPlatformActivities: platformAuditSnap?.size ?? 0,
    legacyTestingSchools: testingSchoolsSnap?.size ?? 0,
    dbConnected,
    dbCheckedAt: now,
    perSchoolCounts,
  };
}

async function dumpSchoolsWithSubcollections(
  env: 'live' | 'testing'
): Promise<{ schools: Array<Record<string, unknown>>; subDocCount: number }> {
  const schoolDocs = await fetchAllDocsInCollection(`environments/${env}/schools`);
  let subDocCount = 0;
  const schools: Array<Record<string, unknown>> = [];

  for (const sch of schoolDocs) {
    const subcollections: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {};
    for (const sub of SCHOOL_SUBCOLLECTIONS) {
      const subDocs = await fetchAllDocsInCollection(`environments/${env}/schools/${sch.id}/${sub}`);
      subDocCount += subDocs.length;
      subcollections[sub] = subDocs.map((d) => ({ id: d.id, data: d.data }));
    }
    schools.push({
      id: sch.id,
      environment: env,
      data: sch.data,
      subcollections,
    });
  }

  return { schools, subDocCount };
}

export async function exportFullPlatformBackup(actorName: string): Promise<BackupExportResult> {
  const createdAt = new Date().toISOString();

  const [
    settingsSnap,
    releases,
    platformAuditLogs,
    registrations,
    staffInvitations,
    activationCodes,
    staffIdIndex,
    userSchoolLinks,
    liveDump,
    testingDump,
  ] = await Promise.all([
    getDoc(doc(db, 'platform', 'settings')),
    fetchAllDocsInCollection('platform_releases'),
    fetchAllDocsInCollection('platform_audit_logs'),
    fetchAllDocsInCollection('school_registrations'),
    fetchAllDocsInCollection('staff_invitations'),
    fetchAllDocsInCollection('activation_codes'),
    fetchAllDocsInCollection('staff_id_index'),
    fetchAllDocsInCollection('user_school_links'),
    dumpSchoolsWithSubcollections('live'),
    dumpSchoolsWithSubcollections('testing'),
  ]);

  const payload = {
    schema: 'smartreport_full_backup_v1',
    createdAt,
    createdBy: actorName,
    preservedOnReset: {
      platformSettings: settingsSnap.exists() ? settingsSnap.data() : null,
      platformReleases: releases.map((d) => ({ id: d.id, data: d.data })),
      platformAuditLogs: platformAuditLogs.map((d) => ({ id: d.id, data: d.data })),
    },
    clearedOnReset: {
      schoolRegistrations: registrations.map((d) => ({ id: d.id, data: d.data })),
      staffInvitations: staffInvitations.map((d) => ({ id: d.id, data: d.data })),
      activationCodes: activationCodes.map((d) => ({ id: d.id, data: d.data })),
      staffIdIndex: staffIdIndex.map((d) => ({ id: d.id, data: d.data })),
      userSchoolLinks: userSchoolLinks.map((d) => ({ id: d.id, data: d.data })),
      liveSchools: liveDump.schools,
      legacyTestingSchools: testingDump.schools,
    },
  };

  const json = JSON.stringify(payload, null, 2);
  const checksumHex = await sha256Hex(json);
  const stamp = createdAt.replace(/[:.]/g, '-').slice(0, 19);
  const filename = `smartreport-backup-${stamp}.json`;

  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return {
    filename,
    createdAt,
    checksumHex,
    totalBytes: blob.size,
    counts: {
      liveSchools: liveDump.schools.length,
      legacyTestingSchools: testingDump.schools.length,
      registrations: registrations.length,
      staffInvitations: staffInvitations.length,
      activationCodes: activationCodes.length,
      staffIdIndex: staffIdIndex.length,
      userSchoolLinks: userSchoolLinks.length,
      platformAuditLogs: platformAuditLogs.length,
      platformReleases: releases.length,
      totalSubcollectionDocs: liveDump.subDocCount + testingDump.subDocCount,
    },
  };
}

export async function deleteSingleSchoolWithSubcollections(
  env: 'live' | 'testing',
  schoolId: string,
  onDeleted?: (count: number) => void
): Promise<{ schoolSubDocsDeleted: number }> {
  const root = `environments/${env}/schools/${schoolId}`;
  let schoolSubDocsDeleted = 0;
  for (const sub of SCHOOL_SUBCOLLECTIONS) {
    const count = await deleteCollectionInChunks(`${root}/${sub}`, onDeleted);
    schoolSubDocsDeleted += count;
  }
  await deleteDoc(doc(db, root));
  onDeleted?.(1);
  return { schoolSubDocsDeleted };
}

export async function executeCompleteSystemReset(options: {
  onProgress?: (event: ResetProgressEvent) => void;
}): Promise<SystemResetResult> {
  const completedAt = new Date().toISOString();
  const errors: string[] = [];
  const deleted = {
    liveSchools: 0,
    legacyTestingSchools: 0,
    schoolSubDocs: 0,
    registrations: 0,
    staffInvitations: 0,
    activationCodes: 0,
    staffIdIndex: 0,
    userSchoolLinks: 0,
    totalDocuments: 0,
  };

  const track = (count: number, stage: string, detail?: string) => {
    deleted.totalDocuments += count;
    options.onProgress?.({ stage, completedDocs: deleted.totalDocuments, detail });
  };

  // 1. Delete all legacy Test Environment schools and subcollections
  try {
    options.onProgress?.({ stage: 'Clearing legacy Test Environment schools', completedDocs: 0 });
    const testingSchools = await getDocs(collection(db, 'environments/testing/schools'));
    for (const sch of testingSchools.docs) {
      try {
        const res = await deleteSingleSchoolWithSubcollections('testing', sch.id, (n) =>
          track(n, 'Clearing legacy Test Environment schools', sch.id)
        );
        deleted.legacyTestingSchools += 1;
        deleted.schoolSubDocs += res.schoolSubDocsDeleted;
      } catch (err) {
        errors.push(`Testing school ${sch.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } catch (err) {
    errors.push(`Legacy testing schools scan: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 2. Delete all Live Schools and subcollections
  try {
    options.onProgress?.({ stage: 'Clearing Live Schools and academic records', completedDocs: deleted.totalDocuments });
    const liveSchools = await getDocs(collection(db, 'environments/live/schools'));
    for (const sch of liveSchools.docs) {
      try {
        const res = await deleteSingleSchoolWithSubcollections('live', sch.id, (n) =>
          track(n, 'Clearing Live Schools and academic records', sch.id)
        );
        deleted.liveSchools += 1;
        deleted.schoolSubDocs += res.schoolSubDocsDeleted;
      } catch (err) {
        errors.push(`Live school ${sch.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  } catch (err) {
    errors.push(`Live schools scan: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 3. Delete top-level operational collections (never touches platform/settings, platform_releases, platform_audit_logs)
  const topCollections: Array<{ key: keyof typeof deleted; path: string; label: string }> = [
    { key: 'registrations', path: 'school_registrations', label: 'Clearing school registration requests' },
    { key: 'staffInvitations', path: 'staff_invitations', label: 'Clearing staff invitation tokens' },
    { key: 'activationCodes', path: 'activation_codes', label: 'Clearing staff activation codes' },
    { key: 'staffIdIndex', path: 'staff_id_index', label: 'Clearing Staff ID lookup index' },
    { key: 'userSchoolLinks', path: 'user_school_links', label: 'Clearing user-to-school membership links' },
  ];

  for (const col of topCollections) {
    try {
      options.onProgress?.({ stage: col.label, completedDocs: deleted.totalDocuments });
      const count = await deleteCollectionInChunks(col.path, (n) => track(n, col.label));
      deleted[col.key] += count;
    } catch (err) {
      errors.push(`${col.path}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 4. Verify zero remaining records across all reset targets
  options.onProgress?.({ stage: 'Verifying database state', completedDocs: deleted.totalDocuments });
  const checkCount = async (path: string): Promise<number> => {
    try {
      const snap = await getDocs(collection(db, path));
      return snap.size;
    } catch (err) {
      errors.push(`Verification read failed for ${path}: ${err instanceof Error ? err.message : String(err)}`);
      return -1;
    }
  };

  const remaining = {
    liveSchools: await checkCount('environments/live/schools'),
    legacyTestingSchools: await checkCount('environments/testing/schools'),
    registrations: await checkCount('school_registrations'),
    userSchoolLinks: await checkCount('user_school_links'),
    staffInvitations: await checkCount('staff_invitations'),
    activationCodes: await checkCount('activation_codes'),
    staffIdIndex: await checkCount('staff_id_index'),
  };

  const allVerifiedZero = Object.values(remaining).every((c) => c === 0);
  const success = errors.length === 0 && allVerifiedZero;
  const summaryText = buildResetSummaryText({
    liveSchoolsDeleted: deleted.liveSchools,
    testingSchoolsDeleted: deleted.legacyTestingSchools,
    totalDocumentsDeleted: deleted.totalDocuments,
    errorsCount: errors.length + (allVerifiedZero ? 0 : 1),
  });

  return {
    success,
    completedAt: new Date().toISOString() || completedAt,
    deleted,
    remaining,
    errors,
    summaryText,
  };
}

/**
 * Strictly scans Live Schools for records EXPLICITLY tagged with
 * isTestData === true, testBatchId, or testSessionId.
 * Unmarked records are ALWAYS excluded and counted separately.
 */
export async function scanExplicitTestDataInLiveSchools(): Promise<ExplicitTestDataScanResult> {
  const scannedAt = new Date().toISOString();
  const liveSchools = await fetchAllDocsInCollection('environments/live/schools');
  const flaggedSchools: Array<{ schoolId: string; schoolName: string }> = [];
  const items: ExplicitTestDataItemRef[] = [];
  const countsMap = new Map<string, { schoolId: string; schoolName: string; category: string; count: number }>();
  let excludedUnmarkedDocs = 0;

  for (const sch of liveSchools) {
    const schoolName = String(sch.data.name ?? sch.id);
    if (isExplicitlyFlaggedTestRecord(sch.data)) {
      flaggedSchools.push({ schoolId: sch.id, schoolName });
    }
    for (const sub of TEST_DATA_SCANNABLE_SUBCOLLECTIONS) {
      const docs = await fetchAllDocsInCollection(`environments/live/schools/${sch.id}/${sub}`);
      for (const d of docs) {
        if (isExplicitlyFlaggedTestRecord(d.data)) {
          items.push({
            path: `environments/live/schools/${sch.id}/${sub}/${d.id}`,
            env: 'live',
            schoolId: sch.id,
            schoolName,
            category: sub,
            docId: d.id,
          });
          const key = `${sch.id}::${sub}`;
          const existing = countsMap.get(key);
          if (existing) {
            existing.count += 1;
          } else {
            countsMap.set(key, { schoolId: sch.id, schoolName, category: sub, count: 1 });
          }
        } else {
          excludedUnmarkedDocs += 1;
        }
      }
    }
  }

  return {
    scannedAt,
    scannedSchools: liveSchools.length,
    flaggedSchools,
    countsBySchoolAndCategory: Array.from(countsMap.values()).sort((a, b) =>
      a.schoolName.localeCompare(b.schoolName) || a.category.localeCompare(b.category)
    ),
    totalFlaggedDocs: items.length,
    excludedUnmarkedDocs,
    items,
  };
}

export async function clearExplicitTestDataInLiveSchools(
  scan: ExplicitTestDataScanResult
): Promise<ExplicitTestDataClearResult> {
  const errors: string[] = [];
  let deletedCount = 0;
  let failedCount = 0;

  // Delete explicitly flagged child records in batches
  for (let i = 0; i < scan.items.length; i += DELETE_BATCH_SIZE) {
    const chunk = scan.items.slice(i, i + DELETE_BATCH_SIZE);
    try {
      const batch = writeBatch(db);
      for (const item of chunk) {
        batch.delete(doc(db, item.path));
      }
      await batch.commit();
      deletedCount += chunk.length;
    } catch (err) {
      failedCount += chunk.length;
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  // Delete explicitly flagged school roots (and all their subcollections)
  for (const sch of scan.flaggedSchools) {
    try {
      const res = await deleteSingleSchoolWithSubcollections('live', sch.schoolId);
      deletedCount += res.schoolSubDocsDeleted + 1;
    } catch (err) {
      failedCount += 1;
      errors.push(`Flagged school ${sch.schoolId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    success: failedCount === 0 && errors.length === 0,
    deletedCount,
    failedCount,
    errors,
  };
}
