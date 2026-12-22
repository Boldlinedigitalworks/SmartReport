import type {
  AcademicSession,
  AcademicTerm,
  AssessmentRecord,
  AssessmentStatus,
  SchoolClass,
  Student,
  Subject,
} from '../types/smartreport';

export interface SubmissionHistoryRow {
  record: AssessmentRecord;
  studentName: string;
  studentNumber: string;
}

export interface SubmissionHistoryBatch {
  key: string;
  sessionId: string;
  sessionName: string;
  termId: string;
  termName: string;
  classId: string;
  classLabel: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  totalRecords: number;
  draftCount: number;
  submittedCount: number;
  resubmittedCount: number;
  verifiedCount: number;
  approvedCount: number;
  generatedCount: number;
  publishedCount: number;
  returnedCount: number;
  averageScore: number | null;
  primaryStatus: AssessmentStatus;
  lastTimestamp: string;
  returnReason?: string;
  verifiedByName?: string;
  approvedByName?: string;
  rows: SubmissionHistoryRow[];
}

export interface BuildSubmissionHistoryParams {
  assessments: AssessmentRecord[];
  sessions: AcademicSession[];
  terms: AcademicTerm[];
  classes: SchoolClass[];
  subjects: Subject[];
  students: Student[];
  actorUid: string;
  assignedPairs: Array<{ classId: string; subjectId: string }>;
  includeDrafts?: boolean;
  sessionFilter?: string;
  termFilter?: string;
  statusFilter?: string;
  search?: string;
}

function resolveBatchStatus(batch: {
  returnedCount: number;
  resubmittedCount: number;
  submittedCount: number;
  verifiedCount: number;
  approvedCount: number;
  generatedCount: number;
  publishedCount: number;
  draftCount: number;
  totalRecords: number;
}): AssessmentStatus {
  if (batch.returnedCount > 0) return 'Returned for correction';
  if (batch.draftCount === batch.totalRecords) return 'Draft';
  if (batch.publishedCount === batch.totalRecords) return 'Published';
  if (batch.generatedCount + batch.publishedCount === batch.totalRecords) return 'Report Card Generated';
  if (batch.approvedCount + batch.generatedCount + batch.publishedCount === batch.totalRecords) return 'Approved';
  if (batch.verifiedCount + batch.approvedCount + batch.generatedCount + batch.publishedCount === batch.totalRecords) {
    return 'Verified';
  }
  if (batch.resubmittedCount > 0) return 'Resubmitted';
  if (batch.submittedCount > 0) return 'Submitted';
  if (batch.draftCount > 0) return 'Draft';
  return 'Submitted';
}

/**
 * Groups assessment records owned/submitted by the signed-in teacher into
 * chronological submission history batches for the My Result Submissions view.
 */
export function buildSubmissionHistoryBatches(
  params: BuildSubmissionHistoryParams
): SubmissionHistoryBatch[] {
  const assignedKeySet = new Set(
    params.assignedPairs.map((pair) => `${pair.classId}__${pair.subjectId}`)
  );
  const sessionMap = new Map(params.sessions.map((s) => [s.id, s]));
  const termMap = new Map(params.terms.map((t) => [t.id, t]));
  const classMap = new Map(params.classes.map((c) => [c.id, c]));
  const subjectMap = new Map(params.subjects.map((s) => [s.id, s]));
  const studentMap = new Map(params.students.map((s) => [s.id, s]));

  const includeDrafts = Boolean(params.includeDrafts) || params.statusFilter === 'Draft';
  const query = (params.search ?? '').trim().toLowerCase();

  const grouped = new Map<string, AssessmentRecord[]>();
  for (const record of params.assessments) {
    const ownedByActor =
      record.teacherUid === params.actorUid ||
      record.updatedBy === params.actorUid ||
      assignedKeySet.has(`${record.classId}__${record.subjectId}`);
    if (!ownedByActor) continue;
    if (!includeDrafts && record.status === 'Draft') continue;
    if (params.sessionFilter && params.sessionFilter !== 'all' && record.sessionId !== params.sessionFilter) {
      continue;
    }
    if (params.termFilter && params.termFilter !== 'all' && record.termId !== params.termFilter) {
      continue;
    }

    const key = `${record.sessionId}__${record.termId}__${record.classId}__${record.subjectId}`;
    const list = grouped.get(key) ?? [];
    list.push(record);
    grouped.set(key, list);
  }

  const batches: SubmissionHistoryBatch[] = [];
  for (const [key, records] of grouped.entries()) {
    const first = records[0];
    const cls = classMap.get(first.classId);
    const subj = subjectMap.get(first.subjectId);
    const session = sessionMap.get(first.sessionId);
    const term = termMap.get(first.termId);

    const rows: SubmissionHistoryRow[] = records
      .map((record) => {
        const stu = studentMap.get(record.studentId);
        return {
          record,
          studentName: stu?.fullName ?? record.studentId,
          studentNumber: stu?.studentNumber ?? '—',
        };
      })
      .sort((a, b) => {
        const cmp = a.studentName.localeCompare(b.studentName, undefined, { sensitivity: 'base' });
        return cmp !== 0 ? cmp : a.studentNumber.localeCompare(b.studentNumber);
      });

    let draftCount = 0;
    let submittedCount = 0;
    let resubmittedCount = 0;
    let verifiedCount = 0;
    let approvedCount = 0;
    let generatedCount = 0;
    let publishedCount = 0;
    let returnedCount = 0;
    let scoreSum = 0;
    let scoreCount = 0;
    let lastTimestamp = '';
    let returnReason: string | undefined;
    let verifiedByName: string | undefined;
    let approvedByName: string | undefined;

    for (const r of records) {
      switch (r.status) {
        case 'Draft':
          draftCount += 1;
          break;
        case 'Submitted':
          submittedCount += 1;
          break;
        case 'Resubmitted':
          resubmittedCount += 1;
          break;
        case 'Verified':
          verifiedCount += 1;
          break;
        case 'Approved':
          approvedCount += 1;
          break;
        case 'Report Card Generated':
          generatedCount += 1;
          break;
        case 'Published':
          publishedCount += 1;
          break;
        case 'Returned for correction':
          returnedCount += 1;
          break;
      }
      if (typeof r.totalScore === 'number' && Number.isFinite(r.totalScore)) {
        scoreSum += r.totalScore;
        scoreCount += 1;
      }
      const ts = r.submittedAt ?? r.updatedAt ?? '';
      if (ts > lastTimestamp) lastTimestamp = ts;
      if (!returnReason && r.returnReason?.trim()) returnReason = r.returnReason.trim();
      if (!verifiedByName && r.verifiedByName) verifiedByName = r.verifiedByName;
      if (!approvedByName && r.approvedByName) approvedByName = r.approvedByName;
    }

    const primaryStatus = resolveBatchStatus({
      returnedCount,
      resubmittedCount,
      submittedCount,
      verifiedCount,
      approvedCount,
      generatedCount,
      publishedCount,
      draftCount,
      totalRecords: records.length,
    });

    if (
      params.statusFilter &&
      params.statusFilter !== 'all' &&
      primaryStatus !== params.statusFilter &&
      !records.some((r) => r.status === params.statusFilter)
    ) {
      continue;
    }

    const classLabel = cls ? `${cls.name}${cls.arm ? ` — ${cls.arm}` : ''}` : first.classId;
    const subjectCode = subj?.code ?? '';
    const subjectName = subj?.name ?? first.subjectId;
    const sessionName = session?.name ?? first.sessionId;
    const termName = term?.name ?? first.termId;

    if (query) {
      const hay = [
        classLabel,
        subjectCode,
        subjectName,
        sessionName,
        termName,
        ...rows.map((row) => `${row.studentName} ${row.studentNumber}`),
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(query)) continue;
    }

    batches.push({
      key,
      sessionId: first.sessionId,
      sessionName,
      termId: first.termId,
      termName,
      classId: first.classId,
      classLabel,
      subjectId: first.subjectId,
      subjectCode,
      subjectName,
      totalRecords: records.length,
      draftCount,
      submittedCount,
      resubmittedCount,
      verifiedCount,
      approvedCount,
      generatedCount,
      publishedCount,
      returnedCount,
      averageScore: scoreCount > 0 ? Math.round((scoreSum / scoreCount) * 10) / 10 : null,
      primaryStatus,
      lastTimestamp,
      returnReason,
      verifiedByName,
      approvedByName,
      rows,
    });
  }

  return batches.sort((a, b) => {
    const cmp = b.lastTimestamp.localeCompare(a.lastTimestamp);
    if (cmp !== 0) return cmp;
    return `${a.classLabel} ${a.subjectName}`.localeCompare(`${b.classLabel} ${b.subjectName}`);
  });
}
