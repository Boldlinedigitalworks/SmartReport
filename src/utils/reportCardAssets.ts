import type { GradeBand, ReportCardSnapshot, SchoolDataset } from '../types/smartreport';
import {
  findActivePrincipalSignature,
  resolveClassMasterSignatureForClass,
} from './examWorkflow';

export interface ReportCardRenderOptions {
  schoolLogoFallback?: string;
  principalSignatureFallback?: string;
  signatureDataUrlById?: Record<string, string>;
  classMasterFallbackMap?: Record<string, { name?: string; signatureDataUrl?: string }>;
  gradingBandsFallback?: GradeBand[];
}

function asValidDataImage(value: string | undefined): string | undefined {
  if (!value || typeof value !== 'string') return undefined;
  return value.startsWith('data:image/') ? value : undefined;
}

/**
 * Indexes all retained signature records (Principal and Class Master, active and
 * historical) by version ID so deduplicated report-card snapshots resolve the
 * exact signature version they were issued with.
 */
export function buildSignatureDataUrlMap(
  signatures: SchoolDataset['signatures'] | undefined
): Record<string, string> {
  const map: Record<string, string> = {};
  if (!Array.isArray(signatures)) return map;
  for (const sig of signatures) {
    const validUrl = asValidDataImage(sig.dataUrl);
    if (sig.id && validUrl) {
      map[sig.id] = validUrl;
    }
  }
  return map;
}

/**
 * Builds Class Master name and active signature fallbacks keyed by class ID.
 */
export function buildClassMasterFallbackMap(
  dataset: Pick<SchoolDataset, 'classes' | 'members' | 'signatures'>
): Record<string, { name?: string; signatureDataUrl?: string }> {
  const map: Record<string, { name?: string; signatureDataUrl?: string }> = {};
  for (const cls of dataset.classes) {
    const info = resolveClassMasterSignatureForClass(dataset, cls.id);
    if (info.name || info.signatureDataUrl) {
      map[cls.id] = {
        name: info.name,
        signatureDataUrl: asValidDataImage(info.signatureDataUrl),
      };
    }
  }
  return map;
}

/**
 * Builds the full asset & grading fallback context required to render any
 * report card snapshot (screen preview, print, single PDF, or batch PDF)
 * without duplicating large Base64 images inside every report_cards document.
 */
export function buildReportCardRenderOptions(
  dataset: Pick<
    SchoolDataset,
    'school' | 'classes' | 'members' | 'signatures' | 'gradingConfigs'
  >
): ReportCardRenderOptions {
  return {
    schoolLogoFallback: asValidDataImage(dataset.school.logoDataUrl),
    principalSignatureFallback: asValidDataImage(
      findActivePrincipalSignature(dataset.signatures)?.dataUrl
    ),
    signatureDataUrlById: buildSignatureDataUrlMap(dataset.signatures),
    classMasterFallbackMap: buildClassMasterFallbackMap(dataset),
    gradingBandsFallback: dataset.gradingConfigs[0]?.bands ?? [],
  };
}

/**
 * Resolves the school logo for a report card.
 * Legacy embedded logos win first so historical cards remain unchanged.
 */
export function resolveReportCardLogo(
  card: Pick<ReportCardSnapshot, 'schoolLogoDataUrl'>,
  options?: ReportCardRenderOptions
): string | undefined {
  return asValidDataImage(card.schoolLogoDataUrl) ?? asValidDataImage(options?.schoolLogoFallback);
}

/**
 * Resolves the Principal signature for a report card.
 * Order: legacy embedded image -> exact version ID lookup -> active Principal signature.
 */
export function resolvePrincipalSignatureUrl(
  card: Pick<ReportCardSnapshot, 'signatureDataUrl' | 'signatureVersionId'>,
  options?: ReportCardRenderOptions
): string | undefined {
  const embedded = asValidDataImage(card.signatureDataUrl);
  if (embedded) return embedded;
  if (card.signatureVersionId) {
    const versioned = asValidDataImage(options?.signatureDataUrlById?.[card.signatureVersionId]);
    if (versioned) return versioned;
  }
  return asValidDataImage(options?.principalSignatureFallback);
}

/**
 * Resolves the Class Master signature for a report card.
 * Order: legacy embedded image -> exact version ID lookup -> assigned Class Master fallback.
 */
export function resolveClassMasterSignatureUrl(
  card: Pick<
    ReportCardSnapshot,
    'classId' | 'classMasterSignatureDataUrl' | 'classMasterSignatureVersionId'
  >,
  options?: ReportCardRenderOptions
): string | undefined {
  const embedded = asValidDataImage(card.classMasterSignatureDataUrl);
  if (embedded) return embedded;
  if (card.classMasterSignatureVersionId) {
    const versioned = asValidDataImage(
      options?.signatureDataUrlById?.[card.classMasterSignatureVersionId]
    );
    if (versioned) return versioned;
  }
  return asValidDataImage(options?.classMasterFallbackMap?.[card.classId]?.signatureDataUrl);
}
