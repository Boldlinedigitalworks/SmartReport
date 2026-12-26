import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Mail,
  MessageCircle,
  QrCode,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  PlatformSettings,
  StaffInvitationPublicRecord,
  SystemOwnerProfile,
} from '../types/smartreport';
import { OFFICIAL_FIVE_ROLES } from '../utils/permissions';
import { isSafeDataImageUrl } from '../utils/security';
import {
  buildWhatsAppSupportUrl,
  DIRECT_MESSAGE_MAX_BODY,
  DIRECT_MESSAGE_MAX_CONTACT,
  DIRECT_MESSAGE_MAX_NAME,
  validateDirectMessageInput,
} from '../utils/ownerContact';
import { ActionNotice } from './ActionNotice';
import { MaintenanceNotice } from './StatusText';
import { PasswordInput } from './PasswordInput';
import { PWAInstallButton } from './PWAInstallButton';
import { validateNewPassword } from '../utils/userMessages';
import { OwnerProfilePublicCard } from './owner/OwnerProfilePanel';

export type LoginPortal = 'login' | 'register' | 'activate';

export function AuthLandingView({
  platformSettings,
  ownerProfile,
  inviteTokenFromUrl,
  authError,
  authLoading,
  signedInEmail,
  onSignOutUnlinked,
  onGoogleSignIn,
  onIdentifierSignIn,
  onSubmitRegistrationRequest,
  onLookupInvitation,
  onActivateInvite,
  onActivateInviteWithGoogle,
  onSendDirectMessage,
}: {
  platformSettings: PlatformSettings;
  ownerProfile?: SystemOwnerProfile;
  inviteTokenFromUrl: string;
  authError: string;
  authLoading: boolean;
  signedInEmail?: string;
  onSignOutUnlinked?: () => void;
  onGoogleSignIn: () => void;
  onIdentifierSignIn: (identifier: string, password: string) => void;
  onSubmitRegistrationRequest: (payload: {
    schoolName: string;
    schoolCode: string;
    address: string;
    contactPhone: string;
    contactEmail: string;
    motto: string;
    applicantName: string;
    applicantPhone: string;
    applicantEmail: string;
    principalName: string;
    principalPhone: string;
    principalEmail: string;
  }) => Promise<string | null>;
  onLookupInvitation: (
    tokenOrCode: string,
    mode: 'token' | 'code'
  ) => Promise<{ record: StaffInvitationPublicRecord | null; error?: string }>;
  onActivateInvite: (payload: {
    record: StaffInvitationPublicRecord;
    password: string;
    phone: string;
    optionalEmail: string;
  }) => Promise<string | null>;
  onActivateInviteWithGoogle: (payload: {
    record: StaffInvitationPublicRecord;
    phone: string;
    optionalEmail: string;
  }) => Promise<string | null>;
  onSendDirectMessage?: (payload: {
    senderName: string;
    senderContact: string;
    message: string;
  }) => Promise<void>;
}) {
  const [portal, setPortal] = useState<LoginPortal>(
    inviteTokenFromUrl ? 'activate' : 'login'
  );

  // Central login fields (Staff ID or Email — no role selector)
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');

  // School Registration Request fields
  const [schoolName, setSchoolName] = useState('');
  const [schoolCode, setSchoolCode] = useState('');
  const [schoolAddress, setSchoolAddress] = useState('');
  const [schoolPhone, setSchoolPhone] = useState('');
  const [schoolEmail, setSchoolEmail] = useState('');
  const [schoolMotto, setSchoolMotto] = useState('');
  const [applicantName, setApplicantName] = useState('');
  const [applicantPhone, setApplicantPhone] = useState('');
  const [applicantEmail, setApplicantEmail] = useState('');
  const [principalName, setPrincipalName] = useState('');
  const [principalPhone, setPrincipalPhone] = useState('');
  const [principalEmail, setPrincipalEmail] = useState('');
  const [regError, setRegError] = useState('');
  const [regSuccess, setRegSuccess] = useState('');
  const [regSubmitting, setRegSubmitting] = useState(false);

  // Direct Message to System Owner state
  const [dmName, setDmName] = useState('');
  const [dmContact, setDmContact] = useState('');
  const [dmBody, setDmBody] = useState('');
  const [dmSending, setDmSending] = useState(false);
  const [dmError, setDmError] = useState('');
  const [dmSuccess, setDmSuccess] = useState('');

  // Staff Activation fields (QR Token or short Activation Code)
  const [lookupMode, setLookupMode] = useState<'token' | 'code'>(
    inviteTokenFromUrl ? 'token' : 'code'
  );
  const [tokenOrCode, setTokenOrCode] = useState(inviteTokenFromUrl);
  const [lookingUp, setLookingUp] = useState(false);
  const [inviteRecord, setInviteRecord] =
    useState<StaffInvitationPublicRecord | null>(null);
  const [inviteError, setInviteError] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [invitePasswordConfirm, setInvitePasswordConfirm] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [activating, setActivating] = useState(false);

  // Footer legal modals
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null);

  const loginMaintenance = platformSettings.maintenanceModules.school_login;
  const regMaintenance = platformSettings.maintenanceModules.school_registration;
  const activationMaintenance =
    platformSettings.maintenanceModules.staff_activation;

  // Automatically look up QR invite token when opened via invitation link
  useEffect(() => {
    if (!inviteTokenFromUrl) return;
    let cancelled = false;
    setLookingUp(true);
    setInviteError('');
    onLookupInvitation(inviteTokenFromUrl, 'token')
      .then((res) => {
        if (cancelled) return;
        if (res.record) {
          setInviteRecord(res.record);
        } else {
          setInviteError(
            res.error || 'Invitation token was not found or is no longer active.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLookingUp(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inviteTokenFromUrl, onLookupInvitation]);

  const jumpToPortal = (target: LoginPortal) => {
    setPortal(target);
    const el = document.getElementById('access-portal');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError('');
    setInviteRecord(null);
    if (!tokenOrCode.trim()) {
      setInviteError(
        lookupMode === 'code'
          ? 'Enter the activation code issued by your Principal.'
          : 'Paste the invitation token from your QR link.'
      );
      return;
    }
    setLookingUp(true);
    try {
      const res = await onLookupInvitation(tokenOrCode.trim(), lookupMode);
      if (res.record) {
        setInviteRecord(res.record);
      } else {
        setInviteError(
          res.error ||
            'No active staff invitation matched that code or token. Confirm it with your Principal.'
        );
      }
    } finally {
      setLookingUp(false);
    }
  };

  const handleActivateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError('');
    if (!inviteRecord) return;
    const pwCheck = validateNewPassword(invitePassword, invitePasswordConfirm);
    if (!pwCheck.valid) {
      setInviteError(pwCheck.error || 'Please choose a stronger password.');
      return;
    }
    setActivating(true);
    try {
      const err = await onActivateInvite({
        record: inviteRecord,
        password: invitePassword,
        phone: invitePhone.trim(),
        optionalEmail: inviteEmail.trim(),
      });
      if (err) setInviteError(err);
    } finally {
      setActivating(false);
    }
  };

  const handleActivateWithGoogle = async () => {
    setInviteError('');
    if (!inviteRecord) return;
    setActivating(true);
    try {
      const err = await onActivateInviteWithGoogle({
        record: inviteRecord,
        phone: invitePhone.trim(),
        optionalEmail: inviteEmail.trim(),
      });
      if (err) setInviteError(err);
    } finally {
      setActivating(false);
    }
  };

  const handleRegistrationSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');
    setRegSuccess('');
    if (schoolName.trim().length < 3) {
      setRegError('School name must be at least 3 characters long.');
      return;
    }
    if (schoolCode.trim().length < 2) {
      setRegError('School code must be at least 2 characters long.');
      return;
    }
    if (principalName.trim().length < 2) {
      setRegError("Principal's name must be at least 2 characters long.");
      return;
    }
    setRegSubmitting(true);
    try {
      const err = await onSubmitRegistrationRequest({
        schoolName: schoolName.trim(),
        schoolCode: schoolCode.trim().toUpperCase(),
        address: schoolAddress.trim(),
        contactPhone: schoolPhone.trim(),
        contactEmail: schoolEmail.trim(),
        motto: schoolMotto.trim(),
        applicantName: applicantName.trim(),
        applicantPhone: applicantPhone.trim(),
        applicantEmail: applicantEmail.trim(),
        principalName: principalName.trim(),
        principalPhone: principalPhone.trim(),
        principalEmail: principalEmail.trim(),
      });
      if (err) {
        setRegError(err);
      } else {
        setRegSuccess(
          `Registration request for ${schoolName.trim()} submitted. The System Owner will review and approve it before issuing your onboarding access.`
        );
        setSchoolName('');
        setSchoolCode('');
        setSchoolAddress('');
        setSchoolPhone('');
        setSchoolEmail('');
        setSchoolMotto('');
        setApplicantName('');
        setApplicantPhone('');
        setApplicantEmail('');
        setPrincipalName('');
        setPrincipalPhone('');
        setPrincipalEmail('');
      }
    } finally {
      setRegSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col text-slate-900">
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-10 h-16 flex items-center justify-between gap-4">
          <a
            href="#home"
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            <img
              src={
                isSafeDataImageUrl(platformSettings.systemLogoDataUrl)
                  ? platformSettings.systemLogoDataUrl
                  : '/pwa-192x192.png'
              }
              alt="SmartReport logo"
              className="w-9 h-9 object-contain rounded shrink-0"
            />
            <span>SmartReport</span>
          </a>

          <nav
            className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600"
            aria-label="Primary navigation"
          >
            <a href="#home" className="hover:text-blue-950 whitespace-nowrap">
              Home
            </a>
            <a href="#about" className="hover:text-blue-950 whitespace-nowrap">
              About
            </a>
            <a href="#features" className="hover:text-blue-950 whitespace-nowrap">
              Features
            </a>
            <a
              href="#for-schools"
              className="hover:text-blue-950 whitespace-nowrap"
            >
              For Schools
            </a>
            <a href="#support" className="hover:text-blue-950 whitespace-nowrap">
              Support
            </a>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="light" />
            <button
              type="button"
              onClick={() => jumpToPortal('register')}
              className="hidden sm:inline-flex items-center px-3 py-2 text-xs font-semibold text-slate-700 hover:text-blue-950 border border-slate-300 rounded-md whitespace-nowrap"
            >
              Register School
            </button>
            <button
              type="button"
              onClick={() => jumpToPortal('login')}
              className="inline-flex items-center px-4 py-2 text-sm font-semibold bg-blue-950 text-white rounded-md hover:bg-blue-900 transition-colors whitespace-nowrap"
            >
              Login
            </button>
          </div>
        </div>
      </header>

      <main id="home" className="flex-1">
        {/* Institutional Hero Band */}
        <section className="bg-gradient-to-br from-slate-950 via-blue-950 to-slate-900 text-white border-b border-blue-900/60">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-10 py-14 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
                Multi-School Academic Management Platform
              </p>
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold leading-tight tracking-tight text-white [text-wrap:balance]">
                Reliable assessment records, structured approvals, and official student report cards.
              </h1>
              <p className="text-base sm:text-lg text-blue-100/90 leading-relaxed max-w-2xl">
                Built for Nigerian secondary and primary schools to manage Continuous Assessment, automatic grading, competition rankings, controlled score corrections, and A4 portrait report cards with isolated workspaces for every school.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => jumpToPortal('login')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold bg-white text-blue-950 rounded-md hover:bg-blue-50 transition-colors whitespace-nowrap"
                >
                  Sign In to SmartReport
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => jumpToPortal('register')}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold border border-blue-300/40 text-white rounded-md hover:bg-white/10 transition-colors whitespace-nowrap"
                >
                  <Building2 className="w-4 h-4" aria-hidden="true" />
                  Register School
                </button>
                <button
                  type="button"
                  onClick={() => jumpToPortal('activate')}
                  className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold text-amber-200 hover:text-amber-100 whitespace-nowrap"
                >
                  <QrCode className="w-4 h-4" aria-hidden="true" />
                  Activate Staff Account
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 border border-white/15 bg-white/5 rounded-lg p-6 sm:p-7 space-y-4">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-blue-200">
                8-Stage Result Integrity Pipeline
              </h2>
              <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2 text-xs text-blue-50">
                {[
                  ['1', 'Draft', 'Subject Teachers record CA1, CA2 & Exam whole-number scores.'],
                  ['2', 'Submitted', 'Subject Teachers or Class Masters submit completed scores.'],
                  ['3', 'Returned for correction', 'Exam Officers return flagged records for edits.'],
                  ['4', 'Resubmitted', 'Subject Teachers or Class Masters resubmit updated scores.'],
                  ['5', 'Verified', 'Exam Officers verify academic accuracy & completeness.'],
                  ['6', 'Approved', 'Exam Officers finalize & approve verified results.'],
                  ['7', 'Report Card Generated', 'Exam Officers generate private A4 card snapshots.'],
                  ['8', 'Published', 'Exam Officers publish & batch-print official A4 cards.'],
                ].map(([num, title, desc]) => (
                  <li key={num} className="flex items-start gap-2.5">
                    <span className="w-5 h-5 rounded-full bg-amber-300/20 border border-amber-300/50 text-amber-200 text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                      {num}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-white leading-tight">{title}</p>
                      <p className="text-[11px] text-blue-200/85 leading-snug">{desc}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* Central Access Portal Section */}
        <section
          id="access-portal"
          className="scroll-mt-16 max-w-7xl mx-auto px-5 sm:px-8 lg:px-10 py-14 lg:py-16"
        >
          <div className="max-w-2xl mb-8">
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-950 tracking-tight">
              SmartReport Access Portal
            </h2>
            <p className="text-sm sm:text-base text-slate-600 mt-2">
              One central sign-in automatically detects your school and assigned role — no role selection required.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Portal Tabs */}
            <div
              className="lg:col-span-4 space-y-2"
              role="tablist"
              aria-label="Portal selection"
            >
              <button
                type="button"
                role="tab"
                aria-selected={portal === 'login'}
                onClick={() => setPortal('login')}
                className={`w-full text-left p-4 rounded-lg border transition-colors ${
                  portal === 'login'
                    ? 'bg-white border-blue-950 ring-1 ring-blue-950'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <KeyRound
                    className={`w-4 h-4 ${
                      portal === 'login' ? 'text-blue-950' : 'text-slate-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-sm font-bold text-slate-950">
                    Central Login
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1 pl-6">
                  Sign in with your Staff ID or Email and Password, or with Google.
                </p>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={portal === 'activate'}
                onClick={() => setPortal('activate')}
                className={`w-full text-left p-4 rounded-lg border transition-colors ${
                  portal === 'activate'
                    ? 'bg-white border-blue-950 ring-1 ring-blue-950'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <QrCode
                    className={`w-4 h-4 ${
                      portal === 'activate' ? 'text-blue-950' : 'text-slate-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-sm font-bold text-slate-950">
                    Activate Staff Account
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1 pl-6">
                  Redeem your school QR link or short Activation Code to set your password.
                </p>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={portal === 'register'}
                onClick={() => setPortal('register')}
                className={`w-full text-left p-4 rounded-lg border transition-colors ${
                  portal === 'register'
                    ? 'bg-white border-blue-950 ring-1 ring-blue-950'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Building2
                    className={`w-4 h-4 ${
                      portal === 'register' ? 'text-blue-950' : 'text-slate-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-sm font-bold text-slate-950">
                    Register School
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1 pl-6">
                  Submit a new school onboarding request for System Owner approval.
                </p>
              </button>
            </div>

            {/* Active Portal Form Card */}
            <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg p-6 sm:p-8 shadow-sm">
              {authError && (
                <div
                  role="alert"
                  className="mb-5 p-3.5 border border-red-200 bg-red-50 rounded-md text-sm text-red-800 space-y-2.5"
                >
                  <p>{authError}</p>
                  {onSignOutUnlinked && (
                    <button
                      type="button"
                      onClick={onSignOutUnlinked}
                      className="inline-flex items-center px-3 py-1.5 text-xs font-semibold bg-white border border-red-300 text-red-800 rounded-md hover:bg-red-100 transition-colors"
                    >
                      {signedInEmail
                        ? `Sign out of ${signedInEmail}`
                        : 'Sign out to switch account'}
                    </button>
                  )}
                </div>
              )}

              {/* === CENTRAL ROLE-BASED LOGIN === */}
              {portal === 'login' && (
                <div className="space-y-5">
                  <div className="border-b border-slate-100 pb-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-blue-900">
                      Unified Sign-In
                    </p>
                    <h3 className="text-xl font-bold text-slate-950 mt-1">
                      Sign in with Staff ID or Email
                    </h3>
                    <p className="text-sm text-slate-600 mt-1">
                      All five official roles sign in here. Your workspace opens automatically based on your verified account permissions.
                    </p>
                  </div>

                  {loginMaintenance.underMaintenance && (
                    <MaintenanceNotice
                      moduleLabel="School User Login"
                      reason={loginMaintenance.reason}
                    />
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onIdentifierSignIn(identifier.trim(), password);
                    }}
                    className="space-y-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="central-identifier"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Staff ID or Email
                        </label>
                        <input
                          id="central-identifier"
                          type="text"
                          required
                          autoComplete="username"
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="e.g. KMG-001 or isyaku@kanomodel.edu.ng"
                          className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-950"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="central-password"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Password
                        </label>
                        <PasswordInput
                          id="central-password"
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-950"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full py-2.5 px-4 bg-blue-950 text-white text-sm font-semibold rounded-md hover:bg-blue-900 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
                    >
                      <KeyRound className="w-4 h-4" aria-hidden="true" />
                      {authLoading ? 'Signing in...' : 'Sign In'}
                    </button>
                  </form>

                  <div className="relative text-center">
                    <span
                      className="absolute inset-x-0 top-1/2 border-t border-slate-200"
                      aria-hidden="true"
                    />
                    <span className="relative bg-white px-3 text-xs text-slate-500">
                      Or continue with Google
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={onGoogleSignIn}
                    className="w-full py-2.5 px-4 bg-white border border-slate-300 text-slate-900 text-sm font-semibold rounded-md hover:bg-slate-50 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
                  >
                    <ShieldCheck className="w-4 h-4 text-blue-900" aria-hidden="true" />
                    Continue with Google Account
                  </button>
                </div>
              )}

              {/* === ACTIVATE STAFF ACCOUNT (QR OR CODE) === */}
              {portal === 'activate' && (
                <div className="space-y-5">
                  <div className="border-b border-slate-100 pb-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-blue-900">
                      Staff Onboarding
                    </p>
                    <h3 className="text-xl font-bold text-slate-950 mt-1">
                      Activate Staff Account
                    </h3>
                    <p className="text-sm text-slate-600 mt-1">
                      Use the QR invitation link or short Activation Code issued by your school Principal. No email verification or passport photo is required.
                    </p>
                  </div>

                  {activationMaintenance?.underMaintenance && (
                    <MaintenanceNotice
                      moduleLabel="Staff Account Activation"
                      reason={activationMaintenance.reason}
                    />
                  )}

                  {inviteError && (
                    <div
                      role="alert"
                      className="p-3 border border-red-200 bg-red-50 rounded-md text-sm text-red-800 space-y-1"
                    >
                      <p>{inviteError}</p>
                    </div>
                  )}

                  {!inviteRecord ? (
                    <form onSubmit={handleLookupSubmit} className="space-y-4">
                      <div className="inline-flex rounded-md border border-slate-300 overflow-hidden text-xs font-semibold">
                        <button
                          type="button"
                          onClick={() => {
                            setLookupMode('code');
                            setTokenOrCode('');
                            setInviteError('');
                          }}
                          className={`px-3 py-1.5 ${
                            lookupMode === 'code'
                              ? 'bg-blue-950 text-white'
                              : 'bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          Activation Code
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setLookupMode('token');
                            setTokenOrCode('');
                            setInviteError('');
                          }}
                          className={`px-3 py-1.5 border-l border-slate-300 ${
                            lookupMode === 'token'
                              ? 'bg-blue-950 text-white'
                              : 'bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          QR Invite Token
                        </button>
                      </div>

                      <div>
                        <label
                          htmlFor="inv-lookup"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          {lookupMode === 'code'
                            ? 'Short Activation Code'
                            : 'Invitation Token from QR Link'}
                        </label>
                        <input
                          id="inv-lookup"
                          required
                          value={tokenOrCode}
                          onChange={(e) => setTokenOrCode(e.target.value)}
                          placeholder={
                            lookupMode === 'code'
                              ? 'e.g. KMG-A7B9-C2D4'
                              : 'Paste the full token from your QR code'
                          }
                          className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={lookingUp || activationMaintenance?.underMaintenance}
                        className="w-full py-2.5 px-4 bg-blue-950 text-white text-sm font-semibold rounded-md hover:bg-blue-900 disabled:opacity-60 flex items-center justify-center gap-2"
                      >
                        <Search className="w-4 h-4" aria-hidden="true" />
                        {lookingUp ? 'Verifying Invitation...' : 'Verify Invitation'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleActivateSubmit} className="space-y-4">
                      <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900">
                            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                            Invitation Verified
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setInviteRecord(null);
                              setInviteError('');
                            }}
                            className="text-xs font-medium text-emerald-800 hover:underline"
                          >
                            Use a different code
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-sm text-slate-900">
                          <p>
                            <span className="text-slate-600 text-xs">School:</span>{' '}
                            <strong>{inviteRecord.schoolName}</strong> ({inviteRecord.schoolCode})
                          </p>
                          <p>
                            <span className="text-slate-600 text-xs">Staff Name:</span>{' '}
                            <strong>{inviteRecord.teacherName}</strong>
                          </p>
                          <p>
                            <span className="text-slate-600 text-xs">Staff ID:</span>{' '}
                            <strong className="font-mono">{inviteRecord.staffId}</strong>
                          </p>
                          <p>
                            <span className="text-slate-600 text-xs">Assigned Role:</span>{' '}
                            <strong>{inviteRecord.roleLabel}</strong>
                          </p>
                        </div>
                        {inviteRecord.isPrincipalTakeover && (
                          <p className="text-xs font-medium text-amber-900 bg-amber-100 border border-amber-300 rounded px-2.5 py-1.5">
                            Principal Takeover: Activating this account will automatically suspend and revoke the school&apos;s temporary Common Staff onboarding account.
                          </p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="act-phone"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Phone Number (Optional)
                        </label>
                        <input
                          id="act-phone"
                          type="tel"
                          value={invitePhone}
                          onChange={(e) => setInvitePhone(e.target.value)}
                          placeholder="0803 123 4567"
                          className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                        />
                      </div>

                      <div className="rounded-md border border-blue-200 bg-blue-50/60 p-4 space-y-2.5">
                        <div>
                          <p className="text-xs font-bold text-blue-950">
                            Option 1 — Instant Activation with Google Account
                          </p>
                          <p className="text-xs text-slate-600 mt-0.5">
                            No password needed. Works immediately and links your Staff ID{' '}
                            <span className="font-mono font-semibold text-slate-900">
                              {inviteRecord.staffId}
                            </span>{' '}
                            to your Google account so you can sign in with one click anytime.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={activating}
                          onClick={() => void handleActivateWithGoogle()}
                          className="w-full py-2.5 px-4 bg-blue-950 text-white text-sm font-semibold rounded-md hover:bg-blue-900 disabled:opacity-60 flex items-center justify-center gap-2"
                        >
                          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                          {activating
                            ? 'Activating Account...'
                            : 'Activate with Google Account (Instant)'}
                        </button>
                      </div>

                      <div className="relative text-center">
                        <span
                          className="absolute inset-x-0 top-1/2 border-t border-slate-200"
                          aria-hidden="true"
                        />
                        <span className="relative bg-white px-3 text-[11px] font-medium text-slate-500">
                          Option 2 — Or activate with Staff ID &amp; Password
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label
                            htmlFor="act-password"
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            Create Password (min. 8 characters)
                          </label>
                          <PasswordInput
                            id="act-password"
                            required
                            minLength={8}
                            value={invitePassword}
                            onChange={(e) => setInvitePassword(e.target.value)}
                            placeholder="Choose a strong password"
                            className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="act-password-confirm"
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            Confirm Password
                          </label>
                          <PasswordInput
                            id="act-password-confirm"
                            required
                            minLength={8}
                            value={invitePasswordConfirm}
                            onChange={(e) => setInvitePasswordConfirm(e.target.value)}
                            placeholder="Repeat password"
                            className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                          />
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="act-email"
                          className="block text-xs font-semibold text-slate-700 mb-1"
                        >
                          Email Address (Optional)
                        </label>
                        <input
                          id="act-email"
                          type="email"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          placeholder="isyaku@kanomodel.edu.ng"
                          className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                        />
                      </div>

                      <p className="text-xs text-slate-600">
                        After password activation, sign in anytime using Staff ID{' '}
                        <span className="font-mono font-semibold text-slate-900">
                          {inviteRecord.staffId}
                        </span>{' '}
                        and your password.
                      </p>

                      <button
                        type="submit"
                        disabled={activating}
                        className="w-full py-2.5 px-4 bg-white border-2 border-blue-950 text-blue-950 text-sm font-semibold rounded-md hover:bg-blue-50 disabled:opacity-60 flex items-center justify-center gap-2"
                      >
                        <QrCode className="w-4 h-4" aria-hidden="true" />
                        {activating ? 'Activating Account...' : 'Activate with Password & Sign In'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* === REGISTER SCHOOL (APPROVAL QUEUE) === */}
              {portal === 'register' && (
                <div className="space-y-4">
                  <div className="border-b border-slate-100 pb-4">
                    <p className="text-xs font-semibold uppercase tracking-wider text-blue-900">
                      New School Onboarding
                    </p>
                    <h3 className="text-xl font-bold text-slate-950 mt-1">
                      Submit School Registration Request
                    </h3>
                    <p className="text-sm text-slate-600 mt-1">
                      Requests are reviewed by the System Owner. Once approved, your school workspace is created with a restricted temporary onboarding account until your approved Principal takes over.
                    </p>
                  </div>

                  {regMaintenance.underMaintenance ? (
                    <MaintenanceNotice
                      moduleLabel="School Registration"
                      reason={regMaintenance.reason}
                    />
                  ) : !platformSettings.registrationOpen ? (
                    <div className="border border-slate-200 bg-slate-50 rounded-md p-5 space-y-2">
                      <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                        <Lock className="w-4 h-4 text-slate-700" aria-hidden="true" />
                        School registration is currently closed
                      </div>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        New school onboarding remains closed until opened by the System Owner. Existing staff can sign in through Central Login.
                      </p>
                    </div>
                  ) : (
                    <>
                      {regError && (
                        <div
                          role="alert"
                          className="p-3 border border-red-200 bg-red-50 rounded-md text-sm text-red-800"
                        >
                          {regError}
                        </div>
                      )}
                      {regSuccess && (
                        <div className="p-4 border border-emerald-200 bg-emerald-50 rounded-md text-sm text-emerald-900 flex items-start gap-2.5">
                          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                          <span>{regSuccess}</span>
                        </div>
                      )}

                      <form onSubmit={handleRegistrationSubmit} className="space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="sm:col-span-2">
                            <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 mb-1">
                              Official School Name
                            </label>
                            <input
                              id="reg-name"
                              required
                              value={schoolName}
                              onChange={(e) => setSchoolName(e.target.value)}
                              placeholder="e.g. Kano Model Grammar School"
                              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                            />
                          </div>
                          <div>
                            <label htmlFor="reg-code" className="block text-xs font-semibold text-slate-700 mb-1">
                              School Code
                            </label>
                            <input
                              id="reg-code"
                              required
                              maxLength={20}
                              value={schoolCode}
                              onChange={(e) => setSchoolCode(e.target.value.toUpperCase())}
                              placeholder="KMG"
                              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm font-mono"
                            />
                          </div>
                        </div>

                        <div>
                          <label htmlFor="reg-addr" className="block text-xs font-semibold text-slate-700 mb-1">
                            School Address
                          </label>
                          <input
                            id="reg-addr"
                            required
                            value={schoolAddress}
                            onChange={(e) => setSchoolAddress(e.target.value)}
                            placeholder="No. 12 Bayero Road, Kano"
                            className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                          />
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 mb-1">
                              School Phone
                            </label>
                            <input
                              id="reg-phone"
                              required
                              value={schoolPhone}
                              onChange={(e) => setSchoolPhone(e.target.value)}
                              placeholder="0803 123 4567"
                              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                            />
                          </div>
                          <div>
                            <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 mb-1">
                              School Email (Optional)
                            </label>
                            <input
                              id="reg-email"
                              type="email"
                              value={schoolEmail}
                              onChange={(e) => setSchoolEmail(e.target.value)}
                              placeholder="info@kanomodel.edu.ng"
                              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                            />
                          </div>
                          <div>
                            <label htmlFor="reg-motto" className="block text-xs font-semibold text-slate-700 mb-1">
                              Motto (Optional)
                            </label>
                            <input
                              id="reg-motto"
                              value={schoolMotto}
                              onChange={(e) => setSchoolMotto(e.target.value)}
                              placeholder="Knowledge and Integrity"
                              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                            />
                          </div>
                        </div>

                        <div className="border-t border-slate-200 pt-3">
                          <p className="text-xs font-semibold text-slate-700 mb-2">
                            Applicant / Representative Details
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <input
                              required
                              aria-label="Applicant full name"
                              value={applicantName}
                              onChange={(e) => setApplicantName(e.target.value)}
                              placeholder="Full name (e.g. Isyaku Ibrahim Tofa)"
                              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                            />
                            <input
                              aria-label="Applicant phone"
                              value={applicantPhone}
                              onChange={(e) => setApplicantPhone(e.target.value)}
                              placeholder="Phone (optional)"
                              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                            />
                            <input
                              type="email"
                              aria-label="Applicant email"
                              value={applicantEmail}
                              onChange={(e) => setApplicantEmail(e.target.value)}
                              placeholder="Email (optional)"
                              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                            />
                          </div>
                        </div>

                        <div className="border-t border-slate-200 pt-3">
                          <p className="text-xs font-semibold text-slate-700 mb-2">
                            Proposed Approved Principal Details
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <input
                              required
                              aria-label="Proposed Principal full name"
                              value={principalName}
                              onChange={(e) => setPrincipalName(e.target.value)}
                              placeholder="Principal full name"
                              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                            />
                            <input
                              aria-label="Proposed Principal phone"
                              value={principalPhone}
                              onChange={(e) => setPrincipalPhone(e.target.value)}
                              placeholder="Phone (optional)"
                              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                            />
                            <input
                              type="email"
                              aria-label="Proposed Principal email"
                              value={principalEmail}
                              onChange={(e) => setPrincipalEmail(e.target.value)}
                              placeholder="Email (optional)"
                              className="w-full px-3 py-2 border border-slate-300 rounded-md text-sm"
                            />
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={regSubmitting}
                          className="w-full py-2.5 px-4 bg-blue-950 text-white text-sm font-semibold rounded-md hover:bg-blue-900 disabled:opacity-60 flex items-center justify-center gap-2"
                        >
                          <Building2 className="w-4 h-4" aria-hidden="true" />
                          {regSubmitting
                            ? 'Submitting Request...'
                            : 'Submit School Registration Request'}
                        </button>
                      </form>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* About & Features */}
        <section id="about" className="scroll-mt-16 border-t border-slate-200 bg-white">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-10 py-14 space-y-10">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-900">
                About SmartReport
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-950 mt-1">
                Designed for Nigerian academic integrity and zero-budget reliability
              </h2>
              <p className="text-sm sm:text-base text-slate-600 mt-2 leading-relaxed">
                Every school operates in an isolated workspace with its own crest, sessions, arms, departments, grading boundaries, continuous Student IDs, continuous Staff IDs, and strict separation of duties between score entry, verification, approval, and publication.
              </p>
            </div>

            <div id="features" className="scroll-mt-20 grid grid-cols-1 md:grid-cols-3 gap-10">
              <div className="space-y-2.5">
                <FileSpreadsheet className="w-6 h-6 text-blue-950" aria-hidden="true" />
                <h3 className="text-base font-bold text-slate-950">01. Assessments &amp; Grading</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Separate CA1, CA2, and Exam entry with automatic bounds checking, Principal-configured arms and departments, non-overlapping grade bands, and competition rankings (1st, 2nd, 2nd, 4th).
                </p>
              </div>
              <div className="space-y-2.5">
                <ClipboardCheck className="w-6 h-6 text-blue-950" aria-hidden="true" />
                <h3 className="text-base font-bold text-slate-950">02. Verification &amp; Finalization</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Exam Officers verify, finalize, and approve submitted results, and resolve post-approval corrections directly while Principals monitor school-wide progress and oversee academic settings.
                </p>
              </div>
              <div className="space-y-2.5">
                <ShieldCheck className="w-6 h-6 text-blue-950" aria-hidden="true" />
                <h3 className="text-base font-bold text-slate-950">03. Official A4 Report Cards</h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Exam Officers generate, publish, and batch-print full A4 portrait report cards with school crests, subject codes, serial numbers, averages, and Principal details.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Official Five Roles Showcase */}
        <section
          id="for-schools"
          className="scroll-mt-16 border-t border-slate-200 bg-slate-50"
        >
          <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-10 py-14 space-y-6">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-900">
                For Schools
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-950 mt-1">
                Five Official SmartReport Roles
              </h2>
              <p className="text-sm text-slate-600 mt-1.5">
                Strict separation of duties protects result accuracy across every stage of the term.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {OFFICIAL_FIVE_ROLES.map((role, idx) => (
                <div
                  key={role.key}
                  className="bg-white border border-slate-200 rounded-lg p-5 space-y-2"
                >
                  <span className="text-xs font-mono font-bold text-blue-900">
                    0{idx + 1}
                  </span>
                  <h3 className="text-sm font-bold text-slate-950 leading-snug">
                    {role.title}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {role.summary}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {ownerProfile?.showSection && (
          <div className="border-t border-slate-200 bg-white">
            <OwnerProfilePublicCard profile={ownerProfile} />
          </div>
        )}

        {/* Support Band */}
        <section
          id="support"
          className="scroll-mt-16 border-t border-slate-200 bg-white"
        >
          {(() => {
            const whatsappSupportUrl = buildWhatsAppSupportUrl(
              ownerProfile?.phone,
              'Hello SmartReport Support, I need assistance.'
            );
            const fallbackEmail = ownerProfile?.email?.trim();

            const handleSendDirectMessage = async (e: React.FormEvent) => {
              e.preventDefault();
              setDmError('');
              setDmSuccess('');
              const check = validateDirectMessageInput({
                senderName: dmName,
                senderContact: dmContact,
                message: dmBody,
              });
              if (!check.valid) {
                setDmError(check.error ?? 'Please check your message details.');
                return;
              }
              if (!onSendDirectMessage) {
                setDmError('Direct messaging is currently unavailable. Please use WhatsApp.');
                return;
              }
              setDmSending(true);
              try {
                await onSendDirectMessage(check.cleaned);
                setDmName('');
                setDmContact('');
                setDmBody('');
                setDmSuccess('Message delivered directly to the System Owner inbox.');
              } catch {
                setDmError('Could not send your message right now. Please try again or use WhatsApp.');
              } finally {
                setDmSending(false);
              }
            };

            return (
              <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-10 py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-6 space-y-5">
                  <div className="space-y-2 max-w-xl">
                    <p className="text-xs font-semibold uppercase tracking-wider text-blue-900">
                      Support &amp; Onboarding Help
                    </p>
                    <h2 className="text-xl sm:text-2xl font-bold text-slate-950">
                      Need help activating a staff account or registering your school?
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Staff members should contact their school Principal for a fresh QR link or Activation Code. Schools awaiting onboarding approval can chat directly with the System Owner on WhatsApp or send a short message using the box beside this notice.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => jumpToPortal('activate')}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border border-slate-300 text-slate-900 rounded-md hover:bg-slate-50"
                    >
                      <QrCode className="w-4 h-4" aria-hidden="true" />
                      Activate Staff Account
                    </button>
                    {whatsappSupportUrl ? (
                      <a
                        href={whatsappSupportUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-emerald-700 text-white rounded-md hover:bg-emerald-800 transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" aria-hidden="true" />
                        Contact Support
                      </a>
                    ) : fallbackEmail ? (
                      <a
                        href={`mailto:${fallbackEmail}`}
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-blue-950 text-white rounded-md hover:bg-blue-900 transition-colors"
                      >
                        <Mail className="w-4 h-4" aria-hidden="true" />
                        Contact Support
                      </a>
                    ) : (
                      <a
                        href="#direct-message-box"
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-blue-950 text-white rounded-md hover:bg-blue-900 transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" aria-hidden="true" />
                        Contact Support
                      </a>
                    )}
                  </div>

                  {whatsappSupportUrl && ownerProfile?.phone?.trim() && (
                    <p className="text-xs text-slate-500">
                      Opens WhatsApp directly to{' '}
                      <span className="font-semibold text-slate-700">
                        {ownerProfile.phone.trim()}
                      </span>
                      .
                    </p>
                  )}
                </div>

                {/* Direct Short Message Box -> Owner Dashboard Messages */}
                <form
                  id="direct-message-box"
                  onSubmit={(e) => void handleSendDirectMessage(e)}
                  className="lg:col-span-6 bg-slate-50 border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4 shadow-sm"
                >
                  <div>
                    <h3 className="text-sm font-bold text-[#0F2A44]">
                      Send a Direct Message
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Write a short note and it goes straight to the System Owner&apos;s Messages dashboard.
                    </p>
                  </div>

                  <ActionNotice message={dmError} kind="error" duration="6s" onDismiss={() => setDmError('')} />
                  <ActionNotice message={dmSuccess} kind="success" duration="4s" onDismiss={() => setDmSuccess('')} />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="dm-name" className="block text-xs font-medium text-slate-700 mb-1">
                        Your Name
                      </label>
                      <input
                        id="dm-name"
                        required
                        maxLength={DIRECT_MESSAGE_MAX_NAME}
                        value={dmName}
                        onChange={(e) => setDmName(e.target.value)}
                        placeholder="e.g. Principal Musa"
                        className="w-full px-3 py-2 border border-slate-300 bg-white rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="dm-contact" className="block text-xs font-medium text-slate-700 mb-1">
                        Phone or Email (optional)
                      </label>
                      <input
                        id="dm-contact"
                        maxLength={DIRECT_MESSAGE_MAX_CONTACT}
                        value={dmContact}
                        onChange={(e) => setDmContact(e.target.value)}
                        placeholder="For a reply"
                        className="w-full px-3 py-2 border border-slate-300 bg-white rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="dm-body" className="text-xs font-medium text-slate-700">
                        Short Message
                      </label>
                      <span className="text-[11px] font-mono text-slate-500">
                        {dmBody.length}/{DIRECT_MESSAGE_MAX_BODY}
                      </span>
                    </div>
                    <textarea
                      id="dm-body"
                      required
                      rows={3}
                      maxLength={DIRECT_MESSAGE_MAX_BODY}
                      value={dmBody}
                      onChange={(e) => setDmBody(e.target.value)}
                      placeholder="Type your question or request..."
                      className="w-full px-3 py-2 border border-slate-300 bg-white rounded-md text-sm resize-none focus:outline-none focus:ring-2 focus:ring-blue-900/20 focus:border-blue-900"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={dmSending}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold bg-[#0F2A44] text-white rounded-md hover:bg-[#163A5F] disabled:opacity-50 transition-colors"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                      {dmSending ? 'Sending...' : 'Send Message'}
                    </button>
                  </div>
                </form>
              </div>
            );
          })()}
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-slate-100">
        <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-10 py-6 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-4">
          <span className="font-semibold text-slate-800">
            SmartReport Academic Management Platform
          </span>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => setLegalModal('privacy')}
              className="hover:text-blue-950 underline underline-offset-2"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('terms')}
              className="hover:text-blue-950 underline underline-offset-2"
            >
              Terms of Service
            </button>
            <span>Multi-School Records &amp; Official Report-Card System</span>
          </div>
        </div>
      </footer>

      {/* Accessible Legal Modal */}
      {legalModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="legal-modal-title"
        >
          <div className="bg-white rounded-lg shadow-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
              <h2
                id="legal-modal-title"
                className="text-lg font-bold text-slate-950"
              >
                {legalModal === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
              </h2>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                aria-label="Close modal"
                className="p-1 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {legalModal === 'privacy' ? (
              <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
                <p>
                  SmartReport stores school records, staff profiles, student lists, assessments, and audit logs strictly inside each school&apos;s isolated workspace.
                </p>
                <p>
                  Staff onboarding does not require passport photographs or compulsory email addresses. Optional contact details (phone and email) are stored solely for school communication and password recovery.
                </p>
                <p>
                  Invitation links, activation codes, and Staff ID lookup keys are protected using cryptographic hashing so only single-record verification is permitted.
                </p>
                <p>
                  Each school&apos;s Principal manages staff access within that school. Only the verified System Owner accesses platform-level controls and registration approvals.
                </p>
              </div>
            ) : (
              <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
                <p>
                  By using SmartReport, participating schools agree to assign authorized personnel accurately across the five official roles: System Administrator (System Owner), Principal, Exam Officer, Class Master, and Subject Teacher.
                </p>
                <p>
                  Academic integrity rules enforce separation of duties: Subject Teachers enter scores, Class Masters register class students and submit completed classes, Exam Officers verify, finalize, handle corrections, and generate/publish/print official report cards, and Principals govern school setup, staff, timetables, remarks, and monitoring.
                </p>
                <p>
                  New school onboarding requires System Owner approval. Temporary Common Staff onboarding accounts carry restricted setup permissions and are automatically suspended once the approved Principal activates their personal account.
                </p>
                <p>
                  All sensitive workflow actions — including approvals, corrections, role changes, maintenance pauses, and registration decisions — are recorded in audit logs.
                </p>
              </div>
            )}
            <div className="pt-2 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="px-4 py-2 text-sm font-semibold bg-blue-950 text-white rounded-md hover:bg-blue-900"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
