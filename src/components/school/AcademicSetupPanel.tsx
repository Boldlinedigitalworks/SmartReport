import React, { useEffect, useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import type {
  AcademicSession,
  AcademicTerm,
  AssessmentConfig,
  GradeBand,
  RemarkBand,
  School,
  SchoolClass,
  SchoolDataset,
  SchoolMember,
  SignatureVersion,
  Subject,
} from '../../types/smartreport';
import {
  formatClassFullLabel,
  formatSubjectDisplay,
  validateGradeBands,
  validateRemarkBands,
} from '../../utils/academicEngine';
import {
  DEFAULT_CLASS_ARMS,
  DEFAULT_GRADE_BANDS,
  DEFAULT_REMARK_BANDS,
} from '../../utils/defaults';
import {
  buildClassDisplayName,
  formatClassHierarchyLabel,
  getHistoricalDependencies,
  getMemberClassMasterClassIds,
  hasAmbiguousAbbreviation,
  isDuplicateClass,
  parseArmLabels,
  resolveClassParts,
  resolveSectionForArm,
  validateAddArmToLevel,
  validateArmSectionCompatibility,
  validateClassMasterAssignment,
} from '../../utils/academicStructure';
import {
  compressImageFileToDataUrl,
  isSafeDataImageUrl,
  makeUniqueId,
  MAX_IMAGE_UPLOAD_BYTES,
  validateImageUpload,
} from '../../utils/security';
import { StatusText } from '../StatusText';
import { formatCodeUppercase } from '../../utils/formatting';
import { ConfirmDiscardModal } from '../ConfirmDiscardModal';
import { useUnsavedGuard } from '../../hooks/useUnsavedGuard';
import { ActionNotice } from '../ActionNotice';

export function SchoolProfileSignaturePanel({
  dataset,
  actor,
  canEditProfile,
  canUploadSignature,
  onSaveProfile,
  onUploadSignature,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  canEditProfile: boolean;
  canUploadSignature: boolean;
  onSaveProfile: (patch: Partial<School>) => void;
  onUploadSignature: (sig: SignatureVersion) => void;
}) {
  const [name, setName] = useState(dataset.school.name);
  const [code, setCode] = useState(dataset.school.code);
  const [address, setAddress] = useState(dataset.school.address);
  const [email, setEmail] = useState(dataset.school.contactEmail);
  const [phone, setPhone] = useState(dataset.school.contactPhone);
  const [motto, setMotto] = useState(dataset.school.motto ?? '');
  const [schoolGender, setSchoolGender] = useState<'Mixed' | 'Male' | 'Female'>(
    dataset.school.schoolGender ?? 'Mixed'
  );
  const [logoDataUrl, setLogoDataUrl] = useState(dataset.school.logoDataUrl ?? '');
  const schoolPrincipal =
    dataset.members.find((m) => m.isApprovedPrincipal) ??
    dataset.members.find((m) => m.roleTemplates.includes('principal'));
  const principalSignatures = dataset.signatures.filter((s) => s.role !== 'class_master');
  const [principalName, setPrincipalName] = useState(
    principalSignatures.find((s) => s.isActive)?.principalName || schoolPrincipal?.displayName || ''
  );
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const activeSig = principalSignatures.find((s) => s.isActive);

  const handleLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    setMessage('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = validateImageUpload(file, MAX_IMAGE_UPLOAD_BYTES);
    if (!check.valid) {
      setError(check.error ?? 'Invalid logo file.');
      return;
    }
    try {
      const optimized = await compressImageFileToDataUrl(file, {
        maxDimension: 640,
        targetChars: 480_000,
      });
      setLogoDataUrl(optimized.dataUrl);
      if (optimized.compressed) {
        setMessage(
          `School logo optimized from ${Math.round(optimized.originalBytes / 1024)} KB to ${Math.round(optimized.outputBytes / 1024)} KB. Click Save School Profile to apply.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process logo image.');
    }
  };

  const handleSigFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    setMessage('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const check = validateImageUpload(file, MAX_IMAGE_UPLOAD_BYTES);
    if (!check.valid) {
      setError(check.error ?? 'Invalid signature file.');
      return;
    }
    try {
      const optimized = await compressImageFileToDataUrl(file, {
        maxDimension: 640,
        targetChars: 420_000,
        preserveTransparency: true,
      });
      const mimeMatch = optimized.dataUrl.match(/^data:(image\/[a-z]+);base64,/);
      const nextVersion =
        principalSignatures.reduce((max, s) => Math.max(max, s.version), 0) + 1;
      const sig: SignatureVersion = {
        id: makeUniqueId('sig'),
        schoolId: dataset.school.id,
        version: nextVersion,
        principalName: principalName.trim() || 'Principal',
        role: 'principal',
        ownerUid: schoolPrincipal?.uid || actor.uid,
        storageType: 'inline_data_url',
        dataUrl: optimized.dataUrl,
        mimeType: mimeMatch?.[1] ?? file.type,
        byteSize: optimized.outputBytes,
        isActive: true,
        uploadedBy: actor.uid,
        uploadedByName: actor.displayName,
        uploadedAt: new Date().toISOString(),
      };
      onUploadSignature(sig);
      setMessage(
        optimized.compressed
          ? `Uploaded Principal signature version ${nextVersion} (optimized to ${Math.round(optimized.outputBytes / 1024)} KB).`
          : `Uploaded Principal signature version ${nextVersion}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process signature image.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-950">School Configuration</h1>
        <p className="text-sm text-slate-600 mt-1">
          Configure official details, school nature, crest, and Principal&apos;s versioned signature printed on student report cards.
        </p>
      </div>

      <ActionNotice
        message={error}
        kind="error"
        duration="6s"
        onDismiss={() => setError('')}
      />
      <ActionNotice
        message={message}
        kind="success"
        duration="4s"
        onDismiss={() => setMessage('')}
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSaveProfile({
            name: name.trim(),
            code: code.trim().toUpperCase(),
            address: address.trim(),
            contactEmail: email.trim(),
            contactPhone: phone.trim(),
            motto: motto.trim(),
            schoolGender,
            logoDataUrl: logoDataUrl || '',
          });
          setMessage('School configuration updated.');
        }}
        className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700 mb-1">
              Official School Name
            </label>
            <input
              id="prof-name"
              disabled={!canEditProfile}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm disabled:bg-slate-50"
            />
          </div>
          <div>
            <label htmlFor="prof-code" className="block text-xs font-medium text-slate-700 mb-1">
              School Code
            </label>
            <input
              id="prof-code"
              disabled={!canEditProfile}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono disabled:bg-slate-50"
            />
          </div>
        </div>
        <div>
          <label htmlFor="prof-addr" className="block text-xs font-medium text-slate-700 mb-1">
            School Address
          </label>
          <input
            id="prof-addr"
            disabled={!canEditProfile}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm disabled:bg-slate-50"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="prof-email" className="block text-xs font-medium text-slate-700 mb-1">
              Contact Email
            </label>
            <input
              id="prof-email"
              type="email"
              disabled={!canEditProfile}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm disabled:bg-slate-50"
            />
          </div>
          <div>
            <label htmlFor="prof-phone" className="block text-xs font-medium text-slate-700 mb-1">
              Contact Phone
            </label>
            <input
              id="prof-phone"
              disabled={!canEditProfile}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm disabled:bg-slate-50"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="prof-motto" className="block text-xs font-medium text-slate-700 mb-1">
              Motto
            </label>
            <input
              id="prof-motto"
              disabled={!canEditProfile}
              value={motto}
              onChange={(e) => setMotto(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm disabled:bg-slate-50"
            />
          </div>
          <div>
            <label htmlFor="prof-nature" className="block text-xs font-medium text-slate-700 mb-1">
              School Nature (Gender)
            </label>
            <select
              id="prof-nature"
              disabled={!canEditProfile}
              value={schoolGender}
              onChange={(e) => setSchoolGender(e.target.value as 'Mixed' | 'Male' | 'Female')}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm bg-white disabled:bg-slate-50"
            >
              <option value="Mixed">Mixed (Boys &amp; Girls)</option>
              <option value="Male">Male Only</option>
              <option value="Female">Female Only</option>
            </select>
            <p className="text-[11px] text-slate-500 mt-1">
              When set to Male or Female, that gender applies automatically across student entry and bulk imports.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2">
          {isSafeDataImageUrl(logoDataUrl) ? (
            <img
              src={logoDataUrl}
              alt="School logo preview"
              referrerPolicy="no-referrer"
              className="w-16 h-16 object-contain border border-slate-200 rounded p-1 bg-white"
            />
          ) : (
            <div className="w-16 h-16 border border-dashed border-slate-300 rounded flex items-center justify-center text-[11px] text-slate-400">
              No logo
            </div>
          )}
          {canEditProfile && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-slate-300 rounded-md cursor-pointer hover:bg-slate-50">
                <Upload className="w-4 h-4" aria-hidden="true" />
                {logoDataUrl ? 'Replace School Logo' : 'Upload School Logo'} (PNG/JPEG/WebP, max 2 MB)
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={handleLogoFile} />
              </label>
              {logoDataUrl && (
                <button
                  type="button"
                  onClick={() => setLogoDataUrl('')}
                  className="px-3 py-2 text-xs font-medium border border-red-200 text-red-700 rounded-md hover:bg-red-50"
                >
                  Remove Logo
                </button>
              )}
            </div>
          )}
        </div>

        {canEditProfile && (
          <div className="pt-2">
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800"
            >
              Save School Profile
            </button>
          </div>
        )}
      </form>

      {/* Principal Signature */}
      <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-950">Official Principal's Signature</h2>
          <p className="text-xs text-slate-600 mt-1">
            Upload the official Principal's signature (PNG, JPEG, or WebP, max 2 MB). Large files are automatically optimized for fast loading. Previous versions remain archived for historical report cards.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-6 py-4 border-y border-slate-200">
          <div className="w-56 h-20 border border-slate-200 bg-slate-50 rounded flex items-center justify-center p-2">
            {isSafeDataImageUrl(activeSig?.dataUrl) ? (
              <img
                src={activeSig?.dataUrl}
                alt="Active Principal signature"
                referrerPolicy="no-referrer"
                className="max-h-16 max-w-full object-contain"
              />
            ) : (
              <span className="text-xs text-slate-400">No signature uploaded yet</span>
            )}
          </div>
          <div className="space-y-2 flex-1">
            {activeSig && (
              <p className="text-xs text-slate-600">
                Active Version <span className="font-mono font-semibold">v{activeSig.version}</span> · {activeSig.principalName} · Uploaded {new Date(activeSig.uploadedAt).toLocaleDateString()}
              </p>
            )}
            {canUploadSignature && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={principalName}
                  onChange={(e) => setPrincipalName(e.target.value)}
                  placeholder="e.g. Isyaku Ibrahim Tofa"
                  aria-label="Principal full name for signature"
                  className="px-3 py-1.5 border border-slate-300 rounded text-sm"
                />
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-slate-900 text-white rounded-md cursor-pointer hover:bg-slate-800">
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  Upload New Signature
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={handleSigFile}
                  />
                </label>
              </div>
            )}
          </div>
        </div>

        {principalSignatures.length > 0 && (
          <div className="text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-700">Signature Version History</p>
            {[...principalSignatures]
              .sort((a, b) => b.version - a.version)
              .map((s) => (
                <div key={s.id} className="flex items-center gap-3">
                  <span className="font-mono">v{s.version}</span>
                  <span>{s.principalName}</span>
                  <span>{new Date(s.uploadedAt).toLocaleDateString()}</span>
                  <span className="font-mono">{(s.byteSize / 1024).toFixed(1)} KB</span>
                  <StatusText status={s.isActive ? 'Active' : 'Archived'} />
                </div>
              ))}
          </div>
        )}
      </section>
    </div>
  );
}

export function SessionsAndTermsPanel({
  dataset,
  canManage,
  onAddSession,
  onUpdateSession,
  onSetActiveSession,
  onAddTerm,
  onSetActiveTerm,
  onCloseTerm,
}: {
  dataset: SchoolDataset;
  canManage: boolean;
  onAddSession: (session: AcademicSession) => void;
  onUpdateSession: (session: AcademicSession) => void;
  onSetActiveSession: (sessionId: string) => void;
  onAddTerm: (term: AcademicTerm) => void;
  onSetActiveTerm: (termId: string) => void;
  onCloseTerm: (termId: string) => void;
}) {
  const [sesName, setSesName] = useState('');
  const [sesStart, setSesStart] = useState('2026-09-07');
  const [sesEnd, setSesEnd] = useState('');
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editStart, setEditStart] = useState('');
  const [editEnd, setEditEnd] = useState('');
  const [termName, setTermName] = useState('Second Term');
  const [termStart, setTermStart] = useState('2026-01-12');
  const [termEnd, setTermEnd] = useState('2026-04-03');
  const [nextResumption, setNextResumption] = useState('2026-04-27');

  const startEditingSession = (s: AcademicSession) => {
    setEditingSessionId(s.id);
    setEditStart(s.startDate);
    setEditEnd(s.endDate ?? '');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-950">Academic Sessions &amp; Terms</h1>
        <p className="text-sm text-slate-600 mt-1">
          Configure sessions dynamically. Session end dates are optional and can be adjusted anytime as the academic calendar changes.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-950">Academic Sessions</h2>
          <div className="divide-y divide-slate-200 text-sm">
            {dataset.sessions.map((s) => (
              <div key={s.id} className="py-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-slate-900">{s.name}</p>
                    <p className="text-xs font-mono text-slate-500">
                      {s.startDate} — {s.endDate ? s.endDate : 'Flexible / TBD'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusText status={s.isActive ? 'Active' : s.isClosed ? 'Closed' : 'Inactive'} className="text-xs" />
                    {canManage && (
                      <button
                        type="button"
                        onClick={() =>
                          editingSessionId === s.id
                            ? setEditingSessionId(null)
                            : startEditingSession(s)
                        }
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
                      >
                        {editingSessionId === s.id ? 'Cancel' : 'Edit Dates'}
                      </button>
                    )}
                    {canManage && !s.isActive && !s.isClosed && (
                      <button
                        type="button"
                        onClick={() => onSetActiveSession(s.id)}
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
                      >
                        Set Active
                      </button>
                    )}
                  </div>
                </div>
                {canManage && editingSessionId === s.id && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[11px] text-slate-600">
                        Start Date
                        <input
                          type="date"
                          value={editStart}
                          onChange={(e) => setEditStart(e.target.value)}
                          className="mt-1 w-full px-2 py-1 border border-slate-300 rounded text-xs bg-white"
                        />
                      </label>
                      <label className="text-[11px] text-slate-600">
                        End Date (Optional)
                        <input
                          type="date"
                          value={editEnd}
                          onChange={(e) => setEditEnd(e.target.value)}
                          className="mt-1 w-full px-2 py-1 border border-slate-300 rounded text-xs bg-white"
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateSession({
                            ...s,
                            startDate: editStart,
                            endDate: editEnd,
                          });
                          setEditingSessionId(null);
                        }}
                        className="px-3 py-1 text-xs font-medium bg-blue-900 text-white rounded hover:bg-blue-800"
                      >
                        Save Dates
                      </button>
                      {editEnd && (
                        <button
                          type="button"
                          onClick={() => setEditEnd('')}
                          className="px-2.5 py-1 text-xs text-slate-600 border border-slate-300 rounded hover:bg-white"
                        >
                          Clear End Date
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          {canManage && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onAddSession({
                  id: makeUniqueId('ses'),
                  schoolId: dataset.school.id,
                  name: sesName.trim(),
                  startDate: sesStart,
                  endDate: sesEnd,
                  isActive: false,
                  isClosed: false,
                  createdAt: new Date().toISOString(),
                });
                setSesName('');
                setSesEnd('');
              }}
              className="pt-3 border-t border-slate-200 space-y-2"
            >
              <input
                required
                value={sesName}
                onChange={(e) => setSesName(e.target.value)}
                placeholder="e.g. 2026/2027 Academic Session"
                className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="text-[11px] text-slate-600">
                  Start Date
                  <input
                    type="date"
                    required
                    value={sesStart}
                    onChange={(e) => setSesStart(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                  />
                </label>
                <label className="text-[11px] text-slate-600">
                  Expected End Date (Optional — adjustable)
                  <input
                    type="date"
                    value={sesEnd}
                    onChange={(e) => setSesEnd(e.target.value)}
                    className="mt-1 w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                  />
                </label>
              </div>
              <button type="submit" className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800">
                Add Session
              </button>
            </form>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-slate-950">Academic Terms</h2>
          <div className="divide-y divide-slate-200 text-sm">
            {dataset.terms.map((t) => (
              <div key={t.id} className="py-3 flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">{t.name}</p>
                  <p className="text-xs text-slate-500">
                    Next term begins: <span className="font-mono">{t.nextTermResumptionDate}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusText status={t.isActive ? 'Active' : t.isClosed ? 'Closed' : 'Inactive'} className="text-xs" />
                  {canManage && !t.isActive && !t.isClosed && (
                    <button
                      type="button"
                      onClick={() => onSetActiveTerm(t.id)}
                      className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50"
                    >
                      Activate
                    </button>
                  )}
                  {canManage && t.isActive && (
                    <button
                      type="button"
                      onClick={() => onCloseTerm(t.id)}
                      className="px-2.5 py-1 text-xs border border-amber-300 text-amber-800 rounded hover:bg-amber-50"
                    >
                      Close
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {canManage && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onAddTerm({
                  id: makeUniqueId('trm'),
                  schoolId: dataset.school.id,
                  sessionId: dataset.school.activeSessionId,
                  name: termName.trim(),
                  startDate: termStart,
                  endDate: termEnd,
                  nextTermResumptionDate: nextResumption,
                  isActive: false,
                  isClosed: false,
                  createdAt: new Date().toISOString(),
                });
              }}
              className="pt-3 border-t border-slate-200 space-y-2"
            >
              <input
                required
                value={termName}
                onChange={(e) => setTermName(e.target.value)}
                placeholder="Term name"
                className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm"
              />
              <div className="grid grid-cols-3 gap-2">
                <input type="date" aria-label="Term start" value={termStart} onChange={(e) => setTermStart(e.target.value)} className="px-2 py-1.5 border border-slate-300 rounded text-xs" />
                <input type="date" aria-label="Term end" value={termEnd} onChange={(e) => setTermEnd(e.target.value)} className="px-2 py-1.5 border border-slate-300 rounded text-xs" />
                <input type="date" aria-label="Next term resumption" value={nextResumption} onChange={(e) => setNextResumption(e.target.value)} className="px-2 py-1.5 border border-slate-300 rounded text-xs" />
              </div>
              <button type="submit" className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800">
                Add Term
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}

export function ClassesAndSubjectsPanel({
  dataset,
  actor,
  canManage,
  isPrincipalOrOwner,
  isClassMaster,
  departmentsArmsNode,
  onSaveClass,
  onSaveClassesBulk,
  onDeleteClass,
  onRevokeAssignment,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  canManage: boolean;
  isPrincipalOrOwner: boolean;
  isClassMaster: boolean;
  departmentsArmsNode?: React.ReactNode;
  onSaveClass: (cls: SchoolClass, previous?: SchoolClass) => void;
  onSaveClassesBulk?: (classes: SchoolClass[]) => void;
  onDeleteClass?: (classId: string, reason: string) => Promise<boolean> | boolean | void;
  onRevokeAssignment?: (assignmentId: string, reason: string) => void;
}) {
  const activeDepartments = useMemo(
    () =>
      [...dataset.departments]
        .filter((d) => d.isActive !== false)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [dataset.departments]
  );

  const activeArms = useMemo(
    () =>
      [...dataset.arms]
        .filter((a) => a.isActive !== false)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [dataset.arms]
  );

  const [clsName, setClsName] = useState('');
  const [clsCode, setClsCode] = useState('');
  const [clsStreamArmsText, setClsStreamArmsText] = useState('');
  const [clsArmId, setClsArmId] = useState(activeArms[0]?.id ?? '');
  const [clsDeptId, setClsDeptId] = useState(activeDepartments[0]?.id ?? '');
  const [clsTrackId, setClsTrackId] = useState('');
  const [clsSearch, setClsSearch] = useState('');
  const [clsDeptFilter, setClsDeptFilter] = useState('all');
  const [clsLevelFilter, setClsLevelFilter] = useState('all');
  const [clsStatusFilter, setClsStatusFilter] = useState<'all' | 'active' | 'inactive' | 'archived'>('all');
  const [showDeptArms, setShowDeptArms] = useState(false);
  const [showBulkClasses, setShowBulkClasses] = useState(false);
  const [bulkClassesText, setBulkClassesText] = useState('');
  const [addArmTarget, setAddArmTarget] = useState<SchoolClass | null>(null);
  const [newArmLabel, setNewArmLabel] = useState('');
  const [archiveTarget, setArchiveTarget] = useState<SchoolClass | null>(null);
  const [archiveStep, setArchiveStep] = useState<1 | 2>(1);
  const [archiveReason, setArchiveReason] = useState('');
  const [archiveConfirmText, setArchiveConfirmText] = useState('');
  const [isArchiving, setIsArchiving] = useState(false);

  const canDeleteClass = (cls: SchoolClass): boolean => {
    if (!onDeleteClass) return false;
    if (canManage || isPrincipalOrOwner) return true;
    return (
      isClassMaster &&
      ((actor.classMasterClassIds ?? []).includes(cls.id) ||
        cls.classMasterUid === actor.uid)
    );
  };
  interface ClassEditDraft {
    name: string;
    code: string;
    classLevel?: string;
    streamArm?: string;
    departmentId: string;
    sectionDepartmentId?: string;
    armId: string;
    classMasterUid: string;
    isActive: boolean;
    savedAt?: string;
  }

  const classDraftKey = (classId: string) =>
    `smartreport:class_draft:${dataset.school.id}:${classId}`;

  const readClassDraft = (classId: string): ClassEditDraft | null => {
    try {
      const raw = globalThis.localStorage?.getItem(classDraftKey(classId));
      if (!raw) return null;
      return JSON.parse(raw) as ClassEditDraft;
    } catch {
      return null;
    }
  };

  const writeClassDraft = (classId: string, draft: ClassEditDraft) => {
    try {
      globalThis.localStorage?.setItem(
        classDraftKey(classId),
        JSON.stringify({ ...draft, savedAt: new Date().toISOString() })
      );
    } catch {
      // Ignore storage errors
    }
  };

  const removeClassDraft = (classId: string) => {
    try {
      globalThis.localStorage?.removeItem(classDraftKey(classId));
    } catch {
      // Ignore storage errors
    }
  };

  const makeDraftFromClass = (cls: SchoolClass): ClassEditDraft => ({
    name: cls.name,
    code: cls.code ?? '',
    classLevel: cls.classLevel ?? cls.name,
    streamArm: cls.streamArm ?? '',
    departmentId: cls.departmentId ?? '',
    sectionDepartmentId: cls.sectionDepartmentId ?? '',
    armId: cls.armId ?? '',
    classMasterUid: cls.classMasterUid ?? '',
    isActive: cls.isActive !== false,
  });

  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [editClassName, setEditClassName] = useState('');
  const [editClassCode, setEditClassCode] = useState('');
  const [editClassLevel, setEditClassLevel] = useState('');
  const [editClassStreamArm, setEditClassStreamArm] = useState('');
  const [editClassDeptId, setEditClassDeptId] = useState('');
  const [editClassTrackId, setEditClassTrackId] = useState('');
  const [editClassArmId, setEditClassArmId] = useState('');
  const [editClassMasterUid, setEditClassMasterUid] = useState('');
  const [editRowStatus, setEditRowStatus] = useState<'idle' | 'dirty' | 'draft' | 'saved'>('idle');
  const [cardDrafts, setCardDrafts] = useState<Record<string, ClassEditDraft>>({});
  const [cardStatus, setCardStatus] = useState<Record<string, 'dirty' | 'draft' | 'saved'>>({});
  const [classDraftVersion, setClassDraftVersion] = useState(0);
  const [formError, setFormError] = useState('');
  const [formFeedback, setFormFeedback] = useState('');
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const bulkClassGuard = useUnsavedGuard(bulkClassesText.trim().length > 0);

  const hasStoredClassDraft = (classId: string) => {
    void classDraftVersion;
    return readClassDraft(classId) !== null;
  };

  const getOtherClassMasterLabel = (memberUid: string, currentClassId: string): string | null => {
    const otherIds = getMemberClassMasterClassIds(dataset.classes, dataset.members, memberUid).filter(
      (id) => id !== currentClassId
    );
    if (otherIds.length === 0) return null;
    const other = dataset.classes.find((c) => c.id === otherIds[0]);
    return other ? formatClassFullLabel(other.name, other.arm, other.departmentCode) : otherIds[0];
  };

  const buildValidatedClassFromDraft = (cls: SchoolClass, draft: ClassEditDraft): SchoolClass | null => {
    const nextLevel = (draft.classLevel ?? '').trim() || draft.name.trim();
    const nextStreamArm = (draft.streamArm ?? '').trim();
    const nextName =
      draft.classLevel !== undefined || draft.streamArm !== undefined
        ? buildClassDisplayName(nextLevel, nextStreamArm)
        : draft.name.trim();
    if (!nextName) {
      setFormError('Class level / name cannot be empty.');
      return null;
    }
    const nextCode = formatCodeUppercase(draft.code);
    const pickedDept = draft.departmentId ? deptById.get(draft.departmentId) : undefined;
    const pickedTrack =
      pickedDept && draft.sectionDepartmentId
        ? pickedDept.tracks?.find((t) => t.id === draft.sectionDepartmentId)
        : undefined;
    const pickedArm = draft.armId ? armById.get(draft.armId) : undefined;
    const armCompat = validateArmSectionCompatibility(
      dataset.departments,
      pickedDept?.id ?? '',
      nextStreamArm
    );
    if (!armCompat.valid) {
      setFormError(armCompat.error ?? 'Selected ARM conflicts with this Section.');
      return null;
    }
    const dupCheck = isDuplicateClass(
      dataset.classes,
      nextName,
      nextCode || undefined,
      pickedDept?.id,
      pickedArm?.id,
      pickedArm?.name,
      cls.id,
      {
        classLevel: nextLevel,
        streamArm: nextStreamArm,
        sectionDepartmentId: pickedTrack?.id,
        allowSameLevelCode: true,
      }
    );
    if (dupCheck.duplicate) {
      setFormError(dupCheck.message ?? 'Duplicate class in this Section and Department.');
      return null;
    }
    if (draft.classMasterUid && draft.classMasterUid !== cls.classMasterUid) {
      const conflictDraftEntry = Object.entries(cardDrafts).find(
        ([otherId, otherDraft]) =>
          otherId !== cls.id && otherDraft.classMasterUid === draft.classMasterUid
      );
      if (conflictDraftEntry) {
        const otherCls = dataset.classes.find((c) => c.id === conflictDraftEntry[0]);
        setFormError(
          `That staff member is already staged as Class Master for ${otherCls?.name ?? conflictDraftEntry[0]}. One teacher cannot hold the Class Master role twice.`
        );
        return null;
      }
      const cmCheck = validateClassMasterAssignment({
        classes: dataset.classes,
        members: dataset.members,
        classId: cls.id,
        teacherUid: draft.classMasterUid,
      });
      if (!cmCheck.allowed) {
        setFormError(cmCheck.reason ?? 'Cannot assign Class Master due to an existing assignment.');
        return null;
      }
    }
    const next: SchoolClass = {
      ...cls,
      name: nextName,
      classLevel: nextLevel,
      arm: pickedArm?.name ?? '',
      level: pickedArm?.name ?? '',
      isActive: draft.isActive,
      updatedAt: new Date().toISOString(),
    };
    if (nextStreamArm) next.streamArm = nextStreamArm;
    else delete next.streamArm;
    if (nextCode) next.code = nextCode;
    else delete next.code;
    if (pickedDept) {
      next.departmentId = pickedDept.id;
      next.departmentCode = pickedDept.code;
    } else {
      delete next.departmentId;
      delete next.departmentCode;
    }
    if (pickedTrack) {
      next.sectionDepartmentId = pickedTrack.id;
      next.sectionDepartmentName = pickedTrack.name;
      next.sectionDepartmentCode = pickedTrack.code;
    } else {
      delete next.sectionDepartmentId;
      delete next.sectionDepartmentName;
      delete next.sectionDepartmentCode;
    }
    if (pickedArm) next.armId = pickedArm.id;
    else delete next.armId;
    if (draft.classMasterUid) next.classMasterUid = draft.classMasterUid;
    else delete next.classMasterUid;
    return next;
  };

  const deptById = useMemo(() => new Map(dataset.departments.map((d) => [d.id, d])), [dataset.departments]);
  const armById = useMemo(() => new Map(dataset.arms.map((a) => [a.id, a])), [dataset.arms]);
  const subjectById = useMemo(() => new Map(dataset.subjects.map((s) => [s.id, s])), [dataset.subjects]);
  const memberByUid = useMemo(() => new Map(dataset.members.map((m) => [m.uid, m])), [dataset.members]);

  const sortedMembers = useMemo(
    () =>
      [...dataset.members]
        .filter((m) => m.status === 'Active' && !m.isCommonStaff)
        .sort((a, b) => a.displayName.trim().localeCompare(b.displayName.trim(), undefined, { sensitivity: 'base' })),
    [dataset.members]
  );

  // Subject Teacher view: strictly active assigned class-subject pairs
  const isPureSubjectTeacher = !canManage && !isPrincipalOrOwner && !isClassMaster;
  const teacherAssignments = useMemo(() => {
    if (!isPureSubjectTeacher) return [];
    const activeMap = new Set(dataset.classes.filter((c) => c.isActive !== false).map((c) => c.id));
    const explicit = dataset.subjectAssignments.filter((a) => a.teacherUid === actor.uid);
    const explicitKeys = new Set(explicit.map((a) => `${a.classId}__${a.subjectId}`));
    const merged: { classId: string; subjectId: string; assignedByName?: string }[] = [];
    for (const a of explicit) {
      if (a.isActive && activeMap.has(a.classId)) {
        merged.push({ classId: a.classId, subjectId: a.subjectId, assignedByName: a.assignedByName });
      }
    }
    for (const leg of actor.assignedSubjectAssignments ?? []) {
      const k = `${leg.classId}__${leg.subjectId}`;
      if (!explicitKeys.has(k) && activeMap.has(leg.classId)) {
        merged.push({ classId: leg.classId, subjectId: leg.subjectId });
      }
    }
    return merged;
  }, [isPureSubjectTeacher, dataset.classes, dataset.subjectAssignments, actor]);

  const visibleClasses = useMemo(() => {
    if (canManage || isPrincipalOrOwner) {
      return [...dataset.classes].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    }
    if (isClassMaster) {
      const assignedIds = new Set(actor.classMasterClassIds ?? []);
      return dataset.classes
        .filter((c) => assignedIds.has(c.id) || c.classMasterUid === actor.uid)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    }
    const clsIds = new Set(teacherAssignments.map((a) => a.classId));
    return dataset.classes.filter((c) => clsIds.has(c.id));
  }, [canManage, isPrincipalOrOwner, isClassMaster, dataset.classes, actor, teacherAssignments]);

  const parsedPreviewArms = useMemo(
    () => parseArmLabels(clsStreamArmsText),
    [clsStreamArmsText]
  );

  const handleCreateClass = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormFeedback('');
    const classLevel = clsName.trim().replace(/\s+/g, ' ');
    const code = clsCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!classLevel) return;

    const pickedDept = deptById.get(clsDeptId);
    const pickedTrack = pickedDept?.tracks?.find((t) => t.id === clsTrackId);
    const pickedArm = armById.get(clsArmId);
    const streamArms = parseArmLabels(clsStreamArmsText);
    const now = new Date().toISOString();

    const targets = streamArms.length > 0 ? streamArms : [''];
    for (const armCheck of targets) {
      const compat = validateArmSectionCompatibility(
        dataset.departments,
        pickedDept?.id ?? '',
        armCheck
      );
      if (!compat.valid) {
        setFormError(compat.error ?? 'Selected ARM conflicts with this Section.');
        return;
      }
    }
    const created: SchoolClass[] = [];
    const runningList = [...dataset.classes];

    for (const streamArm of targets) {
      const displayName = buildClassDisplayName(classLevel, streamArm);
      const dupCheck = isDuplicateClass(
        runningList,
        displayName,
        code || undefined,
        pickedDept?.id,
        pickedArm?.id,
        pickedArm?.name,
        undefined,
        {
          classLevel,
          streamArm,
          sectionDepartmentId: pickedTrack?.id,
          allowSameLevelCode: true,
        }
      );
      if (dupCheck.duplicate) {
        setFormError(dupCheck.message ?? `Cannot create duplicate class "${displayName}".`);
        return;
      }
      const nextCls: SchoolClass = {
        id: makeUniqueId('cls'),
        schoolId: dataset.school.id,
        name: displayName,
        classLevel,
        ...(streamArm ? { streamArm } : {}),
        ...(code ? { code } : {}),
        ...(pickedArm?.id ? { armId: pickedArm.id } : {}),
        arm: pickedArm?.name ?? '',
        level: pickedArm?.name ?? '',
        ...(pickedDept?.id ? { departmentId: pickedDept.id, departmentCode: pickedDept.code } : {}),
        ...(pickedTrack
          ? {
              sectionDepartmentId: pickedTrack.id,
              sectionDepartmentName: pickedTrack.name,
              sectionDepartmentCode: pickedTrack.code,
            }
          : {}),
        subjectIds: [],
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      created.push(nextCls);
      runningList.push(nextCls);
    }

    if (created.length === 1) {
      onSaveClass(created[0]);
      setFormFeedback(
        `Created class "${formatClassHierarchyLabel(created[0], dataset.departments)}".`
      );
    } else if (onSaveClassesBulk) {
      onSaveClassesBulk(created);
      setFormFeedback(
        `Created ${created.length} class arms under ${pickedDept?.name ?? 'General'}${pickedTrack ? ` / ${pickedTrack.name}` : ''} / ${classLevel}${code ? ` (${code})` : ''}.`
      );
    } else {
      created.forEach((c) => onSaveClass(c));
      setFormFeedback(`Created ${created.length} class arms under ${classLevel}.`);
    }
    setClsName('');
    setClsCode('');
    setClsStreamArmsText('');
  };

  const handleConfirmAddArm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addArmTarget) return;
    setFormError('');
    const check = validateAddArmToLevel({
      existingClasses: dataset.classes,
      baseClass: addArmTarget,
      newArmLabel: newArmLabel,
      departments: dataset.departments,
    });
    if (!check.valid || !check.cleanedArm || !check.displayName) {
      setFormError(check.error ?? 'Could not add arm.');
      return;
    }
    const parts = resolveClassParts(addArmTarget, dataset.departments);
    const now = new Date().toISOString();
    const newCls: SchoolClass = {
      id: makeUniqueId('cls'),
      schoolId: dataset.school.id,
      name: check.displayName,
      classLevel: parts.classLevel,
      streamArm: check.cleanedArm,
      ...(parts.code ? { code: parts.code } : {}),
      ...(addArmTarget.armId ? { armId: addArmTarget.armId } : {}),
      arm: addArmTarget.arm ?? '',
      level: addArmTarget.level ?? '',
      ...(addArmTarget.departmentId
        ? { departmentId: addArmTarget.departmentId, departmentCode: addArmTarget.departmentCode }
        : {}),
      ...(addArmTarget.sectionDepartmentId
        ? {
            sectionDepartmentId: addArmTarget.sectionDepartmentId,
            sectionDepartmentName: addArmTarget.sectionDepartmentName,
            sectionDepartmentCode: addArmTarget.sectionDepartmentCode,
          }
        : {}),
      subjectIds: [],
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    onSaveClass(newCls);
    setFormFeedback(`Added arm "${formatClassHierarchyLabel(newCls, dataset.departments)}".`);
    setAddArmTarget(null);
    setNewArmLabel('');
  };

  const availableClassLevels = useMemo(() => {
    const set = new Set<string>();
    for (const c of visibleClasses) {
      if (clsDeptFilter !== 'all' && c.departmentId !== clsDeptFilter) continue;
      const lvl = resolveClassParts(c, dataset.departments).classLevel;
      if (lvl) set.add(lvl);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [visibleClasses, clsDeptFilter, dataset.departments]);

  const filteredVisibleClasses = useMemo(() => {
    const q = clsSearch.trim().toLowerCase();
    return visibleClasses.filter((c) => {
      const archived = Boolean(c.isArchived);
      if (clsStatusFilter === 'archived') {
        if (!archived) return false;
      } else {
        if (archived) return false;
        if (clsStatusFilter === 'active' && c.isActive === false) return false;
        if (clsStatusFilter === 'inactive' && c.isActive !== false) return false;
      }
      if (clsDeptFilter !== 'all' && c.departmentId !== clsDeptFilter) return false;
      const parts = resolveClassParts(c, dataset.departments);
      if (clsLevelFilter !== 'all' && parts.classLevel.toLowerCase() !== clsLevelFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        parts.classLevel.toLowerCase().includes(q) ||
        parts.streamArm.toLowerCase().includes(q) ||
        parts.sectionName.toLowerCase().includes(q) ||
        (c.code ?? '').toLowerCase().includes(q) ||
        (c.arm ?? '').toLowerCase().includes(q) ||
        (c.departmentCode ?? '').toLowerCase().includes(q)
      );
    });
  }, [visibleClasses, clsSearch, clsStatusFilter, clsDeptFilter, clsLevelFilter, dataset.departments]);

  const handleBulkCreateClasses = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setFormFeedback('');
    const lines = bulkClassesText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) {
      setFormError('Enter at least one class line (e.g. "Model One, MDL" or "Model One, MDL, A|B|C").');
      return;
    }
    const pickedDept = deptById.get(clsDeptId);
    const pickedArm = armById.get(clsArmId);
    const now = new Date().toISOString();
    const created: SchoolClass[] = [];
    const runningList = [...dataset.classes];
    let skipped = 0;

    for (const line of lines) {
      const parts = line.split(/[|,;\t]/).map((p) => p.trim()).filter(Boolean);
      const classLevel = parts[0] ?? '';
      const rawCode = parts[1] ? formatCodeUppercase(parts[1]) : '';
      const armList = parts.slice(2).flatMap((seg) => parseArmLabels(seg));
      if (!classLevel) continue;
      const targets = armList.length > 0 ? armList : [''];
      for (const streamArm of targets) {
        const displayName = buildClassDisplayName(classLevel, streamArm);
        const dup = isDuplicateClass(
          runningList,
          displayName,
          rawCode || undefined,
          pickedDept?.id,
          pickedArm?.id,
          pickedArm?.name,
          undefined,
          { classLevel, streamArm, allowSameLevelCode: true }
        );
        if (dup.duplicate) {
          skipped += 1;
          continue;
        }
        const nextCls: SchoolClass = {
          id: makeUniqueId('cls'),
          schoolId: dataset.school.id,
          name: displayName,
          classLevel,
          ...(streamArm ? { streamArm } : {}),
          ...(rawCode ? { code: rawCode } : {}),
          ...(pickedArm?.id ? { armId: pickedArm.id } : {}),
          arm: pickedArm?.name ?? '',
          level: pickedArm?.name ?? '',
          ...(pickedDept?.id ? { departmentId: pickedDept.id, departmentCode: pickedDept.code } : {}),
          subjectIds: [],
          isActive: true,
          createdAt: now,
          updatedAt: now,
        };
        created.push(nextCls);
        runningList.push(nextCls);
      }
    }
    if (!created.length) {
      setFormError(
        'No new classes were added (check for duplicate abbreviations or class/arm names within this Section).'
      );
      return;
    }
    if (onSaveClassesBulk) {
      onSaveClassesBulk(created);
    } else {
      created.forEach((c) => onSaveClass(c));
    }
    setBulkClassesText('');
    setShowBulkClasses(false);
    setFormFeedback(
      `Registered ${created.length} new class record(s)${skipped > 0 ? ` (${skipped} duplicate(s) skipped in this Section)` : ''}.`
    );
  };

  const title = isPureSubjectTeacher
    ? 'My Subjects & Classes'
    : !canManage && isClassMaster
    ? 'My Assigned Class'
    : 'All Classes';

  const subtitle = isPureSubjectTeacher
    ? 'Classes and subjects currently assigned to your account by your Class Master.'
    : !canManage && isClassMaster
    ? 'View your assigned class, approved subjects, and active students. Assign Subject Teachers under Subjects & Subject Teachers.'
    : 'Independently register and manage teaching classes linked to Sections and reusable Arms. Link approved subjects in Class Subject Setup.';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0F2A44]">{title}</h1>
          <p className="text-sm text-slate-600 mt-1">{subtitle}</p>
        </div>
        {canManage && departmentsArmsNode && (
          <button
            type="button"
            onClick={() => setShowDeptArms((v) => !v)}
            className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-[#0F2A44] hover:bg-slate-50"
          >
            {showDeptArms ? 'Hide Sections & Arms' : 'Manage Sections & Arms'}
          </button>
        )}
      </div>

      {canManage && showDeptArms && departmentsArmsNode && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
          {departmentsArmsNode}
        </div>
      )}

      <ActionNotice
        message={formError}
        kind="error"
        duration="6s"
        onDismiss={() => setFormError('')}
      />
      <ActionNotice
        message={formFeedback}
        kind="success"
        duration="4s"
        onDismiss={() => setFormFeedback('')}
      />

      {/* Create Class Form (Principal only) */}
      {canManage && (
        <form
          onSubmit={handleCreateClass}
          className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0F2A44]">Register New Class</h2>
            <button
              type="button"
              onClick={() => setShowBulkClasses((v) => !v)}
              className="text-xs font-semibold text-[#0F2A44] hover:underline"
            >
              {showBulkClasses ? 'Hide Bulk Add' : '+ Register Multiple Classes'}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Section
              </label>
              <select
                aria-label="Class Section"
                value={clsDeptId}
                onChange={(e) => {
                  setClsDeptId(e.target.value);
                  setClsTrackId('');
                }}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">General / Unassigned</option>
                {activeDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Department (optional)
              </label>
              <select
                aria-label="Class Nested Department"
                value={clsTrackId}
                onChange={(e) => setClsTrackId(e.target.value)}
                disabled={(deptById.get(clsDeptId)?.tracks?.length ?? 0) === 0}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white disabled:bg-slate-50 disabled:text-slate-400"
              >
                <option value="">No Department</option>
                {(deptById.get(clsDeptId)?.tracks ?? []).map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.code} — {tr.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Class Level *
              </label>
              <input
                required
                value={clsName}
                onChange={(e) => setClsName(e.target.value)}
                placeholder="e.g. Model One or SAS 1"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Abbreviation (optional)
              </label>
              <input
                value={clsCode}
                onChange={(e) => setClsCode(formatCodeUppercase(e.target.value))}
                placeholder="e.g. MDL or SS1A"
                maxLength={20}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Arms / Streams (optional)
              </label>
              <input
                value={clsStreamArmsText}
                onChange={(e) => {
                  const val = e.target.value;
                  setClsStreamArmsText(val);
                  const parsed = parseArmLabels(val);
                  if (parsed.length === 1) {
                    const res = resolveSectionForArm(activeDepartments, parsed[0]);
                    if (res.uniqueSectionId && res.uniqueSectionId !== clsDeptId) {
                      setClsDeptId(res.uniqueSectionId);
                      setClsTrackId('');
                    }
                  }
                }}
                placeholder="e.g. A, B, C (blank = No ARM)"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full rounded-lg bg-[#0F2A44] text-white px-4 py-2 text-sm font-semibold hover:bg-[#163A5F]"
              >
                {parsedPreviewArms.length > 1
                  ? `Create ${parsedPreviewArms.length} Arms`
                  : 'Create Class'}
              </button>
            </div>
          </div>
          {clsName.trim() && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-[11px] text-slate-700 space-y-1">
              <p className="font-semibold text-[#0F2A44]">
                Preview ({parsedPreviewArms.length > 0 ? parsedPreviewArms.length : 1} class record{parsedPreviewArms.length > 1 ? 's' : ''}):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(parsedPreviewArms.length > 0 ? parsedPreviewArms : ['']).map((a) => {
                  const dept = deptById.get(clsDeptId);
                  const track = dept?.tracks?.find((t) => t.id === clsTrackId);
                  const label = formatClassHierarchyLabel(
                    {
                      name: buildClassDisplayName(clsName, a),
                      classLevel: clsName.trim(),
                      streamArm: a || undefined,
                      code: formatCodeUppercase(clsCode) || undefined,
                      departmentId: dept?.id,
                      departmentCode: dept?.code,
                      sectionDepartmentId: track?.id,
                      sectionDepartmentName: track?.name,
                      sectionDepartmentCode: track?.code,
                      level: '',
                    },
                    dataset.departments
                  );
                  return (
                    <span
                      key={a || '__none__'}
                      className="px-2 py-0.5 rounded bg-white border border-slate-200 font-medium"
                    >
                      {label}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <p>
              The same abbreviation (e.g. <strong>MDL</strong>) can be reused in different Sections (Science, Arts, Arabic). Leave Arms blank if this class has no arms.
            </p>
            {activeArms.length > 0 && (
              <label className="inline-flex items-center gap-1.5">
                <span>Template:</span>
                <select
                  aria-label="Class Arm / Level Template"
                  value={clsArmId}
                  onChange={(e) => setClsArmId(e.target.value)}
                  className="rounded border border-slate-300 px-2 py-0.5 text-[11px] bg-white"
                >
                  <option value="">None</option>
                  {activeArms.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.code})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </form>
      )}

      {canManage && showBulkClasses && (
        <form
          onSubmit={handleBulkCreateClasses}
          className="bg-blue-50/60 border border-blue-200 rounded-xl p-5 space-y-3"
        >
          <div>
            <h3 className="text-sm font-semibold text-[#0F2A44]">Register Multiple Classes</h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Uses the currently selected Section and Arm above. Enter one class per line as <code>Class Name, CODE</code> (e.g. <code>Model One, SCI-M1</code>).
            </p>
          </div>
          <textarea
            rows={4}
            value={bulkClassesText}
            onChange={(e) => setBulkClassesText(e.target.value)}
            placeholder={'Model One, SCI-M1\nModel Two, SCI-M2'}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="rounded-lg bg-[#0F2A44] text-white px-4 py-1.5 text-xs font-semibold hover:bg-[#163A5F]"
            >
              Save All Classes
            </button>
            <button
              type="button"
              onClick={() =>
                bulkClassGuard.requestClose(() => {
                  setBulkClassesText('');
                  setShowBulkClasses(false);
                })
              }
              className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Search & Filters + Summary Table with S/N */}
      {visibleClasses.length > 0 && (canManage || isPrincipalOrOwner) && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#0F2A44]">
              Registered Classes ({filteredVisibleClasses.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={clsSearch}
                onChange={(e) => setClsSearch(e.target.value)}
                placeholder="Search class or code..."
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
              />
              <select
                aria-label="Filter classes by section"
                value={clsDeptFilter}
                onChange={(e) => {
                  setClsDeptFilter(e.target.value);
                  setClsLevelFilter('all');
                }}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="all">All Sections</option>
                {dataset.departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
                ))}
              </select>
              <select
                aria-label="Filter classes by level"
                value={clsLevelFilter}
                onChange={(e) => setClsLevelFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="all">All Class Levels</option>
                {availableClassLevels.map((lvl) => (
                  <option key={lvl} value={lvl}>{lvl}</option>
                ))}
              </select>
              <select
                aria-label="Filter classes by status"
                value={clsStatusFilter}
                onChange={(e) => setClsStatusFilter(e.target.value as 'all' | 'active' | 'inactive' | 'archived')}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="all">Active &amp; Inactive</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="archived">Archived</option>
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left uppercase tracking-wide text-slate-600">
                  <th className="py-2.5 px-3 w-12 text-center">S/N</th>
                  <th className="py-2.5 px-3">Section</th>
                  <th className="py-2.5 px-3">Class Level</th>
                  <th className="py-2.5 px-3">Arm</th>
                  <th className="py-2.5 px-3">Abbreviation</th>
                  <th className="py-2.5 px-3 text-center">Subjects</th>
                  <th className="py-2.5 px-3">Class Master</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredVisibleClasses.map((cls, idx) => {
                  const dept = cls.departmentId ? deptById.get(cls.departmentId) : undefined;
                  const arm = cls.armId ? armById.get(cls.armId) : undefined;
                  const master = cls.classMasterUid ? memberByUid.get(cls.classMasterUid) : undefined;
                  const isEditing = editingClassId === cls.id;
                  const active = cls.isActive !== false;
                  return (
                    <tr key={cls.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 text-center font-mono text-slate-500">{idx + 1}</td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {isEditing ? (
                          <div className="space-y-1">
                            <select
                              aria-label={`Edit section for ${cls.name}`}
                              value={editClassDeptId}
                              onChange={(e) => {
                                setEditClassDeptId(e.target.value);
                                setEditClassTrackId('');
                                setEditRowStatus('dirty');
                              }}
                              className="w-36 rounded border border-slate-300 px-2 py-1 text-xs bg-white"
                            >
                              <option value="">General</option>
                              {dataset.departments.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.code} — {d.name}
                                </option>
                              ))}
                            </select>
                            {(deptById.get(editClassDeptId)?.tracks?.length ?? 0) > 0 && (
                              <select
                                aria-label={`Edit department for ${cls.name}`}
                                value={editClassTrackId}
                                onChange={(e) => {
                                  setEditClassTrackId(e.target.value);
                                  setEditRowStatus('dirty');
                                }}
                                className="w-36 rounded border border-slate-300 px-2 py-1 text-[11px] bg-white"
                              >
                                <option value="">No Department</option>
                                {(deptById.get(editClassDeptId)?.tracks ?? []).map((tr) => (
                                  <option key={tr.id} value={tr.id}>
                                    {tr.code} — {tr.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        ) : (
                          <div>
                            <span>{dept?.name ?? 'General'}</span>
                            {resolveClassParts(cls, dataset.departments).sectionDepartmentName && (
                              <span className="block text-[10px] text-slate-500">
                                {resolveClassParts(cls, dataset.departments).sectionDepartmentName}
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {isEditing ? (
                          <input
                            aria-label={`Edit class level for ${cls.name}`}
                            value={editClassLevel}
                            onChange={(e) => {
                              setEditClassLevel(e.target.value);
                              setEditRowStatus('dirty');
                            }}
                            placeholder="Class Level"
                            className="w-32 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                        ) : (
                          <span>
                            {resolveClassParts(cls, dataset.departments).classLevel}
                            {hasAmbiguousAbbreviation(cls, dataset.classes) && (
                              <span
                                className="ml-1.5 text-[10px] font-normal text-slate-500"
                                title="Same abbreviation used in another Section"
                              >
                                ({dept?.code ?? cls.departmentCode ?? 'GEN'})
                              </span>
                            )}
                            {hasStoredClassDraft(cls.id) && (
                              <span className="ml-2 text-[10px] font-semibold text-amber-700">Draft</span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {isEditing ? (
                          <input
                            aria-label={`Edit arm for ${cls.name}`}
                            value={editClassStreamArm}
                            onChange={(e) => {
                              setEditClassStreamArm(e.target.value);
                              setEditRowStatus('dirty');
                            }}
                            placeholder="Arm (optional)"
                            className="w-24 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                        ) : (
                          resolveClassParts(cls, dataset.departments).streamArm || '—'
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-semibold text-[#0F2A44]">
                        {isEditing ? (
                          <input
                            aria-label={`Edit class code for ${cls.name}`}
                            value={editClassCode}
                            onChange={(e) => {
                              setEditClassCode(formatCodeUppercase(e.target.value));
                              setEditRowStatus('dirty');
                            }}
                            className="w-24 rounded border border-slate-300 px-2 py-1 text-xs font-mono uppercase"
                          />
                        ) : (
                          cls.code || '—'
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono text-slate-700">{cls.subjectIds.length}</td>
                      <td className="py-2.5 px-3 text-slate-700">
                        {isEditing ? (
                          <select
                            aria-label={`Edit Class Master for ${cls.name}`}
                            value={editClassMasterUid}
                            onChange={(e) => {
                              setFormError('');
                              setEditClassMasterUid(e.target.value);
                              setEditRowStatus('dirty');
                            }}
                            className="w-44 rounded border border-slate-300 px-2 py-1 text-xs bg-white"
                          >
                            <option value="">Unassigned</option>
                            {sortedMembers.map((m) => {
                              const otherLabel = getOtherClassMasterLabel(m.uid, cls.id);
                              const blockedByCurrent = Boolean(
                                cls.classMasterUid && cls.classMasterUid !== m.uid && editClassMasterUid !== ''
                              );
                              return (
                                <option
                                  key={m.uid}
                                  value={m.uid}
                                  disabled={Boolean(otherLabel) || (blockedByCurrent && editClassMasterUid === cls.classMasterUid)}
                                >
                                  {m.displayName} ({m.staffId}){otherLabel ? ` — Class Master of ${otherLabel}` : ''}
                                </option>
                              );
                            })}
                          </select>
                        ) : (
                          master?.displayName ?? 'Unassigned'
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-semibold ${
                            cls.isArchived
                              ? 'text-slate-500'
                              : active
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {cls.isArchived ? 'Archived' : active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-2">
                            {editRowStatus === 'saved' && (
                              <span className="text-[10px] font-semibold text-emerald-700">Saved</span>
                            )}
                            {editRowStatus === 'draft' && (
                              <span className="text-[10px] font-semibold text-amber-700">Draft</span>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                writeClassDraft(cls.id, {
                                  name: editClassName,
                                  code: editClassCode,
                                  classLevel: editClassLevel,
                                  streamArm: editClassStreamArm,
                                  departmentId: editClassDeptId,
                                  armId: editClassArmId,
                                  classMasterUid: editClassMasterUid,
                                  isActive: active,
                                });
                                setClassDraftVersion((v) => v + 1);
                                setEditRowStatus('draft');
                                setFormError('');
                                setFormFeedback(`Draft saved for "${editClassLevel.trim() || editClassName.trim() || cls.name}". Click Save to apply, then Close.`);
                              }}
                              className="font-semibold text-amber-800 hover:underline"
                            >
                              Save Draft
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setFormError('');
                                const next = buildValidatedClassFromDraft(cls, {
                                  name: editClassName,
                                  code: editClassCode,
                                  classLevel: editClassLevel,
                                  streamArm: editClassStreamArm,
                                  departmentId: editClassDeptId,
                                  sectionDepartmentId: editClassTrackId,
                                  armId: editClassArmId,
                                  classMasterUid: editClassMasterUid,
                                  isActive: active,
                                });
                                if (!next) return;
                                onSaveClass(next, cls);
                                removeClassDraft(cls.id);
                                setClassDraftVersion((v) => v + 1);
                                setEditRowStatus('saved');
                                setFormFeedback(`Saved class "${formatClassHierarchyLabel(next, dataset.departments)}". Press Close when done.`);
                              }}
                              className="font-semibold text-[#0F2A44] hover:underline"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingClassId(null);
                                setEditRowStatus('idle');
                              }}
                              className="text-slate-600 hover:underline"
                            >
                              Close
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-3">
                            {cls.isArchived ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const restored: SchoolClass = {
                                      ...cls,
                                      isActive: true,
                                      isArchived: false,
                                      updatedAt: new Date().toISOString(),
                                    };
                                    onSaveClass(restored, cls);
                                    setFormFeedback(`Restored class "${cls.name}" to active classes.`);
                                  }}
                                  className="font-semibold text-emerald-700 hover:underline"
                                >
                                  Restore
                                </button>
                                {canDeleteClass(cls) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setArchiveTarget(cls);
                                      setArchiveStep(1);
                                      setArchiveReason('');
                                      setArchiveConfirmText('');
                                      setFormError('');
                                    }}
                                    className="font-semibold text-red-700 hover:underline"
                                  >
                                    Delete
                                  </button>
                                )}
                              </>
                            ) : (
                              <>
                                {canManage && isPrincipalOrOwner && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAddArmTarget(cls);
                                      setNewArmLabel('');
                                      setFormError('');
                                    }}
                                    className="font-semibold text-emerald-700 hover:underline whitespace-nowrap"
                                  >
                                    + Arm
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    const saved = readClassDraft(cls.id);
                                    const parts = resolveClassParts(cls, dataset.departments);
                                    setEditingClassId(cls.id);
                                    setEditClassName(saved?.name ?? cls.name);
                                    setEditClassCode(saved?.code ?? cls.code ?? '');
                                    setEditClassLevel(saved?.classLevel ?? parts.classLevel);
                                    setEditClassStreamArm(saved?.streamArm ?? parts.streamArm);
                                    setEditClassDeptId(saved?.departmentId ?? cls.departmentId ?? '');
                                    setEditClassTrackId(saved?.sectionDepartmentId ?? cls.sectionDepartmentId ?? '');
                                    setEditClassArmId(saved?.armId ?? cls.armId ?? '');
                                    setEditClassMasterUid(saved?.classMasterUid ?? cls.classMasterUid ?? '');
                                    setEditRowStatus(saved ? 'draft' : 'idle');
                                    setFormError('');
                                  }}
                                  className="font-semibold text-[#0F2A44] hover:underline"
                                >
                                  Edit
                                </button>
                                {canManage && isPrincipalOrOwner && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextActive = cls.isActive === false;
                                      const toggled: SchoolClass = {
                                        ...cls,
                                        isActive: nextActive,
                                        updatedAt: new Date().toISOString(),
                                      };
                                      onSaveClass(toggled, cls);
                                      setFormFeedback(
                                        `${formatClassHierarchyLabel(cls, dataset.departments)} marked ${nextActive ? 'Active' : 'Inactive (historical records preserved)'}.`
                                      );
                                    }}
                                    className="font-semibold text-slate-600 hover:underline whitespace-nowrap"
                                  >
                                    {cls.isActive === false ? 'Activate' : 'Deactivate'}
                                  </button>
                                )}
                                {canDeleteClass(cls) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setArchiveTarget(cls);
                                      setArchiveStep(1);
                                      setArchiveReason('');
                                      setArchiveConfirmText('');
                                      setFormError('');
                                    }}
                                    className="font-semibold text-red-700 hover:underline"
                                  >
                                    Delete
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Subject Teacher Assignments Quick View */}
      {isPureSubjectTeacher && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-[#0F2A44] mb-3">Assigned Subjects ({teacherAssignments.length})</h2>
          {teacherAssignments.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              You have no active subject assignments yet. Once your Class Master assigns you to approved subjects, they will appear here and under CA &amp; Exam Entry.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {teacherAssignments.map((a) => {
                const cls = dataset.classes.find((c) => c.id === a.classId);
                const sub = subjectById.get(a.subjectId);
                if (!cls || !sub) return null;
                return (
                  <div key={`${a.classId}__${a.subjectId}`} className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/70">
                    <p className="font-semibold text-[#0F2A44] text-sm">{formatSubjectDisplay(sub.code, sub.name)}</p>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {formatClassFullLabel(cls.name, cls.arm, cls.departmentCode)}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1">
                      {dataset.students.filter((s) => s.classId === cls.id && s.status === 'Active').length} active students
                      {a.assignedByName ? ` · Assigned by ${a.assignedByName}` : ''}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Classes List */}
      <div className="space-y-4">
        {visibleClasses.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            No classes available for your current view.
          </div>
        ) : (
          filteredVisibleClasses.map((cls) => {
            const active = cls.isActive !== false;
            const dept = cls.departmentId ? deptById.get(cls.departmentId) : undefined;
            const arm = cls.armId ? armById.get(cls.armId) : undefined;
            const master = cls.classMasterUid ? memberByUid.get(cls.classMasterUid) : undefined;
            const classAssignments = dataset.subjectAssignments.filter(
              (a) => a.classId === cls.id && a.isActive
            );
            const activeStudents = dataset.students.filter(
              (s) => s.classId === cls.id && s.status === 'Active'
            ).length;

            return (
              <div
                key={cls.id}
                className={`bg-white border rounded-xl p-5 shadow-sm space-y-4 ${
                  active ? 'border-slate-200' : 'border-amber-200 bg-amber-50/30'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      {cls.code && (
                        <span className="font-mono text-xs font-bold text-[#0F2A44] bg-slate-100 px-2 py-0.5 rounded">
                          {cls.code}
                        </span>
                      )}
                      <h3 className="text-base font-bold text-[#0F2A44]">
                        {formatClassHierarchyLabel(cls, dataset.departments)}
                      </h3>
                      <span className={`text-xs font-semibold ${active ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Class Master: <strong className="text-slate-800">{master?.displayName ?? 'Unassigned'}</strong> ·{' '}
                      {cls.subjectIds.length} approved subject(s) · {classAssignments.length} teacher assignment(s) · {activeStudents} active student(s)
                    </p>
                  </div>

                  {canManage && (() => {
                    const staged = cardDrafts[cls.id] ?? readClassDraft(cls.id);
                    const effectiveDraft: ClassEditDraft = staged ?? makeDraftFromClass(cls);
                    const statusTag = cardStatus[cls.id] ?? (readClassDraft(cls.id) ? 'draft' : undefined);
                    const showActionBar = Boolean(staged || statusTag);
                    const updateCardDraft = (patch: Partial<ClassEditDraft>) => {
                      setFormError('');
                      const nextDraft: ClassEditDraft = { ...effectiveDraft, ...patch };
                      setCardDrafts((prev) => ({ ...prev, [cls.id]: nextDraft }));
                      setCardStatus((prev) => ({ ...prev, [cls.id]: 'dirty' }));
                    };

                    return (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Class Arm for ${cls.name}`}
                            value={effectiveDraft.armId}
                            onChange={(e) => updateCardDraft({ armId: e.target.value })}
                            className="px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
                          >
                            <option value="">No Arm</option>
                            {dataset.arms
                              .filter((a) => a.isActive !== false || a.id === cls.armId)
                              .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
                              .map((a) => (
                                <option key={a.id} value={a.id}>{a.name} ({a.code})</option>
                              ))}
                          </select>
                          <select
                            aria-label={`Section for ${cls.name}`}
                            value={effectiveDraft.departmentId}
                            onChange={(e) => updateCardDraft({ departmentId: e.target.value })}
                            className="px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
                          >
                            <option value="">General</option>
                            {dataset.departments.map((d) => (
                              <option key={d.id} value={d.id}>{d.code} — {d.name}</option>
                            ))}
                          </select>
                          <select
                            aria-label={`Class Master for ${cls.name}`}
                            value={effectiveDraft.classMasterUid}
                            onChange={(e) => {
                              const nextUid = e.target.value;
                              if (nextUid && nextUid !== cls.classMasterUid) {
                                const check = validateClassMasterAssignment({
                                  classes: dataset.classes,
                                  members: dataset.members,
                                  classId: cls.id,
                                  teacherUid: nextUid,
                                });
                                if (!check.allowed) {
                                  setFormError(check.reason ?? 'Cannot assign Class Master due to an existing assignment.');
                                  return;
                                }
                              }
                              updateCardDraft({ classMasterUid: nextUid });
                            }}
                            className="px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white font-medium"
                          >
                            <option value="">Unassigned (No Class Master)</option>
                            {sortedMembers.map((m) => {
                              const otherLabel = getOtherClassMasterLabel(m.uid, cls.id);
                              const blockedByCurrent = Boolean(
                                cls.classMasterUid && cls.classMasterUid !== m.uid && effectiveDraft.classMasterUid !== ''
                              );
                              return (
                                <option
                                  key={m.uid}
                                  value={m.uid}
                                  disabled={Boolean(otherLabel) || (blockedByCurrent && effectiveDraft.classMasterUid === cls.classMasterUid)}
                                >
                                  {m.displayName} ({m.staffId}){otherLabel ? ` — Class Master of ${otherLabel}` : ''}
                                </option>
                              );
                            })}
                          </select>
                          <button
                            type="button"
                            onClick={() => updateCardDraft({ isActive: !effectiveDraft.isActive })}
                            className="px-2.5 py-1.5 border border-slate-300 rounded text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {effectiveDraft.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                        {showActionBar && (
                          <div className="flex flex-wrap items-center justify-end gap-2 bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 text-xs">
                            <span className={`font-semibold mr-auto ${
                              statusTag === 'saved' ? 'text-emerald-700' : 'text-amber-800'
                            }`}>
                              {statusTag === 'saved'
                                ? 'Saved — click Close to finish'
                                : statusTag === 'draft'
                                ? 'Draft saved locally'
                                : 'Unsaved changes'}
                            </span>
                            {hasStoredClassDraft(cls.id) && (
                              <button
                                type="button"
                                onClick={() => {
                                  removeClassDraft(cls.id);
                                  setClassDraftVersion((v) => v + 1);
                                  setCardDrafts((prev) => {
                                    const next = { ...prev };
                                    delete next[cls.id];
                                    return next;
                                  });
                                  setCardStatus((prev) => {
                                    const next = { ...prev };
                                    delete next[cls.id];
                                    return next;
                                  });
                                  setFormFeedback(`Discarded draft for "${cls.name}".`);
                                }}
                                className="font-medium text-red-700 hover:underline"
                              >
                                Discard Draft
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                writeClassDraft(cls.id, effectiveDraft);
                                setClassDraftVersion((v) => v + 1);
                                setCardDrafts((prev) => ({ ...prev, [cls.id]: effectiveDraft }));
                                setCardStatus((prev) => ({ ...prev, [cls.id]: 'draft' }));
                                setFormFeedback(`Draft saved for "${cls.name}". Click Save to apply, then Close.`);
                              }}
                              className="px-2.5 py-1 rounded border border-amber-300 bg-amber-50 font-semibold text-amber-900 hover:bg-amber-100"
                            >
                              Save Draft
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setFormError('');
                                const next = buildValidatedClassFromDraft(cls, effectiveDraft);
                                if (!next) return;
                                onSaveClass(next, cls);
                                removeClassDraft(cls.id);
                                setClassDraftVersion((v) => v + 1);
                                setCardDrafts((prev) => ({ ...prev, [cls.id]: makeDraftFromClass(next) }));
                                setCardStatus((prev) => ({ ...prev, [cls.id]: 'saved' }));
                                setFormFeedback(`Saved changes for "${next.name}". Click Close when done.`);
                              }}
                              className="px-2.5 py-1 rounded bg-[#0F2A44] font-semibold text-white hover:bg-blue-900"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setCardDrafts((prev) => {
                                  const next = { ...prev };
                                  delete next[cls.id];
                                  return next;
                                });
                                setCardStatus((prev) => {
                                  const next = { ...prev };
                                  delete next[cls.id];
                                  return next;
                                });
                              }}
                              className="px-2.5 py-1 rounded border border-slate-300 bg-white font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Close
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Principal Oversight: Configured Subjects & Class-Master-Assigned Subject Teachers */}
                <div className="border-t border-slate-100 pt-3">
                  <p className="text-xs font-semibold text-slate-700 mb-2">
                    Approved Subjects &amp; Assigned Subject Teachers (Managed by Class Master)
                  </p>
                  {cls.subjectIds.length === 0 ? (
                    <p className="text-xs text-slate-400 italic">
                      No approved subjects configured yet. Use Sections &amp; Subjects → D. Class Subject Config.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                      {cls.subjectIds.map((subId) => {
                        const sub = subjectById.get(subId);
                        if (!sub) return null;
                        const assigns = classAssignments.filter((a) => a.subjectId === subId);
                        return (
                          <div key={subId} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 space-y-1">
                            <p className="font-semibold text-[#0F2A44]">
                              {formatSubjectDisplay(sub.code, sub.name)}
                            </p>
                            {assigns.length === 0 ? (
                              <p className="text-amber-700">Awaiting Class Master assignment</p>
                            ) : (
                              assigns.map((a) => (
                                <div key={a.id} className="space-y-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-slate-700 font-medium">{a.teacherName}</span>
                                    {canManage && onRevokeAssignment && (
                                      <button
                                        type="button"
                                        onClick={() => setRevokingId(revokingId === a.id ? null : a.id)}
                                        className="text-red-700 hover:underline font-semibold"
                                      >
                                        Revoke
                                      </button>
                                    )}
                                  </div>
                                  {canManage && onRevokeAssignment && revokingId === a.id && (
                                    <div className="flex items-center gap-1 pt-1">
                                      <input
                                        value={revokeReason}
                                        onChange={(e) => setRevokeReason(e.target.value)}
                                        placeholder="Reason for revocation"
                                        className="flex-1 min-w-0 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px]"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onRevokeAssignment(a.id, revokeReason.trim() || 'Principal oversight revocation');
                                          setRevokingId(null);
                                          setRevokeReason('');
                                        }}
                                        className="rounded bg-red-700 text-white px-2 py-0.5 text-[11px] font-semibold"
                                      >
                                        Confirm
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <ConfirmDiscardModal
        open={bulkClassGuard.confirmOpen}
        title="Discard unsaved classes?"
        message="You entered classes that have not been saved yet. Discard them without saving?"
        onConfirmDiscard={bulkClassGuard.handleConfirmDiscard}
        onContinueEditing={bulkClassGuard.handleContinueEditing}
      />

      {addArmTarget && (() => {
        const parts = resolveClassParts(addArmTarget, dataset.departments);
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-arm-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          >
            <form
              onSubmit={handleConfirmAddArm}
              className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl p-6 space-y-4"
            >
              <div>
                <h3 id="add-arm-modal-title" className="text-base font-bold text-[#0F2A44]">
                  Add New Arm to {parts.classLevel}
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Section: <strong>{parts.sectionName}</strong>
                  {parts.code ? (
                    <>
                      {' '}· Abbreviation: <strong className="font-mono">{parts.code}</strong>
                    </>
                  ) : null}
                </p>
              </div>
              <div>
                <label htmlFor="new-arm-label-input" className="block text-xs font-medium text-slate-700 mb-1">
                  Arm / Stream Name *
                </label>
                <input
                  id="new-arm-label-input"
                  required
                  autoFocus
                  value={newArmLabel}
                  onChange={(e) => setNewArmLabel(e.target.value)}
                  placeholder="e.g. C, D, Gold, Blue"
                  maxLength={48}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                {newArmLabel.trim() && (
                  <p className="text-[11px] text-slate-600 mt-1.5">
                    Will create:{' '}
                    <strong>
                      {formatClassHierarchyLabel(
                        {
                          name: buildClassDisplayName(parts.classLevel, newArmLabel),
                          classLevel: parts.classLevel,
                          streamArm: newArmLabel.trim(),
                          code: parts.code || undefined,
                          departmentId: addArmTarget.departmentId,
                          departmentCode: addArmTarget.departmentCode,
                          level: '',
                        },
                        dataset.departments
                      )}
                    </strong>
                  </p>
                )}
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAddArmTarget(null);
                    setNewArmLabel('');
                  }}
                  className="px-4 py-2 text-xs font-semibold border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold bg-[#0F2A44] text-white rounded-lg hover:bg-[#163A5F]"
                >
                  Add Arm
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {archiveTarget && (() => {
        const impact = getHistoricalDependencies(dataset, 'class', archiveTarget.id);
        const master = archiveTarget.classMasterUid
          ? dataset.members.find((m) => m.uid === archiveTarget.classMasterUid)
          : undefined;
        const requiredToken = (archiveTarget.code?.trim() || archiveTarget.name.trim()).toUpperCase();
        const confirmedMatch = archiveConfirmText.trim().toUpperCase() === requiredToken;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="archive-class-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          >
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xl w-full max-w-lg p-6 space-y-4">
              <div>
                <h2 id="archive-class-title" className="text-lg font-bold text-slate-950">
                  {archiveStep === 1
                    ? `Permanently Delete Class: ${archiveTarget.name}`
                    : `Final Confirmation: ${archiveTarget.name}`}
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  {archiveTarget.code ? `Code: ${archiveTarget.code}` : ''}{' '}
                  {archiveTarget.arm ? `· Arm: ${archiveTarget.arm}` : ''}
                  {archiveTarget.departmentCode ? ` · Dept: ${archiveTarget.departmentCode}` : ''}
                </p>
              </div>

              {archiveStep === 1 ? (
                <div className="space-y-3 text-sm text-slate-700">
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900 space-y-1">
                    <p className="font-semibold">This class will be permanently deleted (not archived).</p>
                    <p>
                      Once removed, you can immediately recreate a new class with the same name.
                      {(impact.studentCount > 0 || impact.assessmentCount > 0 || impact.reportCardCount > 0)
                        ? ' Existing student, assessment, and report card records remain stored separately and are not erased automatically.'
                        : ''}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
                    <p className="font-semibold text-slate-900">Impact Summary</p>
                    <ul className="space-y-1 text-slate-700">
                      <li>• Students linked: <strong>{impact.studentCount}</strong></li>
                      <li>• Active subject assignments (deactivated): <strong>{dataset.subjectAssignments.filter((a) => a.classId === archiveTarget.id && a.isActive).length}</strong></li>
                      <li>• Class Master assigned (unlinked): <strong>{master ? `${master.displayName} (${master.staffId})` : 'None'}</strong></li>
                      <li>• Assessment records linked: <strong>{impact.assessmentCount}</strong></li>
                      <li>• Report card snapshots linked: <strong>{impact.reportCardCount}</strong></li>
                      <li>• Timetable references: <strong>{impact.timetableCount ?? 0}</strong></li>
                      <li>• Exam schedules: <strong>{impact.examScheduleCount ?? 0}</strong></li>
                    </ul>
                  </div>
                  <div>
                    <label htmlFor="archive-class-reason" className="block text-xs font-medium text-slate-700 mb-1">
                      Reason (recorded in Audit &amp; History)
                    </label>
                    <input
                      id="archive-class-reason"
                      value={archiveReason}
                      onChange={(e) => setArchiveReason(e.target.value)}
                      placeholder="e.g. Recreating class with updated structure or removed by mistake"
                      className="w-full px-3 py-2 border border-slate-300 rounded text-sm"
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setArchiveTarget(null)}
                      className="px-4 py-2 text-xs font-medium border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => setArchiveStep(2)}
                      className="px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded hover:bg-red-800"
                    >
                      Continue to Final Confirmation
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3 text-sm text-slate-700">
                  <p className="text-xs text-slate-700">
                    Type <strong className="font-mono text-slate-950">{requiredToken}</strong> below to permanently delete <strong>{archiveTarget.name}</strong>. This action cannot be undone, is logged in Audit &amp; History, and allows recreating a class with the same name right away.
                  </p>
                  <input
                    aria-label="Confirm class code or name"
                    value={archiveConfirmText}
                    onChange={(e) => setArchiveConfirmText(e.target.value)}
                    placeholder={`Type ${requiredToken}`}
                    className="w-full px-3 py-2 border border-slate-300 rounded text-sm font-mono uppercase"
                  />
                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={isArchiving}
                      onClick={() => setArchiveTarget(null)}
                      className="px-4 py-2 text-xs font-medium border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isArchiving}
                      onClick={() => setArchiveStep(1)}
                      className="px-4 py-2 text-xs font-medium border border-slate-300 rounded text-slate-700 hover:bg-slate-50"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={!confirmedMatch || isArchiving}
                      onClick={async () => {
                        if (!onDeleteClass) return;
                        setIsArchiving(true);
                        try {
                          const ok = await onDeleteClass(archiveTarget.id, archiveReason);
                          if (ok !== false) {
                            setFormFeedback(`Class "${archiveTarget.name}" was permanently deleted. You can now recreate a class with the same name.`);
                            setArchiveTarget(null);
                          } else {
                            setFormError(`Could not delete class "${archiveTarget.name}". Please ensure you have permission and try again.`);
                          }
                        } finally {
                          setIsArchiving(false);
                        }
                      }}
                      className="px-4 py-2 text-xs font-semibold bg-red-700 text-white rounded hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {isArchiving ? 'Deleting...' : 'Confirm Permanent Delete'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export function AcademicConfigPanel({
  dataset,
  actor,
  canConfigure,
  onSaveAssessmentConfig,
  onSaveGrading,
  onSaveRemarks,
}: {
  dataset: SchoolDataset;
  actor: SchoolMember;
  canConfigure: boolean;
  onSaveAssessmentConfig: (cfg: AssessmentConfig) => void;
  onSaveGrading: (bands: GradeBand[]) => void;
  onSaveRemarks: (bands: RemarkBand[]) => void;
}) {
  const defaultCfg = dataset.assessmentConfigs.find((c) => c.scope === 'school_default') ?? {
    id: 'cfg_default',
    schoolId: dataset.school.id,
    scope: 'school_default' as const,
    maxCa1: 20,
    maxCa2: 20,
    maxExam: 60,
    label: 'Standard 20 / 20 / 60',
    updatedAt: '',
    updatedBy: '',
  };

  const [maxCa1, setMaxCa1] = useState(String(defaultCfg.maxCa1));
  const [maxCa2, setMaxCa2] = useState(String(defaultCfg.maxCa2));
  const [maxExam, setMaxExam] = useState(String(defaultCfg.maxExam));
  const [ovrSubjectId, setOvrSubjectId] = useState('');
  const [ovrCa1, setOvrCa1] = useState('15');
  const [ovrCa2, setOvrCa2] = useState('15');
  const [ovrExam, setOvrExam] = useState('70');

  const savedGradeConfig = dataset.gradingConfigs[0];
  const savedRemarkConfig = dataset.remarkConfigs[0];
  const hasSavedGrades = Boolean(savedGradeConfig?.bands?.length);
  const hasSavedRemarks = Boolean(savedRemarkConfig?.bands?.length);

  const [gradeBands, setGradeBands] = useState<GradeBand[]>(
    hasSavedGrades && savedGradeConfig ? savedGradeConfig.bands : DEFAULT_GRADE_BANDS
  );
  const [remarkBands, setRemarkBands] = useState<RemarkBand[]>(
    hasSavedRemarks && savedRemarkConfig ? savedRemarkConfig.bands : DEFAULT_REMARK_BANDS
  );
  const [gradesDirty, setGradesDirty] = useState(false);
  const [remarksDirty, setRemarksDirty] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  useEffect(() => {
    if (gradesDirty) return;
    setGradeBands(
      savedGradeConfig?.bands?.length ? savedGradeConfig.bands : DEFAULT_GRADE_BANDS
    );
  }, [savedGradeConfig?.id, savedGradeConfig?.updatedAt, savedGradeConfig?.bands, gradesDirty]);

  useEffect(() => {
    if (remarksDirty) return;
    setRemarkBands(
      savedRemarkConfig?.bands?.length ? savedRemarkConfig.bands : DEFAULT_REMARK_BANDS
    );
  }, [savedRemarkConfig?.id, savedRemarkConfig?.updatedAt, savedRemarkConfig?.bands, remarksDirty]);

  const totalCa = (Number(maxCa1) || 0) + (Number(maxCa2) || 0);
  const totalPossible = totalCa + (Number(maxExam) || 0);

  const formatBandRange = (minPct: number, maxPct: number) => {
    if (totalPossible > 0 && totalPossible !== 100) {
      const minMarks = Math.round(((minPct * totalPossible) / 100) * 10) / 10;
      const maxMarks = Math.round(((maxPct * totalPossible) / 100) * 10) / 10;
      return `${minPct}–${maxPct}% (${minMarks}–${maxMarks} / ${totalPossible})`;
    }
    return `${minPct}–${maxPct}%`;
  };

  const scrollToSection = (sectionId: string) => {
    if (typeof document === 'undefined') return;
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const flash = (msg: string) => {
    setError('');
    setSaved(msg);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-950">Academic Configuration</h1>
        <p className="text-sm text-slate-600 mt-1">
          Configure CA 1, CA 2, and Examination marks, grading boundaries, and overall average remarks. Previously approved report cards retain their original snapshots.
        </p>
      </div>

      <ActionNotice
        message={error}
        kind="error"
        duration="6s"
        onDismiss={() => setError('')}
      />
      <ActionNotice
        message={saved}
        kind="success"
        duration="4s"
        onDismiss={() => setSaved('')}
      />

      {/* Assessment Weights */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-950">CA 1, CA 2 &amp; Examination Maximum Marks</h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label htmlFor="cfg-ca1" className="block text-xs font-medium text-slate-700 mb-1">Max CA 1</label>
            <input id="cfg-ca1" type="number" min={1} max={100} disabled={!canConfigure} value={maxCa1} onChange={(e) => setMaxCa1(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded text-sm font-mono" />
          </div>
          <div>
            <label htmlFor="cfg-ca2" className="block text-xs font-medium text-slate-700 mb-1">Max CA 2</label>
            <input id="cfg-ca2" type="number" min={0} max={100} disabled={!canConfigure} value={maxCa2} onChange={(e) => setMaxCa2(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded text-sm font-mono" />
          </div>
          <div>
            <label htmlFor="cfg-exam" className="block text-xs font-medium text-slate-700 mb-1">Max Examination</label>
            <input id="cfg-exam" type="number" min={1} max={200} disabled={!canConfigure} value={maxExam} onChange={(e) => setMaxExam(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded text-sm font-mono" />
          </div>
          {canConfigure && (
            <button
              type="button"
              onClick={() => {
                const c1 = Number(maxCa1);
                const c2 = Number(maxCa2);
                const ex = Number(maxExam);
                if (c1 <= 0 || c2 < 0 || ex <= 0) {
                  setError('Maximum marks must be valid positive numbers.');
                  return;
                }
                onSaveAssessmentConfig({
                  id: 'cfg_default',
                  schoolId: dataset.school.id,
                  scope: 'school_default',
                  maxCa1: c1,
                  maxCa2: c2,
                  maxExam: ex,
                  label: `Default ${c1} / ${c2} / ${ex}`,
                  updatedAt: new Date().toISOString(),
                  updatedBy: actor.displayName,
                });
                flash('Default assessment configuration saved.');
              }}
              className="w-full sm:w-auto py-2 px-4 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800"
            >
              Save Default
            </button>
          )}
        </div>

        <p className="text-xs text-slate-600">
          C.A = <span className="font-mono font-semibold text-slate-900">{totalCa}</span> · Total Possible = <span className="font-mono font-semibold text-slate-900">{totalPossible}</span>
        </p>

        {/* Suggested Remarks Note (Grades & Overall Remarks) */}
        <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-blue-950">
                Suggested Remarks Guide (Grades &amp; Overall Remarks)
              </h3>
              <p className="text-xs text-blue-900/90 mt-0.5">
                Every student&apos;s CA 1 + CA 2 + Exam total ({totalPossible > 0 ? `out of ${totalPossible}` : 'percentage-based'}) is automatically matched to these suggested subject grade remarks and overall report-card remarks.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => scrollToSection('grade-remarks-section')}
                className="px-2.5 py-1 text-[11px] font-medium bg-white text-blue-900 border border-blue-200 rounded hover:bg-blue-100"
              >
                Edit Grade Remarks
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('overall-remarks-section')}
                className="px-2.5 py-1 text-[11px] font-medium bg-white text-blue-900 border border-blue-200 rounded hover:bg-blue-100"
              >
                Edit Overall Remarks
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-800">
              Grade Remarks (A–F) — per subject
              {!hasSavedGrades && (
                <span className="ml-1.5 font-normal text-amber-800">(Suggested defaults — save below to apply school-wide)</span>
              )}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {gradeBands.map((b, idx) => (
                <div
                  key={`guide-grd-${b.label || idx}`}
                  className="bg-white border border-blue-100 rounded px-2.5 py-2 text-xs flex flex-col gap-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold font-mono text-blue-950">Grade {b.label}</span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {formatBandRange(b.minScore, b.maxScore)}
                    </span>
                  </div>
                  <p className="text-slate-700">{b.remark?.trim() || b.description}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 pt-1 border-t border-blue-200/70">
            <p className="text-[11px] font-semibold text-slate-800">
              Overall Remarks — Class Master &amp; Principal (by overall average)
              {!hasSavedRemarks && (
                <span className="ml-1.5 font-normal text-amber-800">(Suggested defaults — save below to apply school-wide)</span>
              )}
            </p>
            <div className="space-y-1.5">
              {remarkBands.map((b, idx) => (
                <div
                  key={`guide-rmk-${idx}`}
                  className="bg-white border border-blue-100 rounded px-2.5 py-2 text-xs grid grid-cols-1 md:grid-cols-12 gap-1.5 md:gap-3"
                >
                  <div className="md:col-span-3 font-mono font-semibold text-blue-950">
                    {b.minAverage}–{b.maxAverage}% avg
                  </div>
                  <div className="md:col-span-4 text-slate-700">
                    <span className="font-semibold text-slate-900">Class Master:</span> {b.teacherRemark}
                  </div>
                  <div className="md:col-span-5 text-slate-700">
                    <span className="font-semibold text-slate-900">Principal:</span> {b.principalRemark}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {canConfigure && (
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <p className="text-xs font-semibold text-slate-700">Optional Subject-Level Override</p>
            <div className="grid grid-cols-3 sm:flex sm:flex-wrap sm:items-end gap-2">
              <select
                value={ovrSubjectId}
                onChange={(e) => setOvrSubjectId(e.target.value)}
                className="col-span-3 sm:w-auto px-3 py-2 sm:py-1.5 border border-slate-300 rounded text-xs bg-white min-w-0"
              >
                <option value="">Select subject...</option>
                {dataset.subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.code} | {s.name}</option>
                ))}
              </select>
              <div>
                <label htmlFor="ovr-ca1" className="block sm:sr-only text-[11px] text-slate-600 mb-0.5">CA 1</label>
                <input id="ovr-ca1" type="number" aria-label="Override CA 1" value={ovrCa1} onChange={(e) => setOvrCa1(e.target.value)} className="w-full sm:w-20 px-2 py-2 sm:py-1.5 border border-slate-300 rounded text-xs font-mono" />
              </div>
              <div>
                <label htmlFor="ovr-ca2" className="block sm:sr-only text-[11px] text-slate-600 mb-0.5">CA 2</label>
                <input id="ovr-ca2" type="number" aria-label="Override CA 2" value={ovrCa2} onChange={(e) => setOvrCa2(e.target.value)} className="w-full sm:w-20 px-2 py-2 sm:py-1.5 border border-slate-300 rounded text-xs font-mono" />
              </div>
              <div>
                <label htmlFor="ovr-exam" className="block sm:sr-only text-[11px] text-slate-600 mb-0.5">Exam</label>
                <input id="ovr-exam" type="number" aria-label="Override Exam" value={ovrExam} onChange={(e) => setOvrExam(e.target.value)} className="w-full sm:w-20 px-2 py-2 sm:py-1.5 border border-slate-300 rounded text-xs font-mono" />
              </div>
              <button
                type="button"
                disabled={!ovrSubjectId}
                onClick={() => {
                  const sub = dataset.subjects.find((s) => s.id === ovrSubjectId);
                  if (!sub) return;
                  onSaveAssessmentConfig({
                    id: `cfg_sub_${sub.id}`,
                    schoolId: dataset.school.id,
                    scope: 'subject_override',
                    subjectId: sub.id,
                    maxCa1: Number(ovrCa1),
                    maxCa2: Number(ovrCa2),
                    maxExam: Number(ovrExam),
                    label: `${sub.code}: ${ovrCa1}/${ovrCa2}/${ovrExam}`,
                    updatedAt: new Date().toISOString(),
                    updatedBy: actor.displayName,
                  });
                  flash(`Saved override for ${sub.name}.`);
                }}
                className="col-span-3 sm:col-span-1 px-3 py-2 sm:py-1.5 text-xs font-medium bg-slate-900 text-white rounded disabled:opacity-40"
              >
                Save Override
              </button>
            </div>
            {dataset.assessmentConfigs.filter((c) => c.scope !== 'school_default').length > 0 && (
              <div className="pt-2 text-xs text-slate-600 space-y-1">
                {dataset.assessmentConfigs
                  .filter((c) => c.scope !== 'school_default')
                  .map((c) => (
                    <p key={c.id} className="font-mono">
                      {c.label} (CA1 {c.maxCa1} + CA2 {c.maxCa2} + Exam {c.maxExam})
                    </p>
                  ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Grading Scale */}
      <section className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-950">Grading Boundaries (0–100)</h2>
            {!hasSavedGrades && (
              <p className="text-xs text-amber-800 mt-0.5">
                Showing suggested defaults — click Validate &amp; Save Grades to apply school-wide.
              </p>
            )}
          </div>
          {canConfigure && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setGradeBands(DEFAULT_GRADE_BANDS.map((b) => ({ ...b })));
                  setGradesDirty(true);
                  flash('Suggested grade boundaries loaded. Click Validate & Save Grades to apply.');
                }}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 bg-white rounded hover:bg-slate-50"
              >
                Load Suggested Defaults
              </button>
              <button
                type="button"
                onClick={() => {
                  const check = validateGradeBands(gradeBands);
                  if (!check.valid) {
                    setError(check.error ?? 'Invalid grading configuration.');
                    return;
                  }
                  onSaveGrading(gradeBands);
                  setGradesDirty(false);
                  flash('Grading boundaries saved.');
                }}
                className="px-3 py-1.5 text-xs font-medium bg-blue-900 text-white rounded hover:bg-blue-800"
              >
                Validate &amp; Save Grades
              </button>
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2 pr-3">Grade</th>
                <th className="py-2 pr-3">Min (%)</th>
                <th className="py-2 pr-3">Max (%)</th>
                <th className="py-2">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {gradeBands.map((b, idx) => (
                <tr key={idx}>
                  <td className="py-2 pr-3">
                    <input disabled={!canConfigure} value={b.label} onChange={(e) => { setGradesDirty(true); setGradeBands((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))); }} className="w-16 px-2 py-1 border border-slate-300 rounded font-mono text-sm" />
                  </td>
                  <td className="py-2 pr-3">
                    <input disabled={!canConfigure} type="number" value={b.minScore} onChange={(e) => { setGradesDirty(true); setGradeBands((prev) => prev.map((x, i) => (i === idx ? { ...x, minScore: Number(e.target.value) } : x))); }} className="w-20 px-2 py-1 border border-slate-300 rounded font-mono text-sm" />
                  </td>
                  <td className="py-2 pr-3">
                    <input disabled={!canConfigure} type="number" value={b.maxScore} onChange={(e) => { setGradesDirty(true); setGradeBands((prev) => prev.map((x, i) => (i === idx ? { ...x, maxScore: Number(e.target.value) } : x))); }} className="w-20 px-2 py-1 border border-slate-300 rounded font-mono text-sm" />
                  </td>
                  <td className="py-2">
                    <input disabled={!canConfigure} value={b.description} onChange={(e) => { setGradesDirty(true); setGradeBands((prev) => prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x))); }} className="w-full min-w-44 px-2 py-1 border border-slate-300 rounded text-sm" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Grade Remarks (A–F) — per subject */}
      <section id="grade-remarks-section" className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 space-y-4 scroll-mt-20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-950">Grade Remarks (A–F)</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Displayed beside every subject&apos;s grade on the report card. Applies school-wide while preserving historical report-card snapshots. Separate from Class Master and Principal overall remarks below.
            </p>
            {!hasSavedGrades && (
              <p className="text-xs text-amber-800 mt-1">
                Showing suggested defaults — click Save Grade Remarks to apply school-wide.
              </p>
            )}
          </div>
          {canConfigure && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setGradeBands((prev) =>
                    prev.length === DEFAULT_GRADE_BANDS.length
                      ? prev.map((b, i) => ({ ...b, remark: DEFAULT_GRADE_BANDS[i].remark }))
                      : DEFAULT_GRADE_BANDS.map((b) => ({ ...b }))
                  );
                  setGradesDirty(true);
                  flash('Suggested grade remarks loaded. Click Save Grade Remarks to apply.');
                }}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 bg-white rounded hover:bg-slate-50"
              >
                Load Suggested Defaults
              </button>
              <button
                type="button"
                onClick={() => {
                  const normalized = gradeBands.map((b) => ({
                    ...b,
                    remark: (b.remark?.trim() || b.description).trim(),
                  }));
                  const check = validateGradeBands(normalized);
                  if (!check.valid) {
                    setError(check.error ?? 'Invalid grading configuration.');
                    return;
                  }
                  setGradeBands(normalized);
                  onSaveGrading(normalized);
                  setGradesDirty(false);
                  flash('Grade remarks (A–F) saved school-wide.');
                }}
                className="px-3 py-1.5 text-xs font-medium bg-blue-900 text-white rounded hover:bg-blue-800"
              >
                Save Grade Remarks
              </button>
            </div>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {gradeBands.map((b, idx) => (
            <div key={b.label || idx} className="border border-slate-200 rounded-md p-3 bg-slate-50/70 space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor={`grd-rmk-${idx}`} className="text-xs font-bold font-mono text-blue-950">
                  Grade {b.label}
                </label>
                <span className="text-[11px] font-mono text-slate-500">
                  {b.minScore}–{b.maxScore}%
                </span>
              </div>
              <input
                id={`grd-rmk-${idx}`}
                disabled={!canConfigure}
                value={b.remark ?? b.description}
                onChange={(e) => {
                  setGradesDirty(true);
                  setGradeBands((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, remark: e.target.value } : x))
                  );
                }}
                placeholder={`Remark for grade ${b.label}`}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
              />
            </div>
          ))}
        </div>
      </section>

      {/* Overall Average Remarks Scale (Class Master & Principal) */}
      <section id="overall-remarks-section" className="bg-white border border-slate-200 rounded-lg p-4 sm:p-5 space-y-4 scroll-mt-20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-950">Overall Remarks (Class Master &amp; Principal)</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              One overall remark each for Class Master and Principal based on the student&apos;s overall average across all subjects.
            </p>
            {!hasSavedRemarks && (
              <p className="text-xs text-amber-800 mt-1">
                Showing suggested defaults — click Validate &amp; Save Remarks to apply school-wide.
              </p>
            )}
          </div>
          {canConfigure && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRemarkBands(DEFAULT_REMARK_BANDS.map((b) => ({ ...b })));
                  setRemarksDirty(true);
                  flash('Suggested overall remarks loaded. Click Validate & Save Remarks to apply.');
                }}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 bg-white rounded hover:bg-slate-50"
              >
                Load Suggested Defaults
              </button>
              <button
                type="button"
                onClick={() => {
                  const check = validateRemarkBands(remarkBands);
                  if (!check.valid) {
                    setError(check.error ?? 'Invalid remark ranges.');
                    return;
                  }
                  onSaveRemarks(remarkBands);
                  setRemarksDirty(false);
                  flash('Remark templates saved.');
                }}
                className="px-3 py-1.5 text-xs font-medium bg-blue-900 text-white rounded hover:bg-blue-800"
              >
                Validate &amp; Save Remarks
              </button>
            </div>
          )}
        </div>
        <div className="space-y-3">
          {remarkBands.map((b, idx) => (
            <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center border-b border-slate-100 pb-3">
              <div className="md:col-span-2 flex items-center gap-1 font-mono text-xs">
                <input disabled={!canConfigure} type="number" value={b.minAverage} onChange={(e) => { setRemarksDirty(true); setRemarkBands((prev) => prev.map((x, i) => (i === idx ? { ...x, minAverage: Number(e.target.value) } : x))); }} className="w-16 md:w-14 px-1.5 py-1.5 md:py-1 border border-slate-300 rounded" />
                <span>–</span>
                <input disabled={!canConfigure} type="number" value={b.maxAverage} onChange={(e) => { setRemarksDirty(true); setRemarkBands((prev) => prev.map((x, i) => (i === idx ? { ...x, maxAverage: Number(e.target.value) } : x))); }} className="w-16 md:w-14 px-1.5 py-1.5 md:py-1 border border-slate-300 rounded" />
                <span className="text-slate-500 md:hidden">% avg</span>
              </div>
              <div className="md:col-span-5">
                <input disabled={!canConfigure} value={b.teacherRemark} onChange={(e) => { setRemarksDirty(true); setRemarkBands((prev) => prev.map((x, i) => (i === idx ? { ...x, teacherRemark: e.target.value } : x))); }} placeholder="Class Master's Remark" className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs" />
              </div>
              <div className="md:col-span-5">
                <input disabled={!canConfigure} value={b.principalRemark} onChange={(e) => { setRemarksDirty(true); setRemarkBands((prev) => prev.map((x, i) => (i === idx ? { ...x, principalRemark: e.target.value } : x))); }} placeholder="Principal's Remark" className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs" />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
