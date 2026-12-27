import React, { useEffect, useState } from 'react';
import {
  Eye,
  Mail,
  MapPin,
  Minus,
  Phone,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { SystemOwnerProfile } from '../../types/smartreport';
import { isSafeDataImageUrl } from '../../utils/security';
import {
  buildWhatsAppSupportUrl,
  DEFAULT_OWNER_PHOTO_SIZE_PX,
  getOwnerPhotoPreset,
  MAX_OWNER_PHOTO_SIZE_PX,
  MIN_OWNER_PHOTO_SIZE_PX,
  OWNER_PHOTO_SIZE_PRESETS,
  snapOwnerPhotoSize,
  stepOwnerPhotoSize,
} from '../../utils/ownerContact';
import { ActionNotice } from '../ActionNotice';

export const DEFAULT_OWNER_PROFILE: SystemOwnerProfile = {
  photoSizePx: DEFAULT_OWNER_PHOTO_SIZE_PX,
  fullName: 'SmartReport Founder',
  title: 'Founder & System Administrator',
  bio: '',
  founderMessage: '',
  vision: '',
  mission: '',
  email: '',
  phone: '',
  location: '',
  showSection: false,
  showPhoto: true,
  showBio: true,
  showFounderMessage: true,
  showVisionMission: true,
  showContact: false,
  updatedAt: '',
  updatedBy: '',
};

async function compressOwnerPhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please upload a PNG, JPG, or WebP image file.');
  }
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('Profile photo must be 2 MB or smaller.');
  }
  const reader = new FileReader();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  // Resize softly so Firestore document stays well under 1 MiB
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image file.'));
    el.src = dataUrl;
  });
  const maxDim = 640;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/webp', 0.85);
}

export function OwnerProfilePublicCard({ profile }: { profile: SystemOwnerProfile }) {
  if (!profile.showSection) return null;
  const hasPhoto = profile.showPhoto && isSafeDataImageUrl(profile.photoDataUrl);
  const hasBio = profile.showBio && Boolean(profile.bio.trim());
  const hasMsg = profile.showFounderMessage && Boolean(profile.founderMessage.trim());
  const hasVM = profile.showVisionMission && Boolean(profile.vision.trim() || profile.mission.trim());
  const hasContact =
    profile.showContact && Boolean(profile.email?.trim() || profile.phone?.trim() || profile.location?.trim());
  const photoPreset = getOwnerPhotoPreset(profile.photoSizePx);
  const phoneWaUrl = buildWhatsAppSupportUrl(
    profile.phone,
    'Hello, I am reaching out from the SmartReport home page.'
  );
  const contactCardCount =
    (profile.email?.trim() ? 1 : 0) +
    (profile.phone?.trim() ? 1 : 0) +
    (profile.location?.trim() ? 1 : 0);
  const contactGridClass =
    contactCardCount === 1
      ? 'grid-cols-1'
      : contactCardCount === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : 'grid-cols-1 sm:grid-cols-3';

  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-6">
        <div className="space-y-4">
          <div className="flex flex-row items-center gap-4 sm:gap-6">
            {hasPhoto && (
              <img
                src={profile.photoDataUrl}
                alt={profile.fullName}
                className={`${photoPreset.publicClass} max-w-[112px] max-h-[112px] sm:max-w-none sm:max-h-none rounded-2xl object-cover object-top shrink-0 border-2 border-slate-200 shadow-sm transition-all duration-200`}
              />
            )}
            <div className="text-left space-y-1.5 flex-1 min-w-0">
              <h2 className="text-lg sm:text-2xl font-bold text-[#0F2A44] leading-snug break-words">
                {profile.fullName}
              </h2>
              {profile.title && (
                <p className="text-xs sm:text-sm font-semibold text-blue-900 leading-snug break-words">
                  {profile.title}
                </p>
              )}
            </div>
          </div>
          {hasBio && (
            <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line text-justify">
              {profile.bio}
            </p>
          )}
        </div>

        {hasMsg && (
          <blockquote className="border-l-4 border-[#0F2A44] bg-slate-50 rounded-r-xl p-4 sm:p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-[#0F2A44] mb-1">
              Founder&apos;s Message
            </p>
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line italic text-justify">
              &ldquo;{profile.founderMessage}&rdquo;
            </p>
          </blockquote>
        )}

        {hasVM && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {profile.vision.trim() && (
              <div className="border border-slate-200 rounded-xl p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F2A44]">Vision</h3>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed whitespace-pre-line text-justify">
                  {profile.vision}
                </p>
              </div>
            )}
            {profile.mission.trim() && (
              <div className="border border-slate-200 rounded-xl p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F2A44]">Mission</h3>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed whitespace-pre-line text-justify">
                  {profile.mission}
                </p>
              </div>
            )}
          </div>
        )}

        {hasContact && (
          <div className={`pt-5 border-t border-slate-100 grid ${contactGridClass} gap-3`}>
            {profile.email?.trim() && (
              <a
                href={`mailto:${profile.email.trim()}`}
                className="group flex items-start gap-3 p-4 rounded-xl border border-blue-100 bg-gradient-to-br from-blue-50/80 to-slate-50 hover:border-blue-300 hover:shadow-sm transition-all"
              >
                <span className="w-10 h-10 rounded-lg bg-[#0F2A44] text-white flex items-center justify-center shrink-0 group-hover:bg-[#163A5F] transition-colors">
                  <Mail className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-blue-900">
                    Email
                  </p>
                  <p className="text-sm font-semibold text-slate-900 break-all mt-0.5">
                    {profile.email.trim()}
                  </p>
                </div>
              </a>
            )}
            {profile.phone?.trim() && (
              <a
                href={phoneWaUrl ?? `tel:${profile.phone.trim().replace(/\s+/g, '')}`}
                target={phoneWaUrl ? '_blank' : undefined}
                rel={phoneWaUrl ? 'noopener noreferrer' : undefined}
                className="group flex items-start gap-3 p-4 rounded-xl border border-emerald-100 bg-gradient-to-br from-emerald-50/80 to-slate-50 hover:border-emerald-300 hover:shadow-sm transition-all"
              >
                <span className="w-10 h-10 rounded-lg bg-emerald-700 text-white flex items-center justify-center shrink-0 group-hover:bg-emerald-800 transition-colors">
                  <Phone className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900">
                    {phoneWaUrl ? 'WhatsApp' : 'Phone Number'}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 break-words mt-0.5">
                    {phoneWaUrl ? 'Chat on WhatsApp' : profile.phone.trim()}
                  </p>
                  {phoneWaUrl && (
                    <p className="text-[11px] font-medium text-emerald-700 mt-0.5">
                      Tap to open WhatsApp directly
                    </p>
                  )}
                </div>
              </a>
            )}
            {profile.location?.trim() && (
              <div className="flex items-start gap-3 p-4 rounded-xl border border-amber-100 bg-gradient-to-br from-amber-50/70 to-slate-50">
                <span className="w-10 h-10 rounded-lg bg-amber-700 text-white flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-amber-900">
                    Location
                  </p>
                  <p className="text-sm font-semibold text-slate-900 break-words mt-0.5">
                    {profile.location.trim()}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

export function OwnerProfilePanel({
  savedProfile,
  actorName,
  onSaveProfile,
}: {
  savedProfile: SystemOwnerProfile;
  actorName: string;
  onSaveProfile: (next: SystemOwnerProfile) => Promise<void>;
}) {
  const [draft, setDraft] = useState<SystemOwnerProfile>(savedProfile);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setDraft(savedProfile);
  }, [savedProfile]);

  const isDirty = JSON.stringify(draft) !== JSON.stringify(savedProfile);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErr('');
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressOwnerPhoto(file);
      setDraft((prev) => ({ ...prev, photoDataUrl: compressed }));
      setMsg('Photo ready. Click Save Changes to publish.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to process photo.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    const trimmedName = draft.fullName.trim();
    const trimmedTitle = draft.title.trim();
    const trimmedBio = draft.bio.trim();
    const trimmedMsg = draft.founderMessage.trim();
    const trimmedVision = draft.vision.trim();
    const trimmedMission = draft.mission.trim();
    const trimmedEmail = draft.email?.trim() || '';
    const trimmedPhone = draft.phone?.trim() || '';
    const trimmedLocation = draft.location?.trim() || '';
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setErr('Full name must be between 2 and 120 characters.');
      return;
    }
    if (trimmedTitle.length > 140) {
      setErr('Professional title must be 140 characters or fewer.');
      return;
    }
    if (trimmedBio.length > 1500) {
      setErr('Biography must be 1,500 characters or fewer.');
      return;
    }
    if (trimmedMsg.length > 2000) {
      setErr("Founder's message must be 2,000 characters or fewer.");
      return;
    }
    if (trimmedVision.length > 1000 || trimmedMission.length > 1000) {
      setErr('Vision and Mission must each be 1,000 characters or fewer.');
      return;
    }
    if (trimmedEmail.length > 160 || trimmedPhone.length > 40 || trimmedLocation.length > 160) {
      setErr('Contact details exceed the allowed length. Please shorten them and try again.');
      return;
    }
    if (draft.photoDataUrl && draft.photoDataUrl.length > 700000) {
      setErr('Profile photo is too large after compression. Please choose a smaller image.');
      return;
    }
    setSaving(true);
    try {
      const payload: SystemOwnerProfile = {
        ...draft,
        photoSizePx: snapOwnerPhotoSize(draft.photoSizePx),
        fullName: trimmedName,
        title: trimmedTitle,
        bio: trimmedBio,
        founderMessage: trimmedMsg,
        vision: trimmedVision,
        mission: trimmedMission,
        email: trimmedEmail,
        phone: trimmedPhone,
        location: trimmedLocation,
        updatedAt: new Date().toISOString(),
        updatedBy: actorName.slice(0, 160),
      };
      await onSaveProfile(payload);
      setMsg('System Owner profile saved and updated on the public Home Page.');
    } catch (error) {
      const raw = error instanceof Error ? error.message.toLowerCase() : '';
      if (raw.includes('permission') || raw.includes('insufficient')) {
        setErr(
          'Your account does not currently have permission to save the System Owner profile. Please sign in with your verified owner email and try again.'
        );
      } else {
        setErr('Failed to save profile right now. Your edits remain in this form.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#0F2A44]">My Profile &amp; Public Home Page</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Unsaved edits are never published publicly until you click Save Changes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPreviewOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
        >
          {previewOpen ? <X className="w-3.5 h-3.5" aria-hidden="true" /> : <Eye className="w-3.5 h-3.5" aria-hidden="true" />}
          {previewOpen ? 'Hide Preview' : 'Preview Home Page Section'}
        </button>
      </div>

      <ActionNotice message={err} kind="error" duration="6s" onDismiss={() => setErr('')} />
      <ActionNotice message={msg} kind="success" duration="4s" onDismiss={() => setMsg('')} />

      {previewOpen && (
        <div className="border-2 border-dashed border-blue-300 bg-slate-50 rounded-2xl p-2">
          <p className="text-center text-[11px] font-semibold uppercase tracking-wider text-blue-900 pt-2">
            Draft Preview {draft.showSection ? '(Visible on Home Page)' : '(Currently Hidden — Toggle "Show Profile Section" below)'}
          </p>
          <OwnerProfilePublicCard profile={{ ...draft, showSection: true }} />
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        {/* Photo Section */}
        {(() => {
          const currentSize = snapOwnerPhotoSize(draft.photoSizePx);
          const currentPreset = getOwnerPhotoPreset(currentSize);
          return (
            <div className="flex flex-col sm:flex-row sm:items-center gap-5 pb-5 border-b border-slate-100">
              {isSafeDataImageUrl(draft.photoDataUrl) ? (
                <img
                  src={draft.photoDataUrl}
                  alt="System Owner preview"
                  className={`${currentPreset.previewClass} rounded-xl object-cover object-top border border-slate-200 shrink-0 transition-all duration-200`}
                />
              ) : (
                <div className={`${currentPreset.previewClass} rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-xs text-slate-500 shrink-0 transition-all duration-200`}>
                  No Photo
                </div>
              )}
              <div className="space-y-3 flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-[#0F2A44] text-white hover:bg-[#163A5F] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    {draft.photoDataUrl ? 'Replace Photo' : 'Upload Photo'}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handlePhotoUpload(e)}
                      className="hidden"
                    />
                  </label>
                  {draft.photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => setDraft((prev) => ({ ...prev, photoDataUrl: '' }))}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-red-300 text-red-700 hover:bg-red-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Remove
                    </button>
                  )}
                </div>

                {/* Passport Size Adjuster */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      Passport Display Size:
                    </span>
                    <span className="text-xs font-mono font-semibold text-[#0F2A44]">
                      {currentPreset.label} ({currentSize}px)
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={currentSize <= MIN_OWNER_PHOTO_SIZE_PX}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          photoSizePx: stepOwnerPhotoSize(prev.photoSizePx, -1),
                        }))
                      }
                      aria-label="Decrease passport photo size"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    {OWNER_PHOTO_SIZE_PRESETS.map((preset) => {
                      const active = currentSize === preset.px;
                      return (
                        <button
                          key={preset.px}
                          type="button"
                          onClick={() => setDraft((prev) => ({ ...prev, photoSizePx: preset.px }))}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                            active
                              ? 'bg-[#0F2A44] text-white border-[#0F2A44]'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      disabled={currentSize >= MAX_OWNER_PHOTO_SIZE_PX}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          photoSizePx: stepOwnerPhotoSize(prev.photoSizePx, 1),
                        }))
                      }
                      aria-label="Increase passport photo size"
                      className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  PNG, JPG, or WebP (max 2 MB, automatically compressed). The selected size is applied on the public Home Page.
                </p>
              </div>
            </div>
          );
        })()}

        {/* Core Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
            <input
              required
              value={draft.fullName}
              onChange={(e) => setDraft((p) => ({ ...p, fullName: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Professional Title</label>
            <input
              value={draft.title}
              onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))}
              placeholder="Founder & System Administrator"
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Biography</label>
          <textarea
            rows={3}
            value={draft.bio}
            onChange={(e) => setDraft((p) => ({ ...p, bio: e.target.value }))}
            placeholder="Brief professional background..."
            className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Founder&apos;s Message</label>
          <textarea
            rows={3}
            value={draft.founderMessage}
            onChange={(e) => setDraft((p) => ({ ...p, founderMessage: e.target.value }))}
            placeholder="Share a message with schools and educators..."
            className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Vision</label>
            <textarea
              rows={2}
              value={draft.vision}
              onChange={(e) => setDraft((p) => ({ ...p, vision: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Mission</label>
            <textarea
              rows={2}
              value={draft.mission}
              onChange={(e) => setDraft((p) => ({ ...p, mission: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
        </div>

        {/* Optional Contact */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Contact Email (optional)</label>
            <input
              type="email"
              value={draft.email ?? ''}
              onChange={(e) => setDraft((p) => ({ ...p, email: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Phone (optional)</label>
            <input
              value={draft.phone ?? ''}
              onChange={(e) => setDraft((p) => ({ ...p, phone: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Location (optional)</label>
            <input
              value={draft.location ?? ''}
              onChange={(e) => setDraft((p) => ({ ...p, location: e.target.value }))}
              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
            />
          </div>
        </div>

        {/* Visibility Toggles */}
        <div className="pt-4 border-t border-slate-100 space-y-3">
          <h3 className="text-sm font-semibold text-[#0F2A44]">Public Home Page Visibility</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {(
              [
                ['showSection', 'Show Profile Section on Home Page'],
                ['showPhoto', 'Show Profile Photo'],
                ['showBio', 'Show Biography'],
                ['showFounderMessage', "Show Founder's Message"],
                ['showVisionMission', 'Show Vision & Mission'],
                ['showContact', 'Show Contact Information'],
              ] as Array<[keyof SystemOwnerProfile, string]>
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 p-2.5 rounded-md border border-slate-200 cursor-pointer hover:bg-slate-50">
                <input
                  type="checkbox"
                  checked={Boolean(draft[key])}
                  onChange={(e) => setDraft((p) => ({ ...p, [key]: e.target.checked }))}
                  className="w-4 h-4 accent-[#0F2A44]"
                />
                <span className="font-medium text-slate-800">{label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={() => {
              setDraft(savedProfile);
              setMsg('Unsaved changes discarded.');
            }}
            className="px-4 py-2 text-sm font-medium border border-slate-300 rounded-md bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-md bg-[#0F2A44] text-white hover:bg-[#163A5F] disabled:opacity-50"
          >
            <Save className="w-4 h-4" aria-hidden="true" />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
