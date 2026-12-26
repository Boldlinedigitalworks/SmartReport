import assert from 'node:assert/strict';
import test from 'node:test';
import type { SchoolDataset } from '../types/smartreport';
import {
  buildReportCardRenderOptions,
  resolveClassMasterSignatureUrl,
  resolvePrincipalSignatureUrl,
  resolveReportCardLogo,
} from './reportCardAssets';

const LOGO_CURRENT = 'data:image/png;base64,LOGO_CURRENT';
const LOGO_LEGACY = 'data:image/png;base64,LOGO_LEGACY';
const SIG_PRN_OLD = 'data:image/png;base64,PRN_OLD';
const SIG_PRN_NEW = 'data:image/png;base64,PRN_NEW';
const SIG_CM_OLD = 'data:image/png;base64,CM_OLD';
const SIG_CM_NEW = 'data:image/png;base64,CM_NEW';
const SIG_EMBEDDED = 'data:image/png;base64,EMBEDDED';

function makeDatasetStub(): Pick<
  SchoolDataset,
  'school' | 'classes' | 'members' | 'signatures' | 'gradingConfigs'
> {
  return {
    school: {
      id: 'sch_1',
      name: 'Demo Academy',
      logoDataUrl: LOGO_CURRENT,
    } as SchoolDataset['school'],
    classes: [
      { id: 'cls_1', name: 'SS 1', classMasterUid: 'u_cm' } as SchoolDataset['classes'][number],
    ],
    members: [
      {
        uid: 'u_cm',
        displayName: 'Mallam Musa',
        status: 'Active',
        classMasterClassIds: ['cls_1'],
      } as SchoolDataset['members'][number],
    ],
    signatures: [
      {
        id: 'sig_prn_v1',
        schoolId: 'sch_1',
        version: 1,
        storageType: 'inline_data_url',
        mimeType: 'image/png',
        byteSize: 128,
        dataUrl: SIG_PRN_OLD,
        principalName: 'Old Principal',
        isActive: false,
        role: 'principal',
        uploadedAt: '2026-01-01T00:00:00.000Z',
        uploadedBy: 'u_p',
        uploadedByName: 'Old Principal',
      },
      {
        id: 'sig_prn_v2',
        schoolId: 'sch_1',
        version: 2,
        storageType: 'inline_data_url',
        mimeType: 'image/png',
        byteSize: 128,
        dataUrl: SIG_PRN_NEW,
        principalName: 'New Principal',
        isActive: true,
        role: 'principal',
        uploadedAt: '2026-06-01T00:00:00.000Z',
        uploadedBy: 'u_p',
        uploadedByName: 'New Principal',
      },
      {
        id: 'sig_cm_v1',
        schoolId: 'sch_1',
        version: 1,
        storageType: 'inline_data_url',
        mimeType: 'image/png',
        byteSize: 128,
        dataUrl: SIG_CM_OLD,
        principalName: 'Mallam Musa',
        isActive: false,
        role: 'class_master',
        ownerUid: 'u_cm',
        uploadedAt: '2026-01-01T00:00:00.000Z',
        uploadedBy: 'u_cm',
        uploadedByName: 'Mallam Musa',
      },
      {
        id: 'sig_cm_v2',
        schoolId: 'sch_1',
        version: 2,
        storageType: 'inline_data_url',
        mimeType: 'image/png',
        byteSize: 128,
        dataUrl: SIG_CM_NEW,
        principalName: 'Mallam Musa',
        isActive: true,
        role: 'class_master',
        ownerUid: 'u_cm',
        uploadedAt: '2026-06-01T00:00:00.000Z',
        uploadedBy: 'u_cm',
        uploadedByName: 'Mallam Musa',
      },
    ],
    gradingConfigs: [],
  };
}

test('resolveReportCardLogo prefers legacy embedded logo, falls back to school logo', () => {
  const opts = buildReportCardRenderOptions(makeDatasetStub());
  assert.equal(resolveReportCardLogo({ schoolLogoDataUrl: LOGO_LEGACY }, opts), LOGO_LEGACY);
  assert.equal(resolveReportCardLogo({}, opts), LOGO_CURRENT);
  assert.equal(resolveReportCardLogo({ schoolLogoDataUrl: 'javascript:alert(1)' }, opts), LOGO_CURRENT);
});

test('resolvePrincipalSignatureUrl preserves embedded -> versioned -> active order', () => {
  const opts = buildReportCardRenderOptions(makeDatasetStub());
  assert.equal(
    resolvePrincipalSignatureUrl(
      { signatureDataUrl: SIG_EMBEDDED, signatureVersionId: 'sig_prn_v1' },
      opts
    ),
    SIG_EMBEDDED
  );
  assert.equal(
    resolvePrincipalSignatureUrl({ signatureVersionId: 'sig_prn_v1' }, opts),
    SIG_PRN_OLD
  );
  assert.equal(
    resolvePrincipalSignatureUrl({ signatureVersionId: 'missing_ver' }, opts),
    SIG_PRN_NEW
  );
  assert.equal(resolvePrincipalSignatureUrl({}, opts), SIG_PRN_NEW);
});

test('resolveClassMasterSignatureUrl preserves embedded -> versioned -> assigned fallback order', () => {
  const opts = buildReportCardRenderOptions(makeDatasetStub());
  assert.equal(
    resolveClassMasterSignatureUrl(
      {
        classId: 'cls_1',
        classMasterSignatureDataUrl: SIG_EMBEDDED,
        classMasterSignatureVersionId: 'sig_cm_v1',
      },
      opts
    ),
    SIG_EMBEDDED
  );
  assert.equal(
    resolveClassMasterSignatureUrl(
      { classId: 'cls_1', classMasterSignatureVersionId: 'sig_cm_v1' },
      opts
    ),
    SIG_CM_OLD
  );
  assert.equal(
    resolveClassMasterSignatureUrl(
      { classId: 'cls_1', classMasterSignatureVersionId: 'missing_ver' },
      opts
    ),
    SIG_CM_NEW
  );
  assert.equal(resolveClassMasterSignatureUrl({ classId: 'cls_1' }, opts), SIG_CM_NEW);
  assert.equal(resolveClassMasterSignatureUrl({ classId: 'cls_other' }, opts), undefined);
});

test('buildReportCardRenderOptions populates classMasterFallbackMap name and signature', () => {
  const opts = buildReportCardRenderOptions(makeDatasetStub());
  assert.equal(opts.classMasterFallbackMap?.cls_1?.name, 'Mallam Musa');
  assert.equal(opts.classMasterFallbackMap?.cls_1?.signatureDataUrl, SIG_CM_NEW);
});
