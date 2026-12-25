import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getInvitationStatusMessage,
  toUserFriendlyMessage,
  validateNewPassword,
} from './userMessages';

test('never leaks technical vendor terms or raw auth codes in user messages', () => {
  const cases = [
    { code: 'auth/invalid-credential' },
    { code: 'auth/email-already-in-use' },
    { code: 'auth/operation-not-allowed' },
    { code: 'auth/too-many-requests' },
    { code: 'auth/network-request-failed' },
    { code: 'permission-denied' },
    { code: 'resource-exhausted' },
    new Error('Firebase: Error (auth/invalid-credential).'),
    new Error('Missing or insufficient permissions at environments/live/schools/abc'),
  ];

  for (const err of cases) {
    const msg = toUserFriendlyMessage(err, 'sign_in');
    assert.doesNotMatch(msg, /firebase/i);
    assert.doesNotMatch(msg, /firestore/i);
    assert.doesNotMatch(msg, /auth\//i);
    assert.doesNotMatch(msg, /console/i);
    assert.doesNotMatch(msg, /environments\//i);
    assert.ok(msg.length > 15);
  }
});

test('returns exact friendly copy for used, expired, revoked, and invalid invitations', () => {
  assert.equal(
    getInvitationStatusMessage('Used'),
    'This invitation has already been used. Please sign in with your Staff ID and password.'
  );
  assert.match(getInvitationStatusMessage('Revoked'), /revoked/i);
  assert.match(getInvitationStatusMessage('Expired'), /expired/i);
  assert.match(getInvitationStatusMessage('NotFound'), /no matching invitation/i);
});

test('email-already-in-use during activation advises signing in without leaking internals', () => {
  const msg = toUserFriendlyMessage(
    { code: 'auth/email-already-in-use' },
    'invite_activation'
  );
  assert.match(msg, /already registered/i);
  assert.match(msg, /existing credentials/i);
});

test('validateNewPassword enforces minimum length, letter+number, and confirmation match', () => {
  assert.equal(validateNewPassword('short1', 'short1').valid, false);
  assert.equal(validateNewPassword('onlyletters', 'onlyletters').valid, false);
  assert.equal(validateNewPassword('12345678', '12345678').valid, false);
  assert.equal(validateNewPassword('Secure12', 'Different1').valid, false);
  assert.equal(validateNewPassword('Secure12', 'Secure12').valid, true);
});

test('maps unavailable, deadline-exceeded, and auth/network-request-failed to connection guidance', () => {
  for (const err of [
    { code: 'unavailable' },
    { code: 'deadline-exceeded' },
    { code: 'auth/network-request-failed' },
    { code: 'network-request-failed' },
  ]) {
    assert.equal(
      toUserFriendlyMessage(err, 'sign_in'),
      'Unable to connect right now. Please check your internet connection and try again.'
    );
  }
});
