/**
 * Pure helpers for System Owner public contact actions, WhatsApp links,
 * direct message validation, and passport photo size presets.
 */

export const OWNER_PHOTO_SIZE_PRESETS = [
  { px: 112, label: 'Compact', publicClass: 'w-24 h-24 sm:w-28 sm:h-28', previewClass: 'w-20 h-20' },
  { px: 144, label: 'Standard', publicClass: 'w-28 h-28 sm:w-36 sm:h-36', previewClass: 'w-24 h-24' },
  { px: 176, label: 'Large', publicClass: 'w-36 h-36 sm:w-44 sm:h-44', previewClass: 'w-28 h-28' },
  { px: 208, label: 'XL', publicClass: 'w-40 h-40 sm:w-52 sm:h-52', previewClass: 'w-32 h-32' },
  { px: 240, label: 'Portrait', publicClass: 'w-44 h-44 sm:w-60 sm:h-60', previewClass: 'w-36 h-36' },
  { px: 272, label: 'Featured', publicClass: 'w-48 h-48 sm:w-[272px] sm:h-[272px]', previewClass: 'w-44 h-44' },
] as const;

export type OwnerPhotoSizePx = (typeof OWNER_PHOTO_SIZE_PRESETS)[number]['px'];

export const DEFAULT_OWNER_PHOTO_SIZE_PX: OwnerPhotoSizePx = 144;
export const MIN_OWNER_PHOTO_SIZE_PX = 112;
export const MAX_OWNER_PHOTO_SIZE_PX = 272;

export const DIRECT_MESSAGE_MAX_NAME = 100;
export const DIRECT_MESSAGE_MAX_CONTACT = 160;
export const DIRECT_MESSAGE_MAX_BODY = 500;

/**
 * Snap any numeric photo size to the nearest allowed preset within bounds.
 */
export function snapOwnerPhotoSize(rawSize?: number): OwnerPhotoSizePx {
  if (typeof rawSize !== 'number' || !Number.isFinite(rawSize)) {
    return DEFAULT_OWNER_PHOTO_SIZE_PX;
  }
  const clamped = Math.min(MAX_OWNER_PHOTO_SIZE_PX, Math.max(MIN_OWNER_PHOTO_SIZE_PX, rawSize));
  let best: OwnerPhotoSizePx = DEFAULT_OWNER_PHOTO_SIZE_PX;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const preset of OWNER_PHOTO_SIZE_PRESETS) {
    const diff = Math.abs(preset.px - clamped);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = preset.px;
    }
  }
  return best;
}

export function getOwnerPhotoPreset(rawSize?: number) {
  const snapped = snapOwnerPhotoSize(rawSize);
  return (
    OWNER_PHOTO_SIZE_PRESETS.find((p) => p.px === snapped) ?? OWNER_PHOTO_SIZE_PRESETS[1]
  );
}

/**
 * Step owner passport photo size one preset down (-1) or up (+1).
 */
export function stepOwnerPhotoSize(current: number | undefined, direction: -1 | 1): OwnerPhotoSizePx {
  const snapped = snapOwnerPhotoSize(current);
  const idx = OWNER_PHOTO_SIZE_PRESETS.findIndex((p) => p.px === snapped);
  const safeIdx = idx === -1 ? 1 : idx;
  const nextIdx = Math.min(OWNER_PHOTO_SIZE_PRESETS.length - 1, Math.max(0, safeIdx + direction));
  return OWNER_PHOTO_SIZE_PRESETS[nextIdx].px;
}

/**
 * Normalize a phone number string into international digits suitable for wa.me links.
 * Converts standard Nigerian local numbers (e.g. 08031234567 -> 2348031234567).
 * Returns null if the number is missing or clearly invalid.
 */
export function normalizeWhatsAppDigits(phone?: string): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (!trimmed) return null;

  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  // Handle international prefix "00" (e.g., 00234...)
  if (digits.startsWith('00') && digits.length > 9) {
    digits = digits.slice(2);
  }
  // Handle Nigerian local 11-digit mobile numbers starting with 0 (070/080/081/090/091 etc.)
  else if (digits.startsWith('0') && digits.length === 11) {
    digits = `234${digits.slice(1)}`;
  }

  if (digits.length < 7 || digits.length > 15) {
    return null;
  }
  return digits;
}

/**
 * Build a direct WhatsApp chat URL (https://wa.me/...) for the System Owner's phone.
 */
export function buildWhatsAppSupportUrl(phone?: string, prefillText?: string): string | null {
  const digits = normalizeWhatsAppDigits(phone);
  if (!digits) return null;
  const base = `https://wa.me/${digits}`;
  const cleanText = prefillText?.trim();
  if (!cleanText) return base;
  return `${base}?text=${encodeURIComponent(cleanText.slice(0, 400))}`;
}

export interface ContactReplyLink {
  kind: 'whatsapp' | 'email';
  href: string;
  label: string;
}

/**
 * Detect whether a visitor's optional contact string is an email or phone number
 * so the System Owner can reply with one click.
 */
export function detectContactReplyLink(
  contact?: string,
  replyPrefill?: string
): ContactReplyLink | null {
  const clean = contact?.trim();
  if (!clean) return null;

  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    const subject = encodeURIComponent('SmartReport Support Reply');
    const body = replyPrefill ? `&body=${encodeURIComponent(replyPrefill)}` : '';
    return {
      kind: 'email',
      href: `mailto:${clean}?subject=${subject}${body}`,
      label: 'Reply via Email',
    };
  }

  const wa = buildWhatsAppSupportUrl(clean, replyPrefill);
  if (wa) {
    return {
      kind: 'whatsapp',
      href: wa,
      label: 'Reply on WhatsApp',
    };
  }

  return null;
}

export interface DirectMessageValidationResult {
  valid: boolean;
  error?: string;
  cleaned: {
    senderName: string;
    senderContact: string;
    message: string;
  };
}

export function validateDirectMessageInput(input: {
  senderName: string;
  senderContact?: string;
  message: string;
}): DirectMessageValidationResult {
  const senderName = input.senderName.trim();
  const senderContact = (input.senderContact ?? '').trim();
  const message = input.message.trim();

  if (senderName.length < 2) {
    return {
      valid: false,
      error: 'Please enter your name (at least 2 characters).',
      cleaned: { senderName, senderContact, message },
    };
  }
  if (senderName.length > DIRECT_MESSAGE_MAX_NAME) {
    return {
      valid: false,
      error: `Name must be ${DIRECT_MESSAGE_MAX_NAME} characters or fewer.`,
      cleaned: { senderName, senderContact, message },
    };
  }
  if (senderContact.length > DIRECT_MESSAGE_MAX_CONTACT) {
    return {
      valid: false,
      error: `Phone or email must be ${DIRECT_MESSAGE_MAX_CONTACT} characters or fewer.`,
      cleaned: { senderName, senderContact, message },
    };
  }
  if (message.length < 2) {
    return {
      valid: false,
      error: 'Please enter a short message before sending.',
      cleaned: { senderName, senderContact, message },
    };
  }
  if (message.length > DIRECT_MESSAGE_MAX_BODY) {
    return {
      valid: false,
      error: `Message must be ${DIRECT_MESSAGE_MAX_BODY} characters or fewer.`,
      cleaned: { senderName, senderContact, message },
    };
  }

  return {
    valid: true,
    cleaned: { senderName, senderContact, message },
  };
}

export function countUnreadOwnerMessages(messages: Array<{ status: string }>): number {
  let count = 0;
  for (const m of messages) {
    if (m.status === 'Unread') count += 1;
  }
  return count;
}
