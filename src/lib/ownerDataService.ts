import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  where,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { db, testConnection } from './firebase';
import {
  buildResetSummaryText,
  computeLivePlatformActivities,
  isDocOwnedBySchool,
  isExplicitlyFlaggedTestRecord,
  resolveResetSubcollections,
  resolveResetTopCollections,
  SCHOOL_SUBCOLLECTIONS,
  TEST_DATA_SCANNABLE_SUBCOLLECTIONS,
  validateIndividualResetPreconditions,
  type IndividualResetScope,
  type LiveSchoolActivityCounts,
} from '../utils/dataManagement';
import { makeUniqueId, sha256Hex } from '../utils/security';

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
  liveSchoolActivityCount: number;
  livePlatformActivityCount: number;
  unreadMessages: number;
  legacyTestingSchools: number;
  dbConnected: boolean;
  dbCheckedAt: string;
  perSchoolCounts: Record<
    string,
    {
      activeStaff: number;
      students: number;
      activities: number;
      liveActivities: number;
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

export interface PrefetchedOwnerSummaryData {
  liveSchools?: Array<{ id: string; status?: string }>;
  registrationRequests?: Array<{ status?: string }>;
  platformAuditLogs?: Array<unknown>;
}

export async function fetchPlatformDataSummary(
  prefetched?: PrefetchedOwnerSummaryData
): Promise<PlatformDataSummary> {
  const now = new Date().toISOString();
  const conn = await testConnection();
  const dbConnected = Boolean(conn.ok);

  const [liveSchoolsList, legacyTestingCount, regList, platformActivitiesCount, unreadMessages] =
    await Promise.all([
      prefetched?.liveSchools
        ? Promise.resolve(prefetched.liveSchools)
        : getDocs(collection(db, 'environments/live/schools'))
            .then((snap) =>
              snap.docs.map((d) => ({
                id: d.id,
                status: (d.data() as { status?: string }).status,
              }))
            )
            .catch(() => []),
      getCountFromServer(collection(db, 'environments/testing/schools'))
        .then((snap) => snap.data().count)
        .catch(() => 0),
      prefetched?.registrationRequests
        ? Promise.resolve(prefetched.registrationRequests)
        : getDocs(collection(db, 'school_registrations'))
            .then((snap) =>
              snap.docs.map((d) => ({
                status: (d.data() as { status?: string }).status,
              }))
            )
            .catch(() => []),
      getCountFromServer(collection(db, 'platform_audit_logs'))
        .then((snap) => snap.data().count)
        .catch(() => prefetched?.platformAuditLogs?.length ?? 0),
      getCountFromServer(
        query(collection(db, 'platform_messages'), where('status', '==', 'Unread'))
      )
        .then((snap) => snap.data().count)
        .catch(() => 0),
    ]);

  const activeSchools = liveSchoolsList.filter((s) => s.status === 'Active').length;
  const suspendedSchools = liveSchoolsList.filter((s) => s.status === 'Suspended').length;
  const pendingRegistrations = regList.filter((r) => r.status === 'Pending').length;

  let totalActiveStaff = 0;
  let totalStudents = 0;
  let totalSchoolActivities = 0;
  const liveSchoolBreakdowns: LiveSchoolActivityCounts[] = [];
  const perSchoolCounts: PlatformDataSummary['perSchoolCounts'] = {};

  const safeCount = (path: string) =>
    getCountFromServer(collection(db, path))
      .then((snap) => snap.data().count)
      .catch(() => 0);

  for (const sch of liveSchoolsList) {
    const root = `environments/live/schools/${sch.id}`;
    const [
      activeStaff,
      students,
      activities,
      assessments,
      reportCards,
      attendanceRegisters,
      corrections,
      timetables,
      examSchedules,
    ] = await Promise.all([
      getCountFromServer(query(collection(db, `${root}/members`), where('status', '==', 'Active')))
        .then((snap) => snap.data().count)
        .catch(() => 0),
      safeCount(`${root}/students`),
      safeCount(`${root}/audit_logs`),
      safeCount(`${root}/assessments`),
      safeCount(`${root}/report_cards`),
      safeCount(`${root}/attendance_registers`),
      safeCount(`${root}/corrections`),
      safeCount(`${root}/timetables`),
      safeCount(`${root}/exam_schedules`),
    ]);
    const liveActivities =
      assessments +
      reportCards +
      attendanceRegisters +
      corrections +
      timetables +
      examSchedules;
    liveSchoolBreakdowns.push({
      assessments,
      reportCards,
      attendanceRegisters,
      corrections,
      timetables,
      examSchedules,
    });
    totalActiveStaff += activeStaff;
    totalStudents += students;
    totalSchoolActivities += activities;
    perSchoolCounts[sch.id] = { activeStaff, students, activities, liveActivities };
  }

  const liveTotals = computeLivePlatformActivities({
    schools: liveSchoolBreakdowns,
    pendingRegistrations,
    unreadMessages,
  });

  return {
    totalSchools: liveSchoolsList.length,
    activeSchools,
    suspendedSchools,
    pendingRegistrations,
    totalRegistrations: regList.length,
    totalActiveStaff,
    totalStudents,
    totalSchoolActivities,
    totalPlatformActivities: platformActivitiesCount,
    liveSchoolActivityCount: liveTotals.schoolActivities,
    livePlatformActivityCount: liveTotals.platformActivities,
    unreadMessages,
    legacyTestingSchools: legacyTestingCount,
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

export interface SingleSchoolBackupResult {
  schoolId: string;
  schoolName: string;
  filename: string;
  createdAt: string;
  checksumHex: string;
  totalBytes: number;
  subcollectionDocCount: number;
  linkedTopDocCount: number;
}

export interface IndividualSchoolResetPreview {
  schoolId: string;
  schoolName: string;
  schoolStatus: string;
  scannedAt: string;
  subcollectionCounts: Record<string, number>;
  topCollectionCounts: Record<string, number>;
  totalDocs: number;
}

export interface IndividualSchoolResetResult {
  operationId: string;
  status: 'Success' | 'Partial' | 'Failed';
  schoolId: string;
  schoolName: string;
  scope: IndividualResetScope;
  backupFilename: string;
  backupChecksumHex: string;
  startedAt: string;
  completedAt: string;
  deletedSubDocs: Record<string, number>;
  deletedTopDocs: Record<string, number>;
  totalDeleted: number;
  skippedAmbiguousDocs: number;
  errors: string[];
  summaryText: string;
}

export async function fetchSingleSchoolResetPreview(
  schoolId: string
): Promise<IndividualSchoolResetPreview> {
  const cleanId = schoolId.trim();
  const root = `environments/live/schools/${cleanId}`;
  const schoolSnap = await getDoc(doc(db, root));
  if (!schoolSnap.exists()) {
    throw new Error(`Live school "${cleanId}" was not found.`);
  }
  const schoolData = schoolSnap.data() as { name?: string; status?: string };
  const subcollectionCounts: Record<string, number> = {};
  let totalDocs = 0;

  for (const sub of SCHOOL_SUBCOLLECTIONS) {
    try {
      const snap = await getDocs(collection(db, `${root}/${sub}`));
      subcollectionCounts[sub] = snap.size;
      totalDocs += snap.size;
    } catch {
      subcollectionCounts[sub] = 0;
    }
  }

  const topCollectionCounts: Record<string, number> = {};
  const topNames = [
    'user_school_links',
    'staff_invitations',
    'activation_codes',
    'staff_id_index',
    'report_verifications',
  ];
  for (const col of topNames) {
    try {
      const docs = await fetchAllDocsInCollection(col);
      const count = docs.filter((d) => isDocOwnedBySchool(d.data, cleanId)).length;
      topCollectionCounts[col] = count;
      totalDocs += count;
    } catch {
      topCollectionCounts[col] = 0;
    }
  }

  return {
    schoolId: cleanId,
    schoolName: String(schoolData.name ?? cleanId),
    schoolStatus: String(schoolData.status ?? 'Unknown'),
    scannedAt: new Date().toISOString(),
    subcollectionCounts,
    topCollectionCounts,
    totalDocs,
  };
}

export async function exportSingleSchoolBackup(
  schoolId: string,
  actorName: string
): Promise<SingleSchoolBackupResult> {
  const cleanId = schoolId.trim();
  const createdAt = new Date().toISOString();
  const root = `environments/live/schools/${cleanId}`;
  const schoolSnap = await getDoc(doc(db, root));
  if (!schoolSnap.exists()) {
    throw new Error(`Live school "${cleanId}" could not be found for backup.`);
  }
  const schoolData = schoolSnap.data() as Record<string, unknown>;
  const schoolName = String(schoolData.name ?? cleanId);

  const subcollections: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {};
  let subcollectionDocCount = 0;
  for (const sub of SCHOOL_SUBCOLLECTIONS) {
    const docs = await fetchAllDocsInCollection(`${root}/${sub}`);
    subcollections[sub] = docs.map((d) => ({ id: d.id, data: d.data }));
    subcollectionDocCount += docs.length;
  }

  const linkedTopCollections: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {};
  let linkedTopDocCount = 0;
  const topNames = [
    'user_school_links',
    'staff_invitations',
    'activation_codes',
    'staff_id_index',
    'report_verifications',
  ];
  for (const col of topNames) {
    try {
      const docs = await fetchAllDocsInCollection(col);
      const owned = docs
        .filter((d) => isDocOwnedBySchool(d.data, cleanId))
        .map((d) => ({ id: d.id, data: d.data }));
      linkedTopCollections[col] = owned;
      linkedTopDocCount += owned.length;
    } catch {
      linkedTopCollections[col] = [];
    }
  }

  const payload = {
    schema: 'smartreport_single_school_backup_v1',
    schoolId: cleanId,
    schoolName,
    createdAt,
    createdBy: actorName,
    schoolRoot: schoolData,
    subcollections,
    linkedTopCollections,
  };

  const json = JSON.stringify(payload, null, 2);
  const checksumHex = await sha256Hex(json);
  const safeName = schoolName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || cleanId;
  const stamp = createdAt.replace(/[:.]/g, '-').slice(0, 19);
  const filename = `smartreport-school-backup-${safeName}-${stamp}.json`;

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
    schoolId: cleanId,
    schoolName,
    filename,
    createdAt,
    checksumHex,
    totalBytes: blob.size,
    subcollectionDocCount,
    linkedTopDocCount,
  };
}

export async function executeIndividualLiveSchoolReset(params: {
  schoolId: string;
  schoolName: string;
  scope: IndividualResetScope;
  typedSchoolName: string;
  backup: SingleSchoolBackupResult | null;
  actorUid: string;
  actorName: string;
  onProgress?: (event: ResetProgressEvent) => void;
}): Promise<IndividualSchoolResetResult> {
  const startedAt = new Date().toISOString();
  const operationId = makeUniqueId('sreset');
  const check = validateIndividualResetPreconditions({
    schoolId: params.schoolId,
    schoolName: params.schoolName,
    scope: params.scope,
    typedSchoolName: params.typedSchoolName,
    backupSchoolId: params.backup?.schoolId,
    backupChecksumHex: params.backup?.checksumHex,
  });
  if (!check.valid || !params.backup) {
    throw new Error(check.error || 'Individual reset preconditions failed.');
  }

  const cleanId = params.schoolId.trim();
  const root = `environments/live/schools/${cleanId}`;
  const subcollections = resolveResetSubcollections(params.scope);
  const topCollections = resolveResetTopCollections(params.scope);
  const deletedSubDocs: Record<string, number> = {};
  const deletedTopDocs: Record<string, number> = {};
  const errors: string[] = [];
  let totalDeleted = 0;
  let skippedAmbiguousDocs = 0;

  // Verify root school doc still exists and matches selected school before modifying anything.
  const rootSnap = await getDoc(doc(db, root));
  if (!rootSnap.exists()) {
    throw new Error(`Target Live School "${cleanId}" no longer exists. Aborting reset.`);
  }

  // 1. Delete ONLY explicitly owned docs inside selected subcollections.
  // The root school identity & registration document is strictly PRESERVED.
  for (const sub of subcollections) {
    const colPath = `${root}/${sub}`;
    deletedSubDocs[sub] = 0;
    params.onProgress?.({
      stage: `Clearing ${sub.replace(/_/g, ' ')}`,
      completedDocs: totalDeleted,
      detail: params.schoolName,
    });
    try {
      const docs = await fetchAllDocsInCollection(colPath);
      const ownedRefs: DocumentReference[] = [];
      for (const d of docs) {
        if (isDocOwnedBySchool(d.data, cleanId)) {
          ownedRefs.push(d.ref);
        } else {
          skippedAmbiguousDocs += 1;
        }
      }
      for (let i = 0; i < ownedRefs.length; i += DELETE_BATCH_SIZE) {
        const chunk = ownedRefs.slice(i, i + DELETE_BATCH_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((ref) => batch.delete(ref));
        await batch.commit();
        deletedSubDocs[sub] += chunk.length;
        totalDeleted += chunk.length;
        params.onProgress?.({
          stage: `Clearing ${sub.replace(/_/g, ' ')}`,
          completedDocs: totalDeleted,
          detail: params.schoolName,
        });
      }
    } catch (err) {
      errors.push(`${sub}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 2. Delete ONLY explicitly owned top-level operational/verification docs for this exact schoolId.
  for (const col of topCollections) {
    deletedTopDocs[col] = 0;
    params.onProgress?.({
      stage: `Clearing linked ${col.replace(/_/g, ' ')}`,
      completedDocs: totalDeleted,
      detail: params.schoolName,
    });
    try {
      const docs = await fetchAllDocsInCollection(col);
      const ownedRefs = docs
        .filter((d) => isDocOwnedBySchool(d.data, cleanId))
        .map((d) => d.ref);
      for (let i = 0; i < ownedRefs.length; i += DELETE_BATCH_SIZE) {
        const chunk = ownedRefs.slice(i, i + DELETE_BATCH_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((ref) => batch.delete(ref));
        await batch.commit();
        deletedTopDocs[col] += chunk.length;
        totalDeleted += chunk.length;
        params.onProgress?.({
          stage: `Clearing linked ${col.replace(/_/g, ' ')}`,
          completedDocs: totalDeleted,
          detail: params.schoolName,
        });
      }
    } catch (err) {
      errors.push(`${col}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const completedAt = new Date().toISOString();
  const status: IndividualSchoolResetResult['status'] =
    errors.length === 0 ? 'Success' : totalDeleted > 0 ? 'Partial' : 'Failed';
  const scopeLabels = [
    params.scope.academic ? 'Academic' : '',
    params.scope.operational ? 'Operational' : '',
    params.scope.configuration ? 'Configuration' : '',
  ]
    .filter(Boolean)
    .join(', ');
  const summaryText =
    status === 'Success'
      ? `Reset "${params.schoolName}" (${scopeLabels}): removed ${totalDeleted} document(s); school identity preserved${skippedAmbiguousDocs > 0 ? `; skipped ${skippedAmbiguousDocs} ambiguous record(s)` : ''}.`
      : status === 'Partial'
      ? `Partial reset for "${params.schoolName}": removed ${totalDeleted} document(s), ${errors.length} error(s). School identity preserved.`
      : `Reset failed for "${params.schoolName}": ${errors.length} error(s).`;

  // 3. Permanently record operation in platform_audit_logs (stays within isValidAuditLog length constraints)
  try {
    await setDoc(doc(db, 'platform_audit_logs', operationId), {
      id: operationId,
      scope: 'platform',
      actorUid: params.actorUid.slice(0, 128),
      actorName: params.actorName.slice(0, 160),
      action: `Individual Live School Reset (${status})`.slice(0, 120),
      targetType: 'live_school_reset',
      targetId: cleanId.slice(0, 128),
      previousValue: `Scope: ${scopeLabels} | Backup: ${params.backup.filename} | SHA256: ${params.backup.checksumHex.slice(0, 24)}`,
      newValue: `Deleted: ${totalDeleted} | SkippedAmbiguous: ${skippedAmbiguousDocs} | Started: ${startedAt} | Ended: ${completedAt}`,
      reason: errors.length > 0 ? errors.join(' ; ').slice(0, 500) : `Authorized reset for ${params.schoolName}; school identity preserved.`,
      timestamp: completedAt,
    });
  } catch (auditErr) {
    errors.push(`platform_audit_logs write failed: ${auditErr instanceof Error ? auditErr.message : String(auditErr)}`);
  }

  return {
    operationId,
    status,
    schoolId: cleanId,
    schoolName: params.schoolName,
    scope: params.scope,
    backupFilename: params.backup.filename,
    backupChecksumHex: params.backup.checksumHex,
    startedAt,
    completedAt,
    deletedSubDocs,
    deletedTopDocs,
    totalDeleted,
    skippedAmbiguousDocs,
    errors,
    summaryText,
  };
}

export interface ClearSystemActivitiesResult {
  success: boolean;
  deletedSchoolLogs: number;
  deletedPlatformLogs: number;
  errors: string[];
}

/**
 * Permanently deletes all platform_audit_logs and all school-level audit_logs
 * (live and any legacy testing schools) in safe Firestore writeBatch chunks.
 * Intentionally does NOT write a new audit log afterward so counts reach 0 school · 0 platform.
 */
export async function clearAllSystemActivities(params?: {
  liveSchoolIds?: string[];
  onProgress?: (msg: string) => void;
}): Promise<ClearSystemActivitiesResult> {
  let deletedSchoolLogs = 0;
  let deletedPlatformLogs = 0;
  const errors: string[] = [];

  // 1. Delete all live school audit_logs
  let liveIds = params?.liveSchoolIds;
  if (!liveIds) {
    try {
      const snap = await getDocs(collection(db, 'environments/live/schools'));
      liveIds = snap.docs.map((d) => d.id);
    } catch (err) {
      errors.push(`Failed to list live schools: ${err instanceof Error ? err.message : String(err)}`);
      liveIds = [];
    }
  }
  for (const schoolId of liveIds) {
    params?.onProgress?.(`Clearing activity logs for school ${schoolId}...`);
    try {
      deletedSchoolLogs += await deleteCollectionInChunks(
        `environments/live/schools/${schoolId}/audit_logs`
      );
    } catch (err) {
      errors.push(
        `School ${schoolId} audit_logs: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // 2. Delete any legacy testing school audit_logs
  try {
    const testSnap = await getDocs(collection(db, 'environments/testing/schools'));
    for (const d of testSnap.docs) {
      try {
        deletedSchoolLogs += await deleteCollectionInChunks(
          `environments/testing/schools/${d.id}/audit_logs`
        );
      } catch (err) {
        errors.push(
          `Legacy test school ${d.id} audit_logs: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  } catch {
    // Ignore if testing collection is empty/inaccessible
  }

  // 3. Delete all platform_audit_logs
  params?.onProgress?.('Clearing platform activity logs...');
  try {
    deletedPlatformLogs = await deleteCollectionInChunks('platform_audit_logs');
  } catch (err) {
    errors.push(
      `platform_audit_logs: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  return {
    success: errors.length === 0,
    deletedSchoolLogs,
    deletedPlatformLogs,
    errors,
  };
}
