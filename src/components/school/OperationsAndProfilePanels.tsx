import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CalendarClock,
  CheckCheck,
  Download,
  KeyRound,
  Layers,
  PenTool,
  Plus,
  Printer,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { PasswordInput } from '../PasswordInput';
import { ActionNotice } from '../ActionNotice';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
} from 'firebase/auth';
import { auth } from '../../lib/firebase';
import type {
  AppNotification,
  Department,
  ExamScheduleItem,
  NotificationTargetRole,
  SchoolClass,
  SchoolDataset,
  SchoolMember,
  Subject,
} from '../../types/smartreport';
import {
  buildClassResultSummaries,
  compareByName,
  formatClassFullLabel,
  formatSubjectDisplay,
} from '../../utils/academicEngine';
import { DEFAULT_GRADE_BANDS, DEFAULT_REMARK_BANDS } from '../../utils/defaults';
import { downloadExamTimetablePdf } from '../../utils/pdfReportCard';
import { resolveStaffDisplayRole } from '../../utils/permissions';
import {
  compressImageFileToDataUrl,
  escapeCsvCell,
  isSafeDataImageUrl,
  makeUniqueId,
  MAX_IMAGE_UPLOAD_BYTES,
  validateImageUpload,
} from '../../utils/security';
import { formatPersonName } from '../../utils/formatting';
import {
  buildSmartCoordinatedProposal,
  detectExamScheduleConflicts,
  detectSharedSubjectsAcrossClasses,
  getActiveInvigilatorOptions,
} from '../../utils/examScheduleEngine';
import { logSafeDiagnostic, toUserFriendlyMessage } from '../../utils/userMessages';

/* ========================= MY PROFILE PANEL ========================= */
export function MyProfilePanel(props: {
  displayName: string;
  staffId: string;
  roleLabel: string;
  responsibilities: string[];
  status: string;
  phone?: string;
  email?: string;
  authEmail?: string | null;
  schoolName?: string;
  onSaveProfile: (patch: { displayName: string; phone: string; email: string }) => Promise<void>;
  canUploadClassMasterSignature?: boolean;
  activeClassMasterSignatureUrl?: string;
  classMasterSignatureVersion?: number;
  classMasterSignatureUpdatedAt?: string;
  onUploadClassMasterSignature?: (sig: {
    dataUrl: string;
    mimeType: string;
    byteSize: number;
  }) => Promise<void>;
}) {
  const [name, setName] = useState(props.displayName);
  const [phone, setPhone] = useState(props.phone ?? '');
  const [email, setEmail] = useState(props.email ?? '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState('');
  const [pwErr, setPwErr] = useState('');

  const [sigUploading, setSigUploading] = useState(false);
  const [sigMsg, setSigMsg] = useState('');
  const [sigErr, setSigErr] = useState('');

  const hasPasswordProvider = Boolean(
    auth.currentUser?.providerData.some((p) => p.providerId === 'password')
  );

  const handleClassMasterSigFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setSigMsg('');
    setSigErr('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !props.onUploadClassMasterSignature) return;
    const check = validateImageUpload(file, MAX_IMAGE_UPLOAD_BYTES);
    if (!check.valid) {
      setSigErr(check.error ?? 'Invalid signature file.');
      return;
    }
    setSigUploading(true);
    try {
      const optimized = await compressImageFileToDataUrl(file, {
        maxDimension: 640,
        targetChars: 420_000,
        preserveTransparency: true,
      });
      const mimeMatch = optimized.dataUrl.match(/^data:(image\/[a-z]+);base64,/);
      await props.onUploadClassMasterSignature({
        dataUrl: optimized.dataUrl,
        mimeType: mimeMatch?.[1] ?? file.type,
        byteSize: optimized.outputBytes,
      });
      setSigMsg(
        optimized.compressed
          ? `Signature uploaded and optimized (${Math.round(optimized.outputBytes / 1024)} KB). It will appear on your class report cards.`
          : 'Signature uploaded. It will appear on your class report cards.'
      );
    } catch (error) {
      setSigErr(
        error instanceof Error ? error.message : 'Unable to upload signature image. Please try again.'
      );
    } finally {
      setSigUploading(false);
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (name.trim().length < 2) {
      setErr('Full name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    try {
      await props.onSaveProfile({
        displayName: formatPersonName(name),
        phone: phone.trim(),
        email: email.trim(),
      });
      setMsg('Profile updated successfully.');
    } catch (error) {
      setErr(toUserFriendlyMessage(error, 'general'));
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg('');
    setPwErr('');
    const user = auth.currentUser;
    if (!user || !user.email) {
      setPwErr('Password changes apply to accounts signed in with Staff ID/email and password.');
      return;
    }
    if (newPassword.length < 8) {
      setPwErr('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwErr('New password and confirmation do not match.');
      return;
    }
    setPwSaving(true);
    try {
      if (currentPassword) {
        const cred = EmailAuthProvider.credential(user.email, currentPassword);
        await reauthenticateWithCredential(user, cred);
      }
      await updatePassword(user, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMsg('Password updated securely.');
    } catch (error) {
      logSafeDiagnostic('profile_password_change', error);
      setPwErr(toUserFriendlyMessage(error, 'password_change'));
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <div className="w-10 h-10 rounded-lg bg-[#0F2A44]/10 text-[#0F2A44] flex items-center justify-center">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#0F2A44]">My Profile</h2>
              <p className="text-xs text-slate-500">
                View your official account details and update permitted contact information. Email and passport photo are optional.
              </p>
            </div>
          </div>

          <form onSubmit={handleProfileSave} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Full Name</label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none"
                  placeholder="Isyaku Ibrahim Tofa"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Account / Staff ID</label>
                <input
                  value={props.staffId}
                  readOnly
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Phone Number (optional)</label>
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none"
                  placeholder="0803 000 0000"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Contact Email (optional)</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none"
                  placeholder="isyaku.tofa@example.edu.ng"
                />
              </div>
            </div>

            <ActionNotice message={err} kind="error" duration="6s" onDismiss={() => setErr('')} className="text-xs" />
            <ActionNotice message={msg} kind="success" duration="4s" onDismiss={() => setMsg('')} className="text-xs" />

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-sm font-medium hover:bg-[#163A5F] disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Contact Details'}
            </button>
          </form>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 text-[#0F2A44]">
            <ShieldCheck className="w-5 h-5" />
            <h3 className="text-sm font-semibold">Assigned Authority</h3>
          </div>
          <div className="space-y-3 text-sm">
            {props.schoolName && (
              <div>
                <div className="text-[11px] uppercase tracking-wide text-slate-500">Institution</div>
                <div className="font-medium text-slate-800">{props.schoolName}</div>
              </div>
            )}
            <div>
              <div className="text-[11px] uppercase tracking-wide text-slate-500">Primary Role</div>
              <div className="font-medium text-slate-800">{props.roleLabel}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wide text-slate-500">Account Status</div>
              <div className="font-semibold text-emerald-700">{props.status}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Responsibilities</div>
              <ul className="space-y-1">
                {props.responsibilities.map((r) => (
                  <li key={r} className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded px-2 py-1">
                    {r}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-100">
            Role assignments, school placement, and account status can only be changed by an authorized administrator.
          </p>
        </div>
      </div>

      {props.canUploadClassMasterSignature && props.onUploadClassMasterSignature && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm max-w-2xl">
          <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
            <div className="w-9 h-9 rounded-lg bg-[#0F2A44]/10 text-[#0F2A44] flex items-center justify-center">
              <PenTool className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#0F2A44]">Class Master Signature</h3>
              <p className="text-xs text-slate-500">
                Upload your official handwritten signature (PNG, JPG, or WebP). It will appear with your name on the left side of your class report cards.
              </p>
            </div>
          </div>

          <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-5">
            <div className="w-52 h-24 rounded-lg border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center p-2 shrink-0">
              {isSafeDataImageUrl(props.activeClassMasterSignatureUrl) ? (
                <img
                  src={props.activeClassMasterSignatureUrl}
                  alt="Class Master official signature preview"
                  referrerPolicy="no-referrer"
                  className="max-h-20 max-w-full w-auto h-auto object-contain"
                />
              ) : (
                <span className="text-xs text-slate-400 italic text-center">No signature uploaded yet</span>
              )}
            </div>

            <div className="space-y-2.5 flex-1 min-w-0">
              <label className="inline-flex items-center gap-2 rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-sm font-medium hover:bg-[#163A5F] cursor-pointer disabled:opacity-60">
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>
                  {sigUploading
                    ? 'Uploading...'
                    : props.activeClassMasterSignatureUrl
                    ? 'Replace Signature'
                    : 'Upload Signature'}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  disabled={sigUploading}
                  onChange={handleClassMasterSigFile}
                />
              </label>
              <p className="text-[11px] text-slate-500">
                Printed under <strong>Class Master&apos;s Sign</strong> as <strong>{props.displayName}</strong>.
                {props.classMasterSignatureVersion
                  ? ` Current version: v${props.classMasterSignatureVersion}`
                  : ''}
                {props.classMasterSignatureUpdatedAt
                  ? ` · Updated ${new Date(props.classMasterSignatureUpdatedAt).toLocaleDateString()}`
                  : ''}
              </p>
              <ActionNotice message={sigErr} kind="error" duration="6s" onDismiss={() => setSigErr('')} className="text-xs" />
              <ActionNotice message={sigMsg} kind="success" duration="4s" onDismiss={() => setSigMsg('')} className="text-xs" />
            </div>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm max-w-2xl">
        <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
          <div className="w-9 h-9 rounded-lg bg-amber-50 text-amber-800 flex items-center justify-center">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-[#0F2A44]">Change Password</h3>
            <p className="text-xs text-slate-500">
              {hasPasswordProvider
                ? 'Keep your account secure with a strong password (minimum 8 characters).'
                : `Signed in via Google (${props.authEmail ?? 'SSO'}). Password changes are managed through your Google Account.`}
            </p>
          </div>
        </div>

        {hasPasswordProvider && (
          <form onSubmit={handleChangePassword} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Current Password</label>
                <PasswordInput
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none"
                  placeholder="Enter current password"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">New Password</label>
                <PasswordInput
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none"
                  placeholder="Min. 8 characters"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Confirm New Password</label>
                <PasswordInput
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none"
                  placeholder="Repeat new password"
                  required
                />
              </div>
            </div>
            <ActionNotice message={pwErr} kind="error" duration="6s" onDismiss={() => setPwErr('')} className="text-xs" />
            <ActionNotice message={pwMsg} kind="success" duration="4s" onDismiss={() => setPwMsg('')} className="text-xs" />
            <button
              type="submit"
              disabled={pwSaving}
              className="rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-sm font-medium hover:bg-[#163A5F] disabled:opacity-60"
            >
              {pwSaving ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

/* ========================= NOTIFICATIONS PANEL ========================= */
export function NotificationsPanel(props: {
  notifications: AppNotification[];
  currentMember: SchoolMember;
  isPrincipalOrExamOfficer: boolean;
  onMarkRead: (id: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onSendAnnouncement: (payload: { title: string; message: string; targetRoles: NotificationTargetRole[] }) => Promise<void>;
  onNavigate?: (sectionId: string) => void;
  onClose?: () => void;
}) {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState<NotificationTargetRole>('all');
  const [sending, setSending] = useState(false);

  const unreadCount = props.notifications.filter((n) => !n.readByUids.includes(props.currentMember.uid)).length;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setSending(true);
    try {
      await props.onSendAnnouncement({
        title: title.trim(),
        message: message.trim(),
        targetRoles: [target],
      });
      setTitle('');
      setMessage('');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[#0F2A44]/10 text-[#0F2A44] flex items-center justify-center">
              <Bell className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#0F2A44]">Notifications</h2>
              <p className="text-xs text-slate-500">
                Role-scoped alerts for submissions, verifications, approvals, corrections, report cards, and staff activity.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={props.onMarkAllRead}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <CheckCheck className="w-4 h-4" />
                Mark all read ({unreadCount})
              </button>
            )}
            {props.onClose && (
              <button
                type="button"
                onClick={props.onClose}
                aria-label="Close notifications"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
              >
                <X className="w-4 h-4" aria-hidden="true" />
                Close
              </button>
            )}
          </div>
        </div>

        <div className="mt-4 divide-y divide-slate-100">
          {props.notifications.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500">No notifications for your role yet.</p>
          ) : (
            props.notifications.map((item) => {
              const unread = !item.readByUids.includes(props.currentMember.uid);
              return (
                <div
                  key={item.id}
                  className={`py-4 px-3 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    unread ? 'bg-blue-50/60' : 'bg-white'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {unread && <span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />}
                      <span className="text-sm font-semibold text-[#0F2A44]">{item.title}</span>
                    </div>
                    <p className="text-xs text-slate-700">{item.message}</p>
                    <p className="text-[11px] text-slate-500">
                      From {item.createdByName} · {new Date(item.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.targetSection && props.onNavigate && (
                      <button
                        onClick={() => {
                          if (unread) void props.onMarkRead(item.id);
                          props.onNavigate?.(item.targetSection!);
                        }}
                        className="rounded-lg bg-[#0F2A44] text-white px-3 py-1.5 text-xs font-medium hover:bg-[#163A5F]"
                      >
                        Open
                      </button>
                    )}
                    {unread && (
                      <button
                        onClick={() => props.onMarkRead(item.id)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {props.isPrincipalOrExamOfficer && (
        <form onSubmit={handleSend} className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2 text-[#0F2A44]">
            <Send className="w-4 h-4" />
            <h3 className="text-sm font-semibold">Post Staff Notification</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Announcement title"
              className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none"
              required
            />
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value as NotificationTargetRole)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none"
            >
              <option value="all">All Staff</option>
              <option value="principal">Principal Only</option>
              <option value="exam_officer">Exam Officer</option>
              <option value="class_master">Class Masters</option>
              <option value="subject_teacher">Subject Teachers</option>
            </select>
          </div>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={2}
            placeholder="Write a concise update for the selected role(s)..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none"
            required
          />
          <button
            type="submit"
            disabled={sending}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-sm font-medium hover:bg-[#163A5F] disabled:opacity-60"
          >
            <Send className="w-4 h-4" />
            {sending ? 'Sending...' : 'Send Notification'}
          </button>
        </form>
      )}
    </div>
  );
}

/* ========================= DEPARTMENTS & SUBJECTS PANEL ========================= */
function subjectBelongsToDept(sub: Subject, deptId: string): boolean {
  if (sub.isShared) return true;
  if (sub.departmentIds && sub.departmentIds.length > 0) {
    return sub.departmentIds.includes(deptId);
  }
  return sub.departmentId === deptId;
}

function resolveSubjectDeptIds(sub: Subject): string[] {
  if (sub.departmentIds && sub.departmentIds.length > 0) {
    return sub.departmentIds;
  }
  return sub.departmentId ? [sub.departmentId] : [];
}

export function DepartmentsAndSubjectsPanel(props: {
  dataset: SchoolDataset;
  canManage: boolean;
  onSaveDepartment: (dept: Department) => Promise<void>;
  onDeleteDepartment: (id: string) => Promise<void>;
  onSaveSubject: (subject: Subject) => Promise<void>;
  onSaveSubjectsBulk?: (subjects: Subject[]) => Promise<void>;
  onSaveClass?: (cls: SchoolClass) => Promise<void> | void;
}) {
  const [deptCode, setDeptCode] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptDesc, setDeptDesc] = useState('');

  // Inline class creation directly under a department (e.g. Model Science -> Model One, Model Two)
  const [addingClassDeptId, setAddingClassDeptId] = useState<string | null>(null);
  const [newClassName, setNewClassName] = useState('');
  const [newClassArm, setNewClassArm] = useState('');

  // Subject Catalog state (shared across all departments OR assigned to specific department(s))
  const [subCode, setSubCode] = useState('');
  const [subName, setSubName] = useState('');
  const [subIsShared, setSubIsShared] = useState(true);
  const [subDeptIds, setSubDeptIds] = useState<string[]>([]);
  const [deptFilter, setDeptFilter] = useState<'all' | 'shared' | string>('all');
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [bulkIsShared, setBulkIsShared] = useState(false);
  const [bulkDeptIds, setBulkDeptIds] = useState<string[]>([]);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [panelFeedback, setPanelFeedback] = useState('');

  const deptMap = useMemo(
    () => new Map(props.dataset.departments.map((d) => [d.id, d])),
    [props.dataset.departments]
  );

  const sharedSubjectCount = useMemo(
    () =>
      props.dataset.subjects.filter(
        (s) => s.isShared || (!s.departmentId && (!s.departmentIds || s.departmentIds.length === 0))
      ).length,
    [props.dataset.subjects]
  );

  const filteredSubjects = useMemo(() => {
    if (deptFilter === 'all') return props.dataset.subjects;
    if (deptFilter === 'shared') {
      return props.dataset.subjects.filter(
        (s) => s.isShared || (!s.departmentId && (!s.departmentIds || s.departmentIds.length === 0))
      );
    }
    return props.dataset.subjects.filter((s) => subjectBelongsToDept(s, deptFilter));
  }, [props.dataset.subjects, deptFilter]);

  const handleAddDept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deptCode.trim() || !deptName.trim()) return;
    await props.onSaveDepartment({
      id: makeUniqueId('dep'),
      schoolId: props.dataset.school.id,
      code: deptCode.trim().toUpperCase().slice(0, 8),
      name: deptName.trim(),
      description: deptDesc.trim(),
      createdAt: new Date().toISOString(),
    });
    setPanelFeedback(`Created department ${deptCode.trim().toUpperCase()} — ${deptName.trim()}.`);
    setDeptCode('');
    setDeptName('');
    setDeptDesc('');
  };

  const handleAddClassUnderDept = async (dept: Department, e: React.FormEvent) => {
    e.preventDefault();
    if (!props.onSaveClass) return;
    const armOrLabel = newClassArm.trim();
    const className = newClassName.trim() || dept.name;
    if (!className && !armOrLabel) return;
    const deptSubjects = props.dataset.subjects
      .filter((s) => subjectBelongsToDept(s, dept.id))
      .map((s) => s.id);
    const created: SchoolClass = {
      id: makeUniqueId('cls'),
      schoolId: props.dataset.school.id,
      name: className,
      arm: armOrLabel || undefined,
      level: armOrLabel || className,
      departmentId: dept.id,
      departmentCode: dept.code,
      subjectIds: deptSubjects,
      createdAt: new Date().toISOString(),
    };
    await props.onSaveClass(created);
    setPanelFeedback(
      `Added class ${formatClassFullLabel(created.name, created.arm, created.departmentCode)} under ${dept.name} with ${deptSubjects.length} department subject(s).`
    );
    setNewClassName('');
    setNewClassArm('');
    setAddingClassDeptId(null);
  };

  const toggleFormDeptId = (id: string) => {
    setSubDeptIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subCode.trim() || !subName.trim()) return;
    const effectiveDeptIds = subIsShared ? [] : subDeptIds;
    const firstDept = effectiveDeptIds[0] ? deptMap.get(effectiveDeptIds[0]) : undefined;
    await props.onSaveSubject({
      id: makeUniqueId('sub'),
      schoolId: props.dataset.school.id,
      code: subCode.trim().toUpperCase().slice(0, 8),
      name: subName.trim(),
      isShared: subIsShared,
      departmentIds: effectiveDeptIds,
      departmentId: effectiveDeptIds[0] || undefined,
      arm: subIsShared ? 'ALL' : firstDept?.code ?? '',
      createdAt: new Date().toISOString(),
    });
    setPanelFeedback(
      subIsShared
        ? `Registered shared subject ${subCode.trim().toUpperCase()} | ${subName.trim()} for all departments.`
        : `Registered subject ${subCode.trim().toUpperCase()} | ${subName.trim()} for ${effectiveDeptIds.length} selected department(s).`
    );
    setSubCode('');
    setSubName('');
  };

  const handleToggleSubjectShared = async (sub: Subject) => {
    const currentlyShared = Boolean(
      sub.isShared || (!sub.departmentId && (!sub.departmentIds || sub.departmentIds.length === 0))
    );
    const nextShared = !currentlyShared;
    await props.onSaveSubject({
      ...sub,
      isShared: nextShared,
      departmentIds: nextShared ? [] : resolveSubjectDeptIds(sub),
      departmentId: nextShared ? undefined : resolveSubjectDeptIds(sub)[0],
      arm: nextShared ? 'ALL' : sub.arm === 'ALL' ? '' : sub.arm,
    });
  };

  const handleToggleSubjectDept = async (sub: Subject, dept: Department) => {
    const current = resolveSubjectDeptIds(sub);
    const exists = current.includes(dept.id);
    const nextIds = exists ? current.filter((x) => x !== dept.id) : [...current, dept.id];
    const firstDept = nextIds[0] ? deptMap.get(nextIds[0]) : undefined;
    await props.onSaveSubject({
      ...sub,
      isShared: nextIds.length === 0,
      departmentIds: nextIds,
      departmentId: nextIds[0] || undefined,
      arm: nextIds.length === 0 ? 'ALL' : firstDept?.code ?? '',
    });
  };

  const visibleSubjectIds = useMemo(() => filteredSubjects.map((s) => s.id), [filteredSubjects]);
  const allVisibleSelected =
    visibleSubjectIds.length > 0 && visibleSubjectIds.every((id) => selectedSubjectIds.includes(id));

  const toggleSubjectSelection = (subjectId: string) => {
    setSelectedSubjectIds((prev) =>
      prev.includes(subjectId) ? prev.filter((id) => id !== subjectId) : [...prev, subjectId]
    );
  };

  const toggleSelectAllVisibleSubjects = () => {
    setSelectedSubjectIds((prev) => {
      if (allVisibleSelected) {
        return prev.filter((id) => !visibleSubjectIds.includes(id));
      }
      const next = new Set(prev);
      visibleSubjectIds.forEach((id) => next.add(id));
      return Array.from(next);
    });
  };

  const toggleBulkDeptId = (deptId: string) => {
    setBulkIsShared(false);
    setBulkDeptIds((prev) =>
      prev.includes(deptId) ? prev.filter((id) => id !== deptId) : [...prev, deptId]
    );
  };

  const handleApplyBulkDepartments = async () => {
    if (selectedSubjectIds.length === 0) return;
    if (!bulkIsShared && bulkDeptIds.length === 0) {
      setPanelFeedback('Select at least one department or choose "Shared (All Departments)" before applying.');
      return;
    }
    const targetSubjects = props.dataset.subjects.filter((s) => selectedSubjectIds.includes(s.id));
    if (targetSubjects.length === 0) return;
    setBulkSaving(true);
    try {
      const firstDept = !bulkIsShared && bulkDeptIds[0] ? deptMap.get(bulkDeptIds[0]) : undefined;
      const updatedSubjects: Subject[] = targetSubjects.map((sub) =>
        bulkIsShared
          ? {
              ...sub,
              isShared: true,
              departmentIds: [],
              departmentId: undefined,
              arm: 'ALL',
            }
          : {
              ...sub,
              isShared: false,
              departmentIds: bulkDeptIds,
              departmentId: bulkDeptIds[0],
              arm: firstDept?.code ?? '',
            }
      );
      if (props.onSaveSubjectsBulk) {
        await props.onSaveSubjectsBulk(updatedSubjects);
      } else {
        for (const updated of updatedSubjects) {
          await props.onSaveSubject(updated);
        }
      }
      const targetLabel = bulkIsShared
        ? 'Shared (All Departments)'
        : bulkDeptIds
            .map((id) => deptMap.get(id)?.code)
            .filter(Boolean)
            .join(', ');
      setPanelFeedback(
        `Updated ${updatedSubjects.length} subject${updatedSubjects.length === 1 ? '' : 's'} to ${targetLabel}.`
      );
      setSelectedSubjectIds([]);
      setBulkDeptIds([]);
      setBulkIsShared(false);
    } finally {
      setBulkSaving(false);
    }
  };

  const findTeachersForSubject = (subjectId: string): string => {
    const names = props.dataset.members
      .filter(
        (m) =>
          m.status === 'Active' &&
          m.assignedSubjectAssignments.some((a) => a.subjectId === subjectId)
      )
      .map((m) => m.displayName)
      .sort(compareByName);
    return names.length ? names.join(', ') : 'Unassigned';
  };

  return (
    <div className="space-y-6">
      <ActionNotice
        message={panelFeedback}
        kind="success"
        duration="4s"
        onDismiss={() => setPanelFeedback('')}
        className="text-xs"
      />

      {/* DEPARTMENTS & DEPARTMENT-LINKED CLASSES */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
          <div className="w-10 h-10 rounded-lg bg-[#0F2A44]/10 text-[#0F2A44] flex items-center justify-center">
            <Layers className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-[#0F2A44]">Sections &amp; Classes</h2>
            <p className="text-xs text-slate-500">
              Create sections (e.g. Science, Model Science, Art) and add dependent classes/arms directly under each section (e.g. Model One, Model Two).
            </p>
          </div>
        </div>

        {props.canManage && (
          <form onSubmit={handleAddDept} className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              value={deptCode}
              onChange={(e) => setDeptCode(e.target.value)}
              placeholder="Code (e.g. SCI)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-[#0F2A44] focus:outline-none"
              required
            />
            <input
              value={deptName}
              onChange={(e) => setDeptName(e.target.value)}
              placeholder="Section Name (e.g. Model Science)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none"
              required
            />
            <input
              value={deptDesc}
              onChange={(e) => setDeptDesc(e.target.value)}
              placeholder="Description (optional)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-sm font-medium hover:bg-[#163A5F]"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add Section
            </button>
          </form>
        )}

        <div className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {props.dataset.departments.length === 0 ? (
            <p className="text-sm text-slate-500 col-span-full py-4">No sections configured yet.</p>
          ) : (
            props.dataset.departments.map((dept) => {
              const deptClasses = props.dataset.classes.filter(
                (c) => c.departmentId === dept.id || c.departmentCode === dept.code
              );
              const deptSubjects = props.dataset.subjects.filter((s) => subjectBelongsToDept(s, dept.id));
              const specificCount = props.dataset.subjects.filter(
                (s) => !s.isShared && resolveSubjectDeptIds(s).includes(dept.id)
              ).length;
              const isAddingHere = addingClassDeptId === dept.id;

              return (
                <div key={dept.id} className="border border-slate-200 rounded-xl p-4 bg-slate-50/70 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#0F2A44] bg-white border border-slate-200 px-2 py-0.5 rounded">
                          {dept.code}
                        </span>
                        <h4 className="text-sm font-bold text-slate-900">{dept.name}</h4>
                      </div>
                      {dept.description && <p className="text-xs text-slate-500 mt-1">{dept.description}</p>}
                    </div>
                    {props.canManage && (
                      <button
                        type="button"
                        onClick={() => props.onDeleteDepartment(dept.id)}
                        className="text-slate-400 hover:text-red-600"
                        title={`Delete department ${dept.name}`}
                        aria-label={`Delete department ${dept.name}`}
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {/* Linked Classes List */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Classes under {dept.name} ({deptClasses.length})
                      </span>
                      {props.canManage && props.onSaveClass && (
                        <button
                          type="button"
                          onClick={() => {
                            setAddingClassDeptId(isAddingHere ? null : dept.id);
                            setNewClassName(dept.name);
                            setNewClassArm('');
                          }}
                          className="text-xs font-semibold text-[#0F2A44] hover:underline inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                          {isAddingHere ? 'Cancel' : 'Add Class'}
                        </button>
                      )}
                    </div>

                    {deptClasses.length === 0 ? (
                      <p className="text-xs text-slate-500 italic">No classes added under this department yet.</p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {deptClasses.map((cls) => (
                          <span
                            key={cls.id}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-800"
                          >
                            {cls.name}
                            {cls.arm ? <span className="text-slate-500">— {cls.arm}</span> : null}
                          </span>
                        ))}
                      </div>
                    )}

                    {props.canManage && props.onSaveClass && isAddingHere && (
                      <form
                        onSubmit={(e) => handleAddClassUnderDept(dept, e)}
                        className="mt-2 p-3 bg-white border border-slate-200 rounded-lg grid grid-cols-1 sm:grid-cols-3 gap-2"
                      >
                        <input
                          value={newClassName}
                          onChange={(e) => setNewClassName(e.target.value)}
                          placeholder={`Class Name (e.g. ${dept.name})`}
                          className="rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:border-[#0F2A44] focus:outline-none"
                          required
                        />
                        <input
                          value={newClassArm}
                          onChange={(e) => setNewClassArm(e.target.value)}
                          placeholder="Arm (e.g. Model One)"
                          className="rounded border border-slate-300 px-2.5 py-1.5 text-xs focus:border-[#0F2A44] focus:outline-none"
                          required
                        />
                        <button
                          type="submit"
                          className="rounded bg-[#0F2A44] text-white px-3 py-1.5 text-xs font-semibold hover:bg-[#163A5F]"
                        >
                          Save Class
                        </button>
                      </form>
                    )}
                  </div>

                  <div className="text-[11px] text-slate-600 pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>{deptSubjects.length}</strong> total subjects ({specificCount} specific +{' '}
                      {deptSubjects.length - specificCount} shared)
                    </span>
                    <button
                      type="button"
                      onClick={() => setDeptFilter(dept.id)}
                      className="font-semibold text-[#0F2A44] hover:underline"
                    >
                      Filter Subject Catalog →
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* SUBJECT CATALOG — SHARED & DEPARTMENT-SPECIFIC */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-800 flex items-center justify-center">
              <BookOpen className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#0F2A44]">
                {props.canManage ? 'Subject Catalog' : 'Subjects & Subject Teachers'}
              </h2>
              <p className="text-xs text-slate-500">
                Register school-wide shared subjects (taken by all sections) or categorize subjects specifically for individual sections (e.g. Science, Art).
              </p>
            </div>
          </div>
          <select
            aria-label="Filter subjects by section"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-[#0F2A44] focus:outline-none bg-white"
          >
            <option value="all">All Subjects ({props.dataset.subjects.length})</option>
            <option value="shared">Shared — All Sections ({sharedSubjectCount})</option>
            {props.dataset.departments.map((d) => {
              const count = props.dataset.subjects.filter((s) => subjectBelongsToDept(s, d.id)).length;
              return (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name} ({count} subjects)
                </option>
              );
            })}
          </select>
        </div>

        {props.canManage && (
          <form onSubmit={handleAddSubject} className="mt-4 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                value={subCode}
                onChange={(e) => setSubCode(e.target.value)}
                placeholder="Code (e.g. PHY)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm uppercase focus:border-[#0F2A44] focus:outline-none"
                required
              />
              <input
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                placeholder="Subject Name (e.g. Physics)"
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#0F2A44] focus:outline-none sm:col-span-2"
                required
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-sm font-medium hover:bg-[#163A5F]"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add Subject
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={subIsShared}
                  onChange={(e) => setSubIsShared(e.target.checked)}
                />
                Shared across ALL departments
              </label>

              {!subIsShared && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-600">Select department(s):</span>
                  {props.dataset.departments.map((d) => {
                    const checked = subDeptIds.includes(d.id);
                    return (
                      <label
                        key={d.id}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border cursor-pointer ${
                          checked
                            ? 'bg-[#0F2A44] text-white border-[#0F2A44]'
                            : 'bg-white text-slate-700 border-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={checked}
                          onChange={() => toggleFormDeptId(d.id)}
                        />
                        {d.code} — {d.name}
                      </label>
                    );
                  })}
                  {props.dataset.departments.length === 0 && (
                    <span className="text-amber-800">Create a department above first.</span>
                  )}
                </div>
              )}
            </div>
          </form>
        )}

        {props.canManage && selectedSubjectIds.length > 0 && (
          <div className="mt-4 p-3.5 rounded-lg border border-[#0F2A44]/25 bg-[#0F2A44]/5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#0F2A44]">
                {selectedSubjectIds.length} subject{selectedSubjectIds.length === 1 ? '' : 's'} selected — assign department(s) in bulk
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedSubjectIds([]);
                  setBulkDeptIds([]);
                  setBulkIsShared(false);
                }}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 hover:underline"
              >
                Clear Selection
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 font-semibold text-slate-800 cursor-pointer mr-1">
                <input
                  type="checkbox"
                  checked={bulkIsShared}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setBulkIsShared(checked);
                    if (checked) setBulkDeptIds([]);
                  }}
                />
                Shared (All Departments)
              </label>
              <span className="text-slate-400">|</span>
              {props.dataset.departments.map((d) => {
                const checked = !bulkIsShared && bulkDeptIds.includes(d.id);
                return (
                  <label
                    key={d.id}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border cursor-pointer transition-colors ${
                      checked
                        ? 'bg-[#0F2A44] text-white border-[#0F2A44]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={checked}
                      onChange={() => toggleBulkDeptId(d.id)}
                    />
                    {d.code} — {d.name}
                  </label>
                );
              })}
              <button
                type="button"
                disabled={bulkSaving || (!bulkIsShared && bulkDeptIds.length === 0)}
                onClick={() => void handleApplyBulkDepartments()}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A44] text-white px-3.5 py-1.5 text-xs font-semibold hover:bg-[#163A5F] disabled:opacity-50"
              >
                {bulkSaving ? 'Applying…' : 'Apply to Selected'}
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 border-y border-slate-200 text-left text-xs uppercase tracking-wide text-slate-600">
                {props.canManage && (
                  <th className="py-2.5 px-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all visible subjects"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAllVisibleSubjects}
                    />
                  </th>
                )}
                <th className="py-2.5 px-3">Code</th>
                <th className="py-2.5 px-3">Subject</th>
                <th className="py-2.5 px-3">Section Category</th>
                <th className="py-2.5 px-3">Assigned Subject Teacher(s)</th>
                {props.canManage && <th className="py-2.5 px-3 text-right">Categorize</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredSubjects.map((sub) => {
                const isShared = Boolean(
                  sub.isShared || (!sub.departmentId && (!sub.departmentIds || sub.departmentIds.length === 0))
                );
                const assignedDeptIds = resolveSubjectDeptIds(sub);
                const deptLabel = isShared
                  ? 'Shared (All Departments)'
                  : assignedDeptIds
                      .map((id) => deptMap.get(id)?.code)
                      .filter(Boolean)
                      .join(', ') || sub.arm || 'Shared';
                const isEditing = editingSubId === sub.id;
                const isSelected = selectedSubjectIds.includes(sub.id);

                return (
                  <React.Fragment key={sub.id}>
                    <tr className={isSelected ? 'bg-[#0F2A44]/5' : 'hover:bg-slate-50/70'}>
                      {props.canManage && (
                        <td className="py-2.5 px-3">
                          <input
                            type="checkbox"
                            aria-label={`Select ${sub.name}`}
                            checked={isSelected}
                            onChange={() => toggleSubjectSelection(sub.id)}
                          />
                        </td>
                      )}
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#0F2A44]">{sub.code}</td>
                      <td className="py-2.5 px-3 font-medium text-slate-800">
                        {formatSubjectDisplay(sub.code, sub.name)}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-medium text-slate-700">{deptLabel}</td>
                      <td className="py-2.5 px-3 text-slate-600">{findTeachersForSubject(sub.id)}</td>
                      {props.canManage && (
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setEditingSubId(isEditing ? null : sub.id)}
                            className="text-xs font-semibold text-[#0F2A44] hover:underline"
                          >
                            {isEditing ? 'Done' : 'Assign Depts'}
                          </button>
                        </td>
                      )}
                    </tr>
                    {props.canManage && isEditing && (
                      <tr className="bg-slate-50/90">
                        <td colSpan={6} className="py-3 px-4">
                          <div className="flex flex-wrap items-center gap-3 text-xs">
                            <label className="inline-flex items-center gap-1.5 font-semibold text-slate-800 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={isShared}
                                onChange={() => void handleToggleSubjectShared(sub)}
                              />
                              Shared (All Departments)
                            </label>
                            <span className="text-slate-400">|</span>
                            {props.dataset.departments.map((d) => {
                              const checked = !isShared && assignedDeptIds.includes(d.id);
                              return (
                                <label
                                  key={d.id}
                                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border cursor-pointer ${
                                    checked
                                      ? 'bg-[#0F2A44] text-white border-[#0F2A44]'
                                      : 'bg-white text-slate-700 border-slate-300'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    className="sr-only"
                                    checked={checked}
                                    onChange={() => void handleToggleSubjectDept(sub, d)}
                                  />
                                  {d.code} — {d.name}
                                </label>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {filteredSubjects.length === 0 && (
                <tr>
                  <td colSpan={props.canManage ? 6 : 4} className="py-8 text-center text-slate-500">
                    No subjects found in this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/* ========================= EXAM SCHEDULE PANEL ========================= */
export function ExamSchedulePanel(props: {
  dataset: SchoolDataset;
  canManage: boolean;
  actorName: string;
  onSaveSchedule: (item: ExamScheduleItem) => Promise<void>;
  onDeleteSchedule: (id: string) => Promise<void>;
}) {
  const [classId, setClassId] = useState(props.dataset.classes[0]?.id ?? '');
  const [subjectId, setSubjectId] = useState(props.dataset.subjects[0]?.id ?? '');
  const [examDate, setExamDate] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('11:00');
  const [venue, setVenue] = useState('');
  const [invigilatorUid, setInvigilatorUid] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Smart Shared Subject Scheduling state (Exam Officer only)
  const [showSmartPanel, setShowSmartPanel] = useState(false);
  const [smartSubjectId, setSmartSubjectId] = useState('');
  const [smartSelectedClassIds, setSmartSelectedClassIds] = useState<string[]>([]);
  const [smartDate, setSmartDate] = useState('');
  const [smartStartTime, setSmartStartTime] = useState('09:00');
  const [smartEndTime, setSmartEndTime] = useState('11:00');
  const [smartSharedVenue, setSmartSharedVenue] = useState('');
  const [smartOverrides, setSmartOverrides] = useState<
    Record<string, { venue?: string; invigilatorUid?: string }>
  >({});
  const [smartApplying, setSmartApplying] = useState(false);

  const classMap = useMemo(() => new Map(props.dataset.classes.map((c) => [c.id, c])), [props.dataset.classes]);
  const subjectMap = useMemo(() => new Map(props.dataset.subjects.map((s) => [s.id, s])), [props.dataset.subjects]);
  const invigilatorOptions = useMemo(
    () => getActiveInvigilatorOptions(props.dataset.members),
    [props.dataset.members]
  );
  const invigilatorMap = useMemo(
    () => new Map(invigilatorOptions.map((o) => [o.uid, o])),
    [invigilatorOptions]
  );
  const sharedSubjectGroups = useMemo(
    () => detectSharedSubjectsAcrossClasses(props.dataset),
    [props.dataset]
  );
  const selectedSharedGroup = useMemo(
    () => sharedSubjectGroups.find((g) => g.subjectId === smartSubjectId) ?? sharedSubjectGroups[0],
    [sharedSubjectGroups, smartSubjectId]
  );

  const activeSmartClassIds = useMemo(() => {
    if (!selectedSharedGroup) return [];
    const allowed = new Set(selectedSharedGroup.classes.map((c) => c.id));
    const filtered = smartSelectedClassIds.filter((id) => allowed.has(id));
    return filtered.length > 0 ? filtered : selectedSharedGroup.classes.map((c) => c.id);
  }, [selectedSharedGroup, smartSelectedClassIds]);

  const smartPreview = useMemo(() => {
    if (!showSmartPanel || !selectedSharedGroup || !smartDate || activeSmartClassIds.length === 0) {
      return null;
    }
    return buildSmartCoordinatedProposal({
      dataset: props.dataset,
      subjectId: selectedSharedGroup.subjectId,
      classIds: activeSmartClassIds,
      examDate: smartDate,
      startTime: smartStartTime,
      endTime: smartEndTime,
      sharedVenue: smartSharedVenue,
      perClassOverrides: smartOverrides,
      examGroupId: `exg_preview_${selectedSharedGroup.subjectId}`,
      actorName: props.actorName,
      makeId: (p) => `${p}_prev_${Math.random().toString(36).slice(2, 7)}`,
    });
  }, [
    showSmartPanel,
    selectedSharedGroup,
    smartDate,
    smartStartTime,
    smartEndTime,
    smartSharedVenue,
    smartOverrides,
    activeSmartClassIds,
    props.dataset,
    props.actorName,
  ]);

  const sortedSchedules = useMemo(
    () =>
      [...props.dataset.examSchedules].sort((a, b) =>
        `${a.examDate} ${a.startTime}`.localeCompare(`${b.examDate} ${b.startTime}`)
      ),
    [props.dataset.examSchedules]
  );

  const resetSingleForm = () => {
    setExamDate('');
    setStartTime('09:00');
    setEndTime('11:00');
    setVenue('');
    setInvigilatorUid('');
    setFormError(null);
  };

  const singleDraftConflicts = useMemo(() => {
    if (!classId || !subjectId || !examDate) return [];
    const inv = invigilatorUid ? invigilatorMap.get(invigilatorUid) : undefined;
    return detectExamScheduleConflicts({
      existing: props.dataset.examSchedules,
      proposed: [
        {
          id: 'exs_draft_preview',
          schoolId: props.dataset.school.id,
          sessionId: props.dataset.school.activeSessionId,
          termId: props.dataset.school.activeTermId,
          classId,
          subjectId,
          examDate,
          startTime,
          endTime,
          venue: venue.trim(),
          invigilatorUid: inv?.uid,
          invigilatorName: inv?.displayName ?? '',
          createdBy: props.actorName,
          createdAt: new Date().toISOString(),
        },
      ],
      dataset: props.dataset,
    });
  }, [classId, subjectId, examDate, startTime, endTime, venue, invigilatorUid, invigilatorMap, props.dataset, props.actorName]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    if (!classId || !subjectId || !examDate) return;
    const blockingErrors = singleDraftConflicts.filter((c) => c.severity === 'error');
    if (blockingErrors.length > 0) {
      setFormError(blockingErrors[0].message);
      return;
    }
    const inv = invigilatorUid ? invigilatorMap.get(invigilatorUid) : undefined;
    await props.onSaveSchedule({
      id: makeUniqueId('exs'),
      schoolId: props.dataset.school.id,
      sessionId: props.dataset.school.activeSessionId,
      termId: props.dataset.school.activeTermId,
      classId,
      subjectId,
      examDate,
      startTime,
      endTime,
      venue: venue.trim(),
      ...(inv ? { invigilatorUid: inv.uid } : {}),
      invigilatorName: inv?.displayName ?? '',
      createdBy: props.actorName,
      createdAt: new Date().toISOString(),
    });
    resetSingleForm();
    setFormSuccess('Examination schedule entry added.');
  };

  const handleApplySmartSchedule = async () => {
    if (!selectedSharedGroup || !smartDate || activeSmartClassIds.length === 0) {
      setFormError('Choose a shared subject, date, and at least one affected class.');
      return;
    }
    const finalProposal = buildSmartCoordinatedProposal({
      dataset: props.dataset,
      subjectId: selectedSharedGroup.subjectId,
      classIds: activeSmartClassIds,
      examDate: smartDate,
      startTime: smartStartTime,
      endTime: smartEndTime,
      sharedVenue: smartSharedVenue,
      perClassOverrides: smartOverrides,
      examGroupId: makeUniqueId('exg'),
      actorName: props.actorName,
      makeId: makeUniqueId,
    });
    if (finalProposal.errorCount > 0) {
      setFormError(
        `Cannot apply coordinated schedule yet: ${finalProposal.errorCount} unresolved conflict(s). ${finalProposal.conflicts[0]?.message ?? ''}`
      );
      return;
    }
    setSmartApplying(true);
    setFormError(null);
    setFormSuccess(null);
    try {
      for (const item of finalProposal.items) {
        await props.onSaveSchedule(item);
      }
      setFormSuccess(
        `Coordinated schedule applied for ${selectedSharedGroup.subjectName} across ${finalProposal.items.length} class(es).`
      );
      setShowSmartPanel(false);
      setSmartDate('');
      setSmartSharedVenue('');
      setSmartOverrides({});
      setSmartSelectedClassIds([]);
    } catch (err) {
      logSafeDiagnostic('smart_exam_schedule_apply', err);
      setFormError(toUserFriendlyMessage(err));
    } finally {
      setSmartApplying(false);
    }
  };

  const activeSession = props.dataset.sessions.find((s) => s.id === props.dataset.school.activeSessionId);
  const activeTerm = props.dataset.terms.find((t) => t.id === props.dataset.school.activeTermId);

  return (
    <div className="print-timetable-sheet bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-5">
      {/* Print-only Official School Header */}
      <div className="hidden print:block text-center border-b-2 border-slate-900 pb-3 mb-4">
        <div className="flex items-center justify-center gap-3">
          {props.dataset.school.logoDataUrl && (
            <img
              src={props.dataset.school.logoDataUrl}
              alt=""
              className="w-12 h-12 object-contain"
            />
          )}
          <div>
            <h1 className="text-xl font-bold uppercase tracking-wide text-slate-950">
              {props.dataset.school.name}
            </h1>
            {props.dataset.school.address && (
              <p className="text-xs text-slate-600">{props.dataset.school.address}</p>
            )}
          </div>
        </div>
        <h2 className="text-sm font-bold uppercase tracking-wider text-slate-900 mt-2">
          Official Examination Timetable
        </h2>
        <p className="text-xs text-slate-700">
          {activeSession?.name ?? 'Active Session'} · {activeTerm?.name ?? 'Active Term'}
        </p>
      </div>

      <div className="no-print flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#0F2A44]/10 text-[#0F2A44] flex items-center justify-center">
            <CalendarClock className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-[#0F2A44]">Examination Schedule</h2>
            <p className="text-xs text-slate-500">
              Official timetable for the active term, managed by the Exam Officer.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {props.canManage && (
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setFormSuccess(null);
                setShowSmartPanel((prev) => {
                  const next = !prev;
                  if (next && sharedSubjectGroups[0]) {
                    const first = sharedSubjectGroups[0];
                    setSmartSubjectId((cur) => cur || first.subjectId);
                    setSmartSelectedClassIds(first.classes.map((c) => c.id));
                  }
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold ${
                showSmartPanel
                  ? 'border-[#0F2A44] bg-[#0F2A44]/10 text-[#0F2A44]'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              {showSmartPanel ? 'Close Smart Scheduler' : 'Smart Shared Scheduling'}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              downloadExamTimetablePdf({
                schoolName: props.dataset.school.name,
                schoolAddress: props.dataset.school.address,
                schoolLogoDataUrl: props.dataset.school.logoDataUrl,
                sessionName: activeSession?.name ?? 'Active Session',
                termName: activeTerm?.name ?? 'Active Term',
                rows: sortedSchedules.map((item) => {
                  const cls = classMap.get(item.classId);
                  const sub = subjectMap.get(item.subjectId);
                  return {
                    examDate: item.examDate,
                    time: `${item.startTime} - ${item.endTime}`,
                    className: cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : '—',
                    subjectName: sub ? formatSubjectDisplay(sub.code, sub.name) : '—',
                    venue: item.venue || '—',
                    invigilator: item.invigilatorName || '—',
                  };
                }),
              })
            }
            disabled={sortedSchedules.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F2A44] bg-white text-[#0F2A44] px-3.5 py-2 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={sortedSchedules.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-xs font-semibold hover:bg-[#163A5F] disabled:opacity-50"
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            Print Timetable
          </button>
        </div>
      </div>

      {formError && (
        <ActionNotice kind="error" message={formError} onDismiss={() => setFormError(null)} />
      )}
      {formSuccess && (
        <ActionNotice kind="success" message={formSuccess} onDismiss={() => setFormSuccess(null)} />
      )}

      {/* Smart Shared Subject Scheduling Panel (Exam Officer Only) */}
      {props.canManage && showSmartPanel && (
        <div className="no-print bg-slate-50 border border-[#0F2A44]/25 rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#0F2A44] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                Smart Shared Subject Scheduling
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Detects shared subjects linked across multiple classes/sections by actual Subject ID, checks conflicts, and applies one coordinated exam slot only when you approve.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSmartPanel(false)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              Close
            </button>
          </div>

          {sharedSubjectGroups.length === 0 ? (
            <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg p-3">
              No subjects are currently linked to two or more active classes in Class Subject Setup.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Shared Subject (by linked ID)</span>
                  <select
                    value={selectedSharedGroup?.subjectId ?? ''}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSmartSubjectId(nextId);
                      const grp = sharedSubjectGroups.find((g) => g.subjectId === nextId);
                      setSmartSelectedClassIds(grp ? grp.classes.map((c) => c.id) : []);
                      setSmartOverrides({});
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  >
                    {sharedSubjectGroups.map((grp) => (
                      <option key={grp.subjectId} value={grp.subjectId}>
                        {grp.subjectCode} — {grp.subjectName} ({grp.classes.length} classes
                        {grp.hasMultipleSections ? ` · ${grp.sectionLabels.length} sections` : ''})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Common Exam Date</span>
                  <input
                    type="date"
                    value={smartDate}
                    onChange={(e) => setSmartDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  />
                </label>

                <div className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Common Time Window</span>
                  <div className="flex gap-1.5">
                    <input
                      type="time"
                      value={smartStartTime}
                      onChange={(e) => setSmartStartTime(e.target.value)}
                      className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                    />
                    <input
                      type="time"
                      value={smartEndTime}
                      onChange={(e) => setSmartEndTime(e.target.value)}
                      className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
                    />
                  </div>
                </div>

                <label className="text-xs font-medium text-slate-700 space-y-1">
                  <span>Default Shared Venue (optional)</span>
                  <input
                    value={smartSharedVenue}
                    onChange={(e) => setSmartSharedVenue(e.target.value)}
                    placeholder="e.g., Main Examination Hall"
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                  />
                </label>
              </div>

              {selectedSharedGroup && (
                <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800">
                      Affected Sections: {selectedSharedGroup.sectionLabels.join(', ')}
                    </span>
                    <span className="text-slate-500">
                      {activeSmartClassIds.length} of {selectedSharedGroup.classes.length} class(es) selected
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {selectedSharedGroup.classes.map((cls) => {
                      const checked = activeSmartClassIds.includes(cls.id);
                      const ov = smartOverrides[cls.id] ?? {};
                      return (
                        <div
                          key={cls.id}
                          className="py-2 flex flex-col sm:flex-row sm:items-center gap-2 text-xs"
                        >
                          <label className="flex items-center gap-2 sm:w-56 shrink-0 font-medium text-slate-800">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setSmartSelectedClassIds((prev) => {
                                  const base = prev.length > 0 ? prev : selectedSharedGroup.classes.map((c) => c.id);
                                  if (e.target.checked) {
                                    return base.includes(cls.id) ? base : [...base, cls.id];
                                  }
                                  return base.filter((id) => id !== cls.id);
                                });
                              }}
                              className="rounded border-slate-300"
                            />
                            <span>{formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)}</span>
                          </label>
                          <input
                            value={ov.venue ?? ''}
                            onChange={(e) =>
                              setSmartOverrides((prev) => ({
                                ...prev,
                                [cls.id]: { ...prev[cls.id], venue: e.target.value },
                              }))
                            }
                            placeholder={smartSharedVenue || 'Venue override (optional)'}
                            disabled={!checked}
                            className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                          />
                          <select
                            value={ov.invigilatorUid ?? ''}
                            onChange={(e) =>
                              setSmartOverrides((prev) => ({
                                ...prev,
                                [cls.id]: { ...prev[cls.id], invigilatorUid: e.target.value },
                              }))
                            }
                            disabled={!checked}
                            className="sm:w-64 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                          >
                            <option value="">Select Invigilator (optional)</option>
                            {invigilatorOptions.map((opt) => (
                              <option key={opt.uid} value={opt.uid}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {smartPreview && smartPreview.conflicts.length > 0 && (
                <div className="space-y-1.5">
                  {smartPreview.conflicts.map((cf) => (
                    <div
                      key={cf.id}
                      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                        cf.severity === 'error'
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{cf.message}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowSmartPanel(false)}
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    smartApplying ||
                    !smartDate ||
                    activeSmartClassIds.length === 0 ||
                    Boolean(smartPreview && smartPreview.errorCount > 0)
                  }
                  onClick={handleApplySmartSchedule}
                  className="rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-xs font-semibold hover:bg-[#163A5F] disabled:opacity-50"
                >
                  {smartApplying ? 'Applying...' : 'Approve & Apply Coordinated Schedule'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {props.canManage && (
        <form onSubmit={handleAdd} className="no-print space-y-2.5 bg-slate-50 p-4 rounded-lg border border-slate-200">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <select
              value={classId}
              onChange={(e) => setClassId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
              required
            >
              <option value="">Select Class</option>
              {props.dataset.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {formatClassFullLabel(c.name, c.arm, c.departmentCode)}
                </option>
              ))}
            </select>
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
              required
            >
              <option value="">Select Subject</option>
              {props.dataset.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatSubjectDisplay(s.code, s.name)}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
              required
            />
            <div className="flex gap-1.5">
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
              />
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs"
              />
            </div>
            <input
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              placeholder="Venue / Hall"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            />
            <select
              value={invigilatorUid}
              onChange={(e) => setInvigilatorUid(e.target.value)}
              aria-label="Invigilator (registered active staff)"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            >
              <option value="">Select Invigilator</option>
              {invigilatorOptions.map((opt) => (
                <option key={opt.uid} value={opt.uid}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {singleDraftConflicts.length > 0 && (
            <div className="space-y-1">
              {singleDraftConflicts.map((cf) => (
                <div
                  key={cf.id}
                  className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                    cf.severity === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{cf.message}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            {(examDate || venue || invigilatorUid) && (
              <button
                type="button"
                onClick={resetSingleForm}
                className="rounded-lg border border-slate-300 bg-white text-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={singleDraftConflicts.some((c) => c.severity === 'error')}
              className="rounded-lg bg-[#0F2A44] text-white px-4 py-1.5 text-xs font-medium hover:bg-[#163A5F] disabled:opacity-50"
            >
              Add Entry
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="bg-slate-50 border-y border-slate-200 text-left text-xs uppercase tracking-wide text-slate-600">
              <th className="py-2.5 px-3 w-12">S/N</th>
              <th className="py-2.5 px-3">Date</th>
              <th className="py-2.5 px-3">Time</th>
              <th className="py-2.5 px-3">Class</th>
              <th className="py-2.5 px-3">Subject</th>
              <th className="py-2.5 px-3">Venue</th>
              <th className="py-2.5 px-3">Invigilator</th>
              {props.canManage && <th className="no-print py-2.5 px-3 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedSchedules.map((item, idx) => {
              const cls = classMap.get(item.classId);
              const sub = subjectMap.get(item.subjectId);
              const invLabel =
                (item.invigilatorUid && invigilatorMap.get(item.invigilatorUid)?.displayName) ||
                item.invigilatorName ||
                '—';
              return (
                <tr key={item.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{idx + 1}</td>
                  <td className="py-2.5 px-3 font-medium text-slate-800">{item.examDate}</td>
                  <td className="py-2.5 px-3 font-mono text-xs text-slate-600">
                    {item.startTime} – {item.endTime}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700">
                    {cls ? formatClassFullLabel(cls.name, cls.arm, cls.departmentCode) : '—'}
                  </td>
                  <td className="py-2.5 px-3 font-medium text-[#0F2A44]">
                    {sub ? formatSubjectDisplay(sub.code, sub.name) : '—'}
                    {item.examGroupId && (
                      <span className="ml-1.5 inline-block text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        Shared
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">{item.venue || '—'}</td>
                  <td className="py-2.5 px-3 text-slate-600">{invLabel}</td>
                  {props.canManage && (
                    <td className="no-print py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => props.onDeleteSchedule(item.id)}
                        className="text-slate-400 hover:text-red-600"
                        title="Remove schedule entry"
                        aria-label="Remove schedule entry"
                      >
                        <Trash2 className="w-4 h-4 inline" aria-hidden="true" />
                      </button>
                    </td>
                  )}
                </tr>
              );
            })}
            {sortedSchedules.length === 0 && (
              <tr>
                <td colSpan={props.canManage ? 8 : 7} className="py-8 text-center text-slate-500">
                  No examination schedule entries recorded for this term.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ========================= REPORTS & ANALYTICS PANEL ========================= */
export function ReportsAnalyticsPanel(props: { dataset: SchoolDataset }) {
  const gradeBands = props.dataset.gradingConfigs[0]?.bands ?? DEFAULT_GRADE_BANDS;
  const remarkBands = props.dataset.remarkConfigs[0]?.bands ?? DEFAULT_REMARK_BANDS;

  const classStats = useMemo(() => {
    return props.dataset.classes.map((cls) => {
      const rows = buildClassResultSummaries({
        schoolClass: cls,
        students: props.dataset.students,
        subjects: props.dataset.subjects,
        assessments: props.dataset.assessments,
        sessionId: props.dataset.school.activeSessionId,
        termId: props.dataset.school.activeTermId,
        gradeBands,
        remarkBands,
      });
      const complete = rows.filter((r) => r.isComplete);
      const mean = complete.length
        ? Math.round((complete.reduce((s, r) => s + r.average, 0) / complete.length) * 100) / 100
        : 0;
      const cardsForClass = props.dataset.reportCards.filter(
        (rc) =>
          rc.classId === cls.id &&
          rc.sessionId === props.dataset.school.activeSessionId &&
          rc.termId === props.dataset.school.activeTermId
      );
      return {
        cls,
        totalStudents: rows.length,
        completeCount: complete.length,
        mean,
        verifiedCount: rows.filter((r) => ['Verified', 'Approved', 'Report Card Generated', 'Published'].includes(r.overallStatus)).length,
        approvedCount: rows.filter((r) => ['Approved', 'Report Card Generated', 'Published'].includes(r.overallStatus)).length,
        generatedCards: cardsForClass.length,
        publishedCards: cardsForClass.filter((c) => c.status === 'Published').length,
      };
    });
  }, [props.dataset, gradeBands, remarkBands]);

  const exportCsv = () => {
    const header = ['Class', 'Active Students', 'Complete Results', 'Class Average (%)', 'Verified', 'Approved', 'Generated Cards', 'Published Cards'];
    const lines = [
      header.map(escapeCsvCell).join(','),
      ...classStats.map((row) =>
        [
          formatClassFullLabel(row.cls.name, row.cls.arm, row.cls.departmentCode),
          row.totalStudents,
          row.completeCount,
          row.mean,
          row.verifiedCount,
          row.approvedCount,
          row.generatedCards,
          row.publishedCards,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${props.dataset.school.code}_academic_analytics.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-lg font-semibold text-[#0F2A44]">Reports & Analytics</h2>
            <p className="text-xs text-slate-500">
              Class-level result completion, verification, approval, report card generation, and publication status.
            </p>
          </div>
          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A44] text-white px-3.5 py-2 text-xs font-medium hover:bg-[#163A5F]"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 border-y border-slate-200 text-left text-xs uppercase tracking-wide text-slate-600">
                <th className="py-2.5 px-3 w-12">S/N</th>
                <th className="py-2.5 px-3">Class</th>
                <th className="py-2.5 px-3">Students</th>
                <th className="py-2.5 px-3">Complete</th>
                <th className="py-2.5 px-3">Average (%)</th>
                <th className="py-2.5 px-3">Verified</th>
                <th className="py-2.5 px-3">Approved</th>
                <th className="py-2.5 px-3">Generated</th>
                <th className="py-2.5 px-3">Published</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classStats.map((row, idx) => (
                <tr key={row.cls.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3 font-mono text-xs text-slate-500">{idx + 1}</td>
                  <td className="py-2.5 px-3 font-medium text-[#0F2A44]">
                    {formatClassFullLabel(row.cls.name, row.cls.arm, row.cls.departmentCode)}
                  </td>
                  <td className="py-2.5 px-3">{row.totalStudents}</td>
                  <td className="py-2.5 px-3">{row.completeCount}</td>
                  <td className="py-2.5 px-3 font-semibold">{row.mean ? `${row.mean}%` : '—'}</td>
                  <td className="py-2.5 px-3">{row.verifiedCount}</td>
                  <td className="py-2.5 px-3">{row.approvedCount}</td>
                  <td className="py-2.5 px-3">{row.generatedCards}</td>
                  <td className="py-2.5 px-3 font-semibold text-emerald-700">{row.publishedCards}</td>
                </tr>
              ))}
              {classStats.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No classes available for analytics yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
        <h3 className="text-sm font-semibold text-[#0F2A44] mb-3">Staff Role Summary</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {props.dataset.members
            .filter((m) => m.status === 'Active')
            .sort((a, b) => compareByName(a.displayName, b.displayName))
            .map((m) => (
              <div key={m.uid} className="border border-slate-200 rounded-lg p-3 bg-slate-50/60">
                <div className="font-semibold text-slate-800">{m.displayName}</div>
                <div className="font-mono text-[11px] text-slate-500">{m.staffId}</div>
                <div className="text-[#0F2A44] mt-1">{resolveStaffDisplayRole(m)}</div>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
