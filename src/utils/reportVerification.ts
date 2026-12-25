import type { ReportCardSnapshot, ReportVerificationRecord } from '../types/smartreport';

/**
 * Normalizes the report card academic session header so that session names
 * already ending with "Academic Session" are never duplicated as
 * "2026/2027 ACADEMIC SESSION ACADEMIC SESSION".
 */
export function formatSessionHeaderLabel(sessionName: string | undefined | null): string {
  const cleaned = (sessionName ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return 'ACADEMIC SESSION';
  const stripped = cleaned.replace(/\s+academic\s+session$/i, '').trim();
  return `${(stripped || cleaned).toUpperCase()} ACADEMIC SESSION`;
}

/**
 * Generates an unguessable URL-safe verification reference token (no scores or PII).
 */
export function generateVerificationRef(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const length = 22;
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

/**
 * Masks the middle section of a student number for safe public verification.
 * Example: "KMG-2026-0042" -> "KMG-••••-0042"
 */
export function maskStudentIdForVerification(studentNumber: string | undefined | null): string {
  const raw = (studentNumber ?? '').trim();
  if (!raw) return '—';
  if (raw.length <= 4) return `${raw[0]}•••`;
  const parts = raw.split('-');
  if (parts.length >= 3) {
    return `${parts[0]}-••••-${parts[parts.length - 1]}`;
  }
  return `${raw.slice(0, 2)}••••${raw.slice(-2)}`;
}

export const DEFAULT_PUBLIC_VERIFY_ORIGIN = 'https://portal.smartreport.workers.dev';

/**
 * Returns true if the origin is local dev or an AI Studio / Cloud Run preview URL
 * that requires Google authentication (causing 403 errors when scanned by parents/verifiers).
 */
export function isPrivateOrPreviewOrigin(origin: string): boolean {
  const lower = (origin || '').trim().toLowerCase();
  if (!lower) return true;
  try {
    const parsed = new URL(lower);
    const host = parsed.hostname;
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('ais-dev-') ||
      host.startsWith('ais-pre-') ||
      host.endsWith('.run.app') ||
      host.endsWith('.googleusercontent.com')
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * Resolves the public, unauthenticated SmartReport verification origin for QR codes.
 * Priority:
 * 1. Explicit origin argument
 * 2. VITE_PUBLIC_VERIFY_ORIGIN environment variable (recommended for custom domains)
 * 3. Current window.location.origin when served on a public production domain
 * 4. Configured zero-cost production hosting origin (portal.smartreport.workers.dev)
 */
export function resolvePublicVerificationOrigin(explicitOrigin?: string): string {
  const trimmedExplicit = (explicitOrigin ?? '').trim();
  if (trimmedExplicit && !isPrivateOrPreviewOrigin(trimmedExplicit)) {
    return trimmedExplicit.replace(/\/+$/, '');
  }

  const envOrigin = (
    (typeof import.meta !== 'undefined' &&
      (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PUBLIC_VERIFY_ORIGIN) ||
    ''
  ).trim();
  if (envOrigin && !isPrivateOrPreviewOrigin(envOrigin)) {
    return envOrigin.replace(/\/+$/, '');
  }

  if (typeof window !== 'undefined' && window.location?.origin) {
    if (!isPrivateOrPreviewOrigin(window.location.origin)) {
      return window.location.origin.replace(/\/+$/, '');
    }
  }

  return DEFAULT_PUBLIC_VERIFY_ORIGIN;
}

export function buildReportVerificationUrl(ref: string, origin?: string): string {
  const safeRef = encodeURIComponent(ref.trim());
  const base = resolvePublicVerificationOrigin(origin);
  return `${base}/verify/${safeRef}`;
}

/**
 * Builds the minimal public Firestore record for QR verification.
 * STRICT PRIVACY: Contains NO scores, grades, totals, averages, remarks, or rankings.
 */
export function buildReportVerificationRecord(params: {
  snapshot: ReportCardSnapshot;
  schoolCode: string;
  verificationRef: string;
  status: 'Valid' | 'Superseded' | 'Revoked';
  nowIso?: string;
}): ReportVerificationRecord {
  const { snapshot, schoolCode, verificationRef, status } = params;
  const now = params.nowIso ?? new Date().toISOString();
  return {
    ref: verificationRef,
    schoolId: snapshot.schoolId,
    schoolName: snapshot.schoolName,
    schoolCode,
    studentName: snapshot.studentName,
    maskedStudentId: maskStudentIdForVerification(snapshot.studentNumber),
    className: snapshot.className,
    sessionName: snapshot.sessionName,
    termName: snapshot.termName,
    revisionNumber: snapshot.revisionNumber,
    status,
    publishedAt: snapshot.publishedAt ?? now,
    ...(status === 'Superseded' ? { supersededAt: now } : {}),
    ...(status === 'Revoked' ? { revokedAt: now } : {}),
    updatedAt: now,
  };
}

