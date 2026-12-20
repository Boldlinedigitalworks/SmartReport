import React, { useState } from 'react';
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
import { DEFAULT_CLASS_ARMS } from '../../utils/defaults';
import {
  isSafeDataImageUrl,
  makeUniqueId,
  readFileAsDataUrl,
  validateImageUpload,
} from '../../utils/security';
import { StatusText } from '../StatusText';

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
  const [principalName, setPrincipalName] = useState(
    dataset.signatures.find((s) => s.isActive)?.principalName || schoolPrincipal?.displayName || ''
  );
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const activeSig = dataset.signatures.find((s) => s.isActive);

  const handleLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateImageUpload(file, 120 * 1024);
    if (!check.valid) {
      setError(check.error ?? 'Invalid logo file.');
      return;
    }
    const dataUrl = await readFileAsDataUrl(file);
    setLogoDataUrl(dataUrl);
  };

  const handleSigFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    const check = validateImageUpload(file, 120 * 1024);
    if (!check.valid) {
      setError(check.error ?? 'Invalid signature file.');
      return;
    }
    const dataUrl = await readFileAsDataUrl(file);
    const nextVersion = dataset.signatures.reduce((max, s) => Math.max(max, s.version), 0) + 1;
    const sig: SignatureVersion = {
      id: makeUniqueId('sig'),
      schoolId: dataset.school.id,
      version: nextVersion,
      principalName: principalName.trim() || 'Principal',
      storageType: 'inline_data_url',
      dataUrl,
      mimeType: file.type,
      byteSize: file.size,
      isActive: true,
      uploadedBy: actor.uid,
      uploadedByName: actor.displayName,
      uploadedAt: new Date().toISOString(),
    };
    onUploadSignature(sig);
    setMessage(`Uploaded Principal signature version ${nextVersion}.`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-950">School Configuration</h1>
        <p className="text-sm text-slate-600 mt-1">
          Configure official details, school nature, crest, and Principal&apos;s versioned signature printed on student report cards.
        </p>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-800">
          {error}
        </div>
      )}
      {message && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-sm text-emerald-900">
          {message}
        </div>
      )}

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
                {logoDataUrl ? 'Replace School Logo' : 'Upload School Logo'} (PNG/JPEG/WebP, max 120 KB)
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
            Upload the official Principal's signature (PNG, JPEG, or WebP, max 120 KB). Previous versions remain archived for historical report cards.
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

        {dataset.signatures.length > 0 && (
          <div className="text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-700">Signature Version History</p>
            {[...dataset.signatures]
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
  canManage,
  onSaveClass,
  onSaveSubject,
  onUpdateConfiguredArms,
}: {
  dataset: SchoolDataset;
  canManage: boolean;
  onSaveClass: (cls: SchoolClass) => void;
  onSaveSubject: (subj: Subject) => void;
  onUpdateConfiguredArms?: (arms: string[]) => void;
}) {
  const configuredArms = dataset.school.configuredArms?.length
    ? dataset.school.configuredArms
    : DEFAULT_CLASS_ARMS;

  const [clsName, setClsName] = useState('');
  const [clsArm, setClsArm] = useState(configuredArms[0] ?? 'SS 2');
  const [clsDeptId, setClsDeptId] = useState(dataset.departments[0]?.id ?? '');
  const [newArmInput, setNewArmInput] = useState('');
  const [subjName, setSubjName] = useState('');
  const [subjCode, setSubjCode] = useState('');
  const [subjDeptId, setSubjDeptId] = useState(dataset.departments[0]?.id ?? '');

  const deptById = new Map(dataset.departments.map((d) => [d.id, d]));

  const toggleSubjectOnClass = (cls: SchoolClass, subjectId: string) => {
    const exists = cls.subjectIds.includes(subjectId);
    const subjectIds = exists
      ? cls.subjectIds.filter((id) => id !== subjectId)
      : [...cls.subjectIds, subjectId];
    onSaveClass({ ...cls, subjectIds });
  };

  const handleAddConfiguredArm = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newArmInput.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!clean || configuredArms.includes(clean)) return;
    onUpdateConfiguredArms?.([...configuredArms, clean]);
    setClsArm(clean);
    setNewArmInput('');
  };

  const handleRemoveConfiguredArm = (arm: string) => {
    if (configuredArms.length <= 1) return;
    onUpdateConfiguredArms?.(configuredArms.filter((a) => a !== arm));
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[#0F2A44]">Classes &amp; Assignments</h1>
        <p className="text-sm text-slate-600 mt-1">
          Enter each class full name (e.g. Model Science), select its configured arm (e.g. SS 2), and link it to a department (e.g. SCI, ART).
        </p>
      </div>

      {/* Principal-configured Arms Bar */}
      {canManage && onUpdateConfiguredArms && (
        <section className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#0F2A44]">Configured Class Arms / Levels</h2>
              <p className="text-xs text-slate-500">
                Manage the arm dropdown choices available when creating or editing classes.
              </p>
            </div>
            <form onSubmit={handleAddConfiguredArm} className="flex items-center gap-2">
              <input
                value={newArmInput}
                onChange={(e) => setNewArmInput(e.target.value)}
                placeholder="Add arm (e.g. SS 3)"
                maxLength={16}
                className="w-40 px-2.5 py-1.5 border border-slate-300 rounded text-xs"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-medium bg-[#0F2A44] text-white rounded hover:bg-[#163A5F]"
              >
                Add Arm
              </button>
            </form>
          </div>
          <div className="flex flex-wrap gap-2">
            {configuredArms.map((arm) => (
              <span
                key={arm}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-slate-50 border border-slate-200 rounded text-slate-800"
              >
                {arm}
                {configuredArms.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove arm ${arm}`}
                    onClick={() => handleRemoveConfiguredArm(arm)}
                    className="text-slate-400 hover:text-red-600"
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#0F2A44]">Classes</h2>
          <div className="space-y-4">
            {dataset.classes.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">No classes created yet.</p>
            ) : (
              dataset.classes.map((cls) => {
                const dept = cls.departmentId ? deptById.get(cls.departmentId) : undefined;
                return (
                  <div key={cls.id} className="border border-slate-200 rounded-md p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-semibold text-[#0F2A44]">
                          {formatClassFullLabel(cls.name, cls.arm, dept?.code ?? cls.departmentCode)}
                        </h3>
                        <p className="text-xs text-slate-500">
                          Arm: {cls.arm || cls.level || '—'} · Department: {dept ? `${dept.code} — ${dept.name}` : cls.departmentCode || 'General'} · {cls.subjectIds.length} subjects ·{' '}
                          {dataset.students.filter((s) => s.classId === cls.id && s.status === 'Active').length} active students
                        </p>
                      </div>
                      {canManage && (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Class Arm for ${cls.name}`}
                            value={cls.arm ?? cls.level ?? ''}
                            onChange={(e) =>
                              onSaveClass({ ...cls, arm: e.target.value, level: e.target.value })
                            }
                            className="px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
                          >
                            {!configuredArms.includes(cls.arm ?? '') && cls.arm && (
                              <option value={cls.arm}>{cls.arm}</option>
                            )}
                            {configuredArms.map((arm) => (
                              <option key={arm} value={arm}>{arm}</option>
                            ))}
                          </select>
                          <select
                            aria-label={`Department for ${cls.name}`}
                            value={cls.departmentId ?? ''}
                            onChange={(e) => {
                              const picked = deptById.get(e.target.value);
                              onSaveClass({
                                ...cls,
                                departmentId: picked?.id,
                                departmentCode: picked?.code,
                              });
                            }}
                            className="px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
                          >
                            <option value="">General</option>
                            {dataset.departments.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.code} — {d.name}
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label={`Class Master for ${cls.name}`}
                            value={cls.classMasterUid ?? ''}
                            onChange={(e) => {
                              const next: SchoolClass = { ...cls };
                              if (e.target.value) {
                                next.classMasterUid = e.target.value;
                              } else {
                                delete next.classMasterUid;
                              }
                              onSaveClass(next);
                            }}
                            className="px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white"
                          >
                            <option value="">Assign Class Master...</option>
                            {[...dataset.members]
                              .sort((a, b) => a.displayName.trim().localeCompare(b.displayName.trim(), undefined, { sensitivity: 'base' }))
                              .map((m) => (
                                <option key={m.uid} value={m.uid}>
                                  {m.displayName} ({m.staffId})
                                </option>
                              ))}
                          </select>
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {dataset.subjects.map((sub) => {
                        const active = cls.subjectIds.includes(sub.id);
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            disabled={!canManage}
                            onClick={() => toggleSubjectOnClass(cls, sub.id)}
                            className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                              active
                                ? 'bg-[#0F2A44] text-white border-[#0F2A44]'
                                : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            {formatSubjectDisplay(sub.code, sub.name)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {canManage && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const pickedDept = deptById.get(clsDeptId);
                onSaveClass({
                  id: makeUniqueId('cls'),
                  schoolId: dataset.school.id,
                  name: clsName.trim(),
                  arm: clsArm,
                  level: clsArm,
                  departmentId: pickedDept?.id,
                  departmentCode: pickedDept?.code,
                  subjectIds: dataset.subjects.map((s) => s.id),
                  createdAt: new Date().toISOString(),
                });
                setClsName('');
              }}
              className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-4 gap-2"
            >
              <input
                required
                value={clsName}
                onChange={(e) => setClsName(e.target.value)}
                placeholder="Full class name (e.g. Model Science)"
                className="sm:col-span-2 px-3 py-2 border border-slate-300 rounded text-sm"
              />
              <select
                aria-label="Class Arm"
                value={clsArm}
                onChange={(e) => setClsArm(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded text-sm bg-white"
              >
                {configuredArms.map((arm) => (
                  <option key={arm} value={arm}>{arm}</option>
                ))}
              </select>
              <select
                aria-label="Class Department"
                value={clsDeptId}
                onChange={(e) => setClsDeptId(e.target.value)}
                className="px-3 py-2 border border-slate-300 rounded text-sm bg-white"
              >
                <option value="">General</option>
                {dataset.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="sm:col-span-4 px-4 py-2 text-sm font-medium bg-[#0F2A44] text-white rounded hover:bg-[#163A5F]"
              >
                Add Class
              </button>
            </form>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <h2 className="text-base font-semibold text-[#0F2A44]">Subject Catalog</h2>
          <div className="divide-y divide-slate-200 text-sm">
            {dataset.subjects.map((sub) => {
              const dept = sub.departmentId ? deptById.get(sub.departmentId) : undefined;
              return (
                <div key={sub.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-xs font-semibold text-[#0F2A44] shrink-0">{sub.code}</span>
                    <span className="text-slate-300 shrink-0" aria-hidden="true">|</span>
                    <span className="font-medium text-slate-900 truncate">{sub.name}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 shrink-0">
                    {dept?.code ?? sub.arm ?? 'GEN'}
                  </span>
                </div>
              );
            })}
          </div>
          {canManage && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const dept = deptById.get(subjDeptId);
                onSaveSubject({
                  id: makeUniqueId('sub'),
                  schoolId: dataset.school.id,
                  name: subjName.trim(),
                  code: subjCode.trim().toUpperCase(),
                  arm: dept?.code ?? '',
                  departmentId: dept?.id,
                  createdAt: new Date().toISOString(),
                });
                setSubjName('');
                setSubjCode('');
              }}
              className="pt-3 border-t border-slate-200 space-y-2"
            >
              <input
                required
                value={subjName}
                onChange={(e) => setSubjName(e.target.value)}
                placeholder="Subject name (e.g. Geography)"
                className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  maxLength={10}
                  value={subjCode}
                  onChange={(e) => setSubjCode(e.target.value.toUpperCase())}
                  placeholder="Code (e.g. GEO)"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded text-sm font-mono"
                />
                <select
                  aria-label="Subject Department"
                  value={subjDeptId}
                  onChange={(e) => setSubjDeptId(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded text-xs bg-white"
                >
                  <option value="">General</option>
                  {dataset.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
              <button type="submit" className="w-full py-1.5 text-sm font-medium bg-[#0F2A44] text-white rounded hover:bg-[#163A5F]">
                Add Subject
              </button>
            </form>
          )}
        </section>
      </div>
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

  const [gradeBands, setGradeBands] = useState<GradeBand[]>(
    dataset.gradingConfigs[0]?.bands ?? []
  );
  const [remarkBands, setRemarkBands] = useState<RemarkBand[]>(
    dataset.remarkConfigs[0]?.bands ?? []
  );
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');

  const flash = (msg: string) => {
    setError('');
    setSaved(msg);
    setTimeout(() => setSaved(''), 3000);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-950">Academic Configuration</h1>
        <p className="text-sm text-slate-600 mt-1">
          Configure CA 1, CA 2, and Examination marks, grading boundaries, and overall average remarks. Previously approved report cards retain their original snapshots.
        </p>
      </div>

      {error && (
        <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-800">
          {error}
        </div>
      )}
      {saved && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded text-sm text-emerald-900">
          {saved}
        </div>
      )}

      {/* Assessment Weights */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-950">CA 1, CA 2 &amp; Examination Maximum Marks</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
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
              className="py-2 px-4 text-sm font-medium bg-blue-900 text-white rounded-md hover:bg-blue-800"
            >
              Save Default
            </button>
          )}
        </div>

        <p className="text-xs text-slate-500">
          C.A = {Number(maxCa1) + Number(maxCa2)} · Total Possible = {Number(maxCa1) + Number(maxCa2) + Number(maxExam)}
        </p>

        {canConfigure && (
          <div className="pt-4 border-t border-slate-200 space-y-2">
            <p className="text-xs font-semibold text-slate-700">Optional Subject-Level Override</p>
            <div className="flex flex-wrap items-end gap-2">
              <select value={ovrSubjectId} onChange={(e) => setOvrSubjectId(e.target.value)} className="px-3 py-1.5 border border-slate-300 rounded text-xs bg-white">
                <option value="">Select subject...</option>
                {dataset.subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.code} | {s.name}</option>
                ))}
              </select>
              <input type="number" aria-label="Override CA 1" value={ovrCa1} onChange={(e) => setOvrCa1(e.target.value)} className="w-20 px-2 py-1.5 border border-slate-300 rounded text-xs font-mono" />
              <input type="number" aria-label="Override CA 2" value={ovrCa2} onChange={(e) => setOvrCa2(e.target.value)} className="w-20 px-2 py-1.5 border border-slate-300 rounded text-xs font-mono" />
              <input type="number" aria-label="Override Exam" value={ovrExam} onChange={(e) => setOvrExam(e.target.value)} className="w-20 px-2 py-1.5 border border-slate-300 rounded text-xs font-mono" />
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
                className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded disabled:opacity-40"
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
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-950">Grading Boundaries (0–100)</h2>
          {canConfigure && (
            <button
              type="button"
              onClick={() => {
                const check = validateGradeBands(gradeBands);
                if (!check.valid) {
                  setError(check.error ?? 'Invalid grading configuration.');
                  return;
                }
                onSaveGrading(gradeBands);
                flash('Grading boundaries saved.');
              }}
              className="px-3 py-1.5 text-xs font-medium bg-blue-900 text-white rounded hover:bg-blue-800"
            >
              Validate &amp; Save Grades
            </button>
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
                    <input disabled={!canConfigure} value={b.label} onChange={(e) => setGradeBands((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))} className="w-16 px-2 py-1 border border-slate-300 rounded font-mono text-sm" />
                  </td>
                  <td className="py-2 pr-3">
                    <input disabled={!canConfigure} type="number" value={b.minScore} onChange={(e) => setGradeBands((prev) => prev.map((x, i) => (i === idx ? { ...x, minScore: Number(e.target.value) } : x)))} className="w-20 px-2 py-1 border border-slate-300 rounded font-mono text-sm" />
                  </td>
                  <td className="py-2 pr-3">
                    <input disabled={!canConfigure} type="number" value={b.maxScore} onChange={(e) => setGradeBands((prev) => prev.map((x, i) => (i === idx ? { ...x, maxScore: Number(e.target.value) } : x)))} className="w-20 px-2 py-1 border border-slate-300 rounded font-mono text-sm" />
                  </td>
                  <td className="py-2">
                    <input disabled={!canConfigure} value={b.description} onChange={(e) => setGradeBands((prev) => prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))} className="w-full min-w-44 px-2 py-1 border border-slate-300 rounded text-sm" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Remarks Scale */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-950">Automatic Teacher &amp; Principal Remarks</h2>
          {canConfigure && (
            <button
              type="button"
              onClick={() => {
                const check = validateRemarkBands(remarkBands);
                if (!check.valid) {
                  setError(check.error ?? 'Invalid remark ranges.');
                  return;
                }
                onSaveRemarks(remarkBands);
                flash('Remark templates saved.');
              }}
              className="px-3 py-1.5 text-xs font-medium bg-blue-900 text-white rounded hover:bg-blue-800"
            >
              Validate &amp; Save Remarks
            </button>
          )}
        </div>
        <div className="space-y-3">
          {remarkBands.map((b, idx) => (
            <div key={idx} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center border-b border-slate-100 pb-3">
              <div className="md:col-span-2 flex items-center gap-1 font-mono text-xs">
                <input disabled={!canConfigure} type="number" value={b.minAverage} onChange={(e) => setRemarkBands((prev) => prev.map((x, i) => (i === idx ? { ...x, minAverage: Number(e.target.value) } : x)))} className="w-14 px-1.5 py-1 border border-slate-300 rounded" />
                <span>–</span>
                <input disabled={!canConfigure} type="number" value={b.maxAverage} onChange={(e) => setRemarkBands((prev) => prev.map((x, i) => (i === idx ? { ...x, maxAverage: Number(e.target.value) } : x)))} className="w-14 px-1.5 py-1 border border-slate-300 rounded" />
              </div>
              <div className="md:col-span-5">
                <input disabled={!canConfigure} value={b.teacherRemark} onChange={(e) => setRemarkBands((prev) => prev.map((x, i) => (i === idx ? { ...x, teacherRemark: e.target.value } : x)))} placeholder="Teacher's Remark" className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs" />
              </div>
              <div className="md:col-span-5">
                <input disabled={!canConfigure} value={b.principalRemark} onChange={(e) => setRemarkBands((prev) => prev.map((x, i) => (i === idx ? { ...x, principalRemark: e.target.value } : x)))} placeholder="Principal's Remark" className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs" />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
