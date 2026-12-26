import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsAppSupportUrl,
  countUnreadOwnerMessages,
  DEFAULT_OWNER_PHOTO_SIZE_PX,
  detectContactReplyLink,
  getOwnerPhotoPreset,
  normalizeWhatsAppDigits,
  snapOwnerPhotoSize,
  stepOwnerPhotoSize,
  validateDirectMessageInput,
} from './ownerContact';

test('normalizeWhatsAppDigits formats Nigerian local and international numbers cleanly', () => {
  assert.equal(normalizeWhatsAppDigits('0803 123 4567'), '2348031234567');
  assert.equal(normalizeWhatsAppDigits('+234 803-123-4567'), '2348031234567');
  assert.equal(normalizeWhatsAppDigits('002348031234567'), '2348031234567');
  assert.equal(normalizeWhatsAppDigits('+1 (555) 234-5678'), '15552345678');
  assert.equal(normalizeWhatsAppDigits(''), null);
  assert.equal(normalizeWhatsAppDigits('12345'), null);
  assert.equal(normalizeWhatsAppDigits('not-a-phone'), null);
});

test('buildWhatsAppSupportUrl returns valid wa.me URL with encoded greeting', () => {
  const url = buildWhatsAppSupportUrl('08031234567', 'Hello SmartReport support');
  assert.equal(
    url,
    'https://wa.me/2348031234567?text=Hello%20SmartReport%20support'
  );
  assert.equal(buildWhatsAppSupportUrl('08031234567'), 'https://wa.me/2348031234567');
  assert.equal(buildWhatsAppSupportUrl(''), null);
});

test('detectContactReplyLink detects email and phone replies', () => {
  const email = detectContactReplyLink('principal@school.edu.ng', 'Thanks for reaching out');
  assert.equal(email?.kind, 'email');
  assert.ok(email?.href.startsWith('mailto:principal@school.edu.ng?subject='));

  const phone = detectContactReplyLink('08091234567', 'Hello!');
  assert.equal(phone?.kind, 'whatsapp');
  assert.equal(phone?.href, 'https://wa.me/2348091234567?text=Hello!');

  assert.equal(detectContactReplyLink(''), null);
  assert.equal(detectContactReplyLink('just some text'), null);
});

test('owner photo size snapping and stepping stays within allowed presets', () => {
  assert.equal(snapOwnerPhotoSize(undefined), DEFAULT_OWNER_PHOTO_SIZE_PX);
  assert.equal(snapOwnerPhotoSize(40), 112);
  assert.equal(snapOwnerPhotoSize(999), 272);
  assert.equal(snapOwnerPhotoSize(180), 176);

  assert.equal(stepOwnerPhotoSize(144, 1), 176);
  assert.equal(stepOwnerPhotoSize(112, -1), 112);
  assert.equal(stepOwnerPhotoSize(272, 1), 272);

  const preset = getOwnerPhotoPreset(240);
  assert.equal(preset.label, 'Portrait');
  assert.ok(preset.publicClass.includes('sm:w-60'));
});

test('validateDirectMessageInput validates bounds and trims whitespace', () => {
  const badName = validateDirectMessageInput({ senderName: 'A', message: 'Hello' });
  assert.equal(badName.valid, false);

  const badMsg = validateDirectMessageInput({ senderName: 'Aminu', message: ' ' });
  assert.equal(badMsg.valid, false);

  const tooLong = validateDirectMessageInput({
    senderName: 'Aminu',
    message: 'x'.repeat(501),
  });
  assert.equal(tooLong.valid, false);

  const ok = validateDirectMessageInput({
    senderName: '  Principal Musa  ',
    senderContact: '  08031234567  ',
    message: '  We need help activating our school code.  ',
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.cleaned.senderName, 'Principal Musa');
  assert.equal(ok.cleaned.senderContact, '08031234567');
  assert.equal(ok.cleaned.message, 'We need help activating our school code.');
});

test('countUnreadOwnerMessages counts strictly Unread records', () => {
  assert.equal(
    countUnreadOwnerMessages([
      { status: 'Unread' },
      { status: 'Read' },
      { status: 'Unread' },
    ]),
    2
  );
  assert.equal(countUnreadOwnerMessages([]), 0);
});
