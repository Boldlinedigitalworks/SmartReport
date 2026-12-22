import type {
  AcademicSession,
  AcademicTerm,
  AssessmentRecord,
  ReportCardSnapshot,
  SchoolClass,
  Student,
  Subject,
} from '../types/smartreport';
import {
  formatClassFullLabel,
  sortReportCardLines,
  sortSubjectsByPriority,
} from './academicEngine';

export interface HistorySubjectLine {
  subjectId: string;
  code: string;
  name: string;
  ca1: number | null;
  ca2: number | null;
  combinedCa: number | null;
  exam: number | null;
  total: number | null;
  grade: string;
}

export interface StudentTermHistoryRecord {
  key: string;
  sessionId: string;
  termId: string;
  sessionName: string;
  termName: string;
  classId: string;
  className: string;
  average: number | null;
  aggregate: number | null;
  positionDisplay: string;
  status: string;
  teacherRemark: string;
  principalRemark: string;
  subjectLines: HistorySubjectLine[];
}

export interface SharedSubjectOption {
  subject: Subject;
  classCount: number;
  isGeneralAcrossClasses: boolean;
}

export interface StudentHistorySummaryRow {
  student: Student;
  classId: string;
  classLabel: string;
  termsRecorded: number;
  publishedCount: number;
  latestTermLabel: string;
  latestAverage: number | null;
  cumulativeAverage: number | null;
  bestAverage: number | null;
  latestStatus: string;
  subjectTermsCount: number;
  subjectLatestCa: number | null;
  subjectLatestExam: number | null;
  subjectLatestTotal: number | null;
  subjectLatestGrade: string;
  subjectAverage: number | null;
  termRecords: StudentTermHistoryRecord[];
}

export type HistorySortMode =
  | 'class_name'
  | 'class_avg_desc'
  | 'avg_desc'
  | 'name_asc'
  | 'subject_score_desc';

/**
 * Natural alphanumeric comparator so class names like "JSS 1", "JSS 2", "SS 1", "SS 2"
 * or "Model One", "Model Two" sort in a predictable, human-friendly order.
 */
export function compareClassLabels(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Returns subjects ordered by priority (English, Mathematics, Core, then others)
 * annotated with how many classes share each subject so Principals can inspect
 * overall student performance across shared/general subjects.
 */
export function getSharedSubjectOptions(
  classes: SchoolClass[],
  subjects: Subject[]
): SharedSubjectOption[] {
  const counts = new Map<string, number>();
  for (const cls of classes) {
    if (cls.isActive === false) continue;
    for (const sid of new Set(cls.subjectIds ?? [])) {
      counts.set(sid, (counts.get(sid) ?? 0) + 1);
    }
  }
  const activeSubjects = sortSubjectsByPriority(
    subjects.filter((s) => s.isActive !== false)
  );
  return activeSubjects.map((subject) => {
    const classCount = counts.get(subject.id) ?? 0;
    const isGeneralAcrossClasses =
      Boolean(subject.isShared) || Boolean(subject.isCore) || classCount > 1;
    return { subject, classCount, isGeneralAcrossClasses };
  });
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildStudentHistorySummaries(params: {
  students: Student[];
  classes: SchoolClass[];
  subjects: Subject[];
  sessions: AcademicSession[];
  terms: AcademicTerm[];
  reportCards: ReportCardSnapshot[];
  assessments: AssessmentRecord[];
  scopedClassIds?: string[];
  classFilter?: string;
  sessionFilter?: string;
  termFilter?: string;
  subjectFilter?: string;
  search?: string;
  sortMode?: HistorySortMode;
}): StudentHistorySummaryRow[] {
  const allowedClassSet = params.scopedClassIds ? new Set(params.scopedClassIds) : null;
  const sessionMap = new Map(params.sessions.map((s) => [s.id, s]));
  const termMap = new Map(params.terms.map((t) => [t.id, t]));
  const classMap = new Map(params.classes.map((c) => [c.id, c]));
  const subjectMap = new Map(params.subjects.map((s) => [s.id, s]));

  // Index report cards by studentId (newest snapshot first per session/term)
  const cardsByStudent = new Map<string, ReportCardSnapshot[]>();
  for (const rc of params.reportCards) {
    const list = cardsByStudent.get(rc.studentId) ?? [];
    list.push(rc);
    cardsByStudent.set(rc.studentId, list);
  }
  for (const list of cardsByStudent.values()) {
    list.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }

  // Index assessments by studentId
  const assessmentsByStudent = new Map<string, AssessmentRecord[]>();
  for (const a of params.assessments) {
    const list = assessmentsByStudent.get(a.studentId) ?? [];
    list.push(a);
    assessmentsByStudent.set(a.studentId, list);
  }

  const query = (params.search ?? '').trim().toLowerCase();
  const activeSubjectFilter =
    params.subjectFilter && params.subjectFilter !== 'all' ? params.subjectFilter : '';
  const activeSessionFilter =
    params.sessionFilter && params.sessionFilter !== 'all' ? params.sessionFilter : '';
  const activeTermFilter =
    params.termFilter && params.termFilter !== 'all' ? params.termFilter : '';

  const rows: StudentHistorySummaryRow[] = [];

  for (const student of params.students) {
    if (allowedClassSet && !allowedClassSet.has(student.classId)) continue;
    if (params.classFilter && params.classFilter !== 'all' && student.classId !== params.classFilter) {
      continue;
    }

    const cls = classMap.get(student.classId);
    const classLabel = cls
      ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)
      : 'Unassigned';

    if (query) {
      const hay = `${student.fullName} ${student.studentNumber} ${classLabel}`.toLowerCase();
      if (!hay.includes(query)) continue;
    }

    // Build longitudinal term-by-term records for this student
    const byKey = new Map<string, StudentTermHistoryRecord>();
    const studentCards = cardsByStudent.get(student.id) ?? [];

    for (const rc of studentCards) {
      if (activeSessionFilter && rc.sessionId !== activeSessionFilter) continue;
      if (activeTermFilter && rc.termId !== activeTermFilter) continue;
      const key = `${rc.sessionId}__${rc.termId}`;
      if (byKey.has(key)) continue;
      byKey.set(key, {
        key,
        sessionId: rc.sessionId,
        termId: rc.termId,
        sessionName: rc.sessionName || sessionMap.get(rc.sessionId)?.name || 'Session',
        termName: rc.termName || termMap.get(rc.termId)?.name || 'Term',
        classId: rc.classId || student.classId,
        className: rc.className || classLabel,
        average: rc.average,
        aggregate: rc.aggregate,
        positionDisplay: rc.positionDisplay,
        status: rc.status,
        teacherRemark: rc.teacherRemark,
        principalRemark: rc.principalRemark,
        subjectLines: sortReportCardLines(rc.subjects, params.subjects).map((line) => ({
          subjectId: line.subjectId,
          code: line.subjectCode,
          name: line.subjectName,
          ca1: line.ca1,
          ca2: line.ca2,
          combinedCa: line.combinedCa,
          exam: line.exam,
          total: line.totalScore,
          grade: line.grade,
        })),
      });
    }

    const studentAssessments = assessmentsByStudent.get(student.id) ?? [];
    const assessmentGroups = new Map<string, AssessmentRecord[]>();
    for (const a of studentAssessments) {
      if (activeSessionFilter && a.sessionId !== activeSessionFilter) continue;
      if (activeTermFilter && a.termId !== activeTermFilter) continue;
      const key = `${a.sessionId}__${a.termId}`;
      if (byKey.has(key)) continue;
      const list = assessmentGroups.get(key) ?? [];
      list.push(a);
      assessmentGroups.set(key, list);
    }

    for (const [key, list] of assessmentGroups.entries()) {
      const first = list[0];
      const recCls = classMap.get(first.classId);
      const totals = list.map((x) => x.totalScore).filter((v): v is number => v !== null);
      const aggregate = totals.length
        ? round2(totals.reduce((s, v) => s + v, 0))
        : null;
      const average = totals.length ? round2(aggregate! / totals.length) : null;
      byKey.set(key, {
        key,
        sessionId: first.sessionId,
        termId: first.termId,
        sessionName: sessionMap.get(first.sessionId)?.name || 'Session',
        termName: termMap.get(first.termId)?.name || 'Term',
        classId: first.classId,
        className: recCls
          ? formatClassFullLabel(recCls.name, recCls.arm, recCls.departmentCode)
          : classLabel,
        average,
        aggregate,
        positionDisplay: '—',
        status: first.status,
        teacherRemark: '',
        principalRemark: '',
        subjectLines: sortSubjectsByPriority(
          list.map((item) => {
            const sub = subjectMap.get(item.subjectId);
            return {
              subjectId: item.subjectId,
              code: sub?.code ?? 'SUB',
              name: sub?.name ?? 'Subject',
              isCore: sub?.isCore,
              sortOrder: sub?.sortOrder,
              ca1: item.ca1,
              ca2: item.ca2,
              combinedCa: item.combinedCa,
              exam: item.exam,
              total: item.totalScore,
              grade: item.grade ?? '—',
            };
          })
        ),
      });
    }

    const termRecords = [...byKey.values()].sort((a, b) =>
      `${b.sessionName} ${b.termName}`.localeCompare(`${a.sessionName} ${a.termName}`)
    );

    // Overall cumulative metrics
    const withAvg = termRecords.filter(
      (t): t is StudentTermHistoryRecord & { average: number } => t.average !== null
    );
    const cumulativeAverage = withAvg.length
      ? round2(withAvg.reduce((sum, t) => sum + t.average, 0) / withAvg.length)
      : null;
    const bestAverage = withAvg.length
      ? Math.max(...withAvg.map((t) => t.average))
      : null;
    const latestTerm = termRecords[0] ?? null;

    // Shared/general subject metrics (when subjectFilter is selected)
    let subjectTermsCount = 0;
    let subjectLatestCa: number | null = null;
    let subjectLatestExam: number | null = null;
    let subjectLatestTotal: number | null = null;
    let subjectLatestGrade = '—';
    let subjectScoreSum = 0;
    let subjectScoreCount = 0;
    let hasFilteredSubject = !activeSubjectFilter;

    if (activeSubjectFilter) {
      for (const term of termRecords) {
        const line = term.subjectLines.find((l) => l.subjectId === activeSubjectFilter);
        if (!line) continue;
        hasFilteredSubject = true;
        subjectTermsCount += 1;
        if (subjectTermsCount === 1) {
          subjectLatestCa = line.combinedCa;
          subjectLatestExam = line.exam;
          subjectLatestTotal = line.total;
          subjectLatestGrade = line.grade || '—';
        }
        if (typeof line.total === 'number' && Number.isFinite(line.total)) {
          subjectScoreSum += line.total;
          subjectScoreCount += 1;
        }
      }
      // Also include students whose current class offers this shared subject (even if score not yet recorded)
      if (!hasFilteredSubject && cls?.subjectIds?.includes(activeSubjectFilter)) {
        hasFilteredSubject = true;
      }
      if (!hasFilteredSubject) continue;
    }

    rows.push({
      student,
      classId: student.classId,
      classLabel,
      termsRecorded: termRecords.length,
      publishedCount: termRecords.filter((t) => t.status === 'Published').length,
      latestTermLabel: latestTerm ? `${latestTerm.sessionName} · ${latestTerm.termName}` : '—',
      latestAverage: latestTerm?.average ?? null,
      cumulativeAverage,
      bestAverage,
      latestStatus: latestTerm?.status ?? 'No records yet',
      subjectTermsCount,
      subjectLatestCa,
      subjectLatestExam,
      subjectLatestTotal,
      subjectLatestGrade,
      subjectAverage: subjectScoreCount > 0 ? round2(subjectScoreSum / subjectScoreCount) : null,
      termRecords,
    });
  }

  const sortMode: HistorySortMode =
    params.sortMode ?? (activeSubjectFilter ? 'subject_score_desc' : 'class_name');

  rows.sort((a, b) => {
    if (sortMode === 'name_asc') {
      const cmp = a.student.fullName.localeCompare(b.student.fullName, undefined, { sensitivity: 'base' });
      return cmp !== 0 ? cmp : a.student.studentNumber.localeCompare(b.student.studentNumber);
    }
    if (sortMode === 'avg_desc') {
      const av = a.cumulativeAverage ?? -1;
      const bv = b.cumulativeAverage ?? -1;
      if (bv !== av) return bv - av;
      const clsCmp = compareClassLabels(a.classLabel, b.classLabel);
      if (clsCmp !== 0) return clsCmp;
      return a.student.fullName.localeCompare(b.student.fullName, undefined, { sensitivity: 'base' });
    }
    if (sortMode === 'class_avg_desc') {
      const clsCmp = compareClassLabels(a.classLabel, b.classLabel);
      if (clsCmp !== 0) return clsCmp;
      const av = a.cumulativeAverage ?? -1;
      const bv = b.cumulativeAverage ?? -1;
      if (bv !== av) return bv - av;
      return a.student.fullName.localeCompare(b.student.fullName, undefined, { sensitivity: 'base' });
    }
    if (sortMode === 'subject_score_desc') {
      const av = a.subjectLatestTotal ?? a.subjectAverage ?? -1;
      const bv = b.subjectLatestTotal ?? b.subjectAverage ?? -1;
      if (bv !== av) return bv - av;
      const clsCmp = compareClassLabels(a.classLabel, b.classLabel);
      if (clsCmp !== 0) return clsCmp;
      return a.student.fullName.localeCompare(b.student.fullName, undefined, { sensitivity: 'base' });
    }
    // Default: class order first, then student name alphabetically
    const clsCmp = compareClassLabels(a.classLabel, b.classLabel);
    if (clsCmp !== 0) return clsCmp;
    const nameCmp = a.student.fullName.localeCompare(b.student.fullName, undefined, { sensitivity: 'base' });
    return nameCmp !== 0 ? nameCmp : a.student.studentNumber.localeCompare(b.student.studentNumber);
  });

  return rows;
}
