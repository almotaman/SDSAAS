export const PAYMENT_SHARE_TOKEN_PREFIX = 'pay_';

const SAFE_SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{12,96}$/;

export function sanitizePaymentShareToken(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !SAFE_SHARE_TOKEN_PATTERN.test(trimmed)) return null;
  return trimmed;
}

export function buildPublicPaymentShareUrl(
  shareToken: string,
  origin = 'https://www.zahya.tech',
): string {
  const safe = sanitizePaymentShareToken(shareToken);
  if (!safe) return '';
  const cleanOrigin = origin.trim().replace(/\/+$/, '') || 'https://www.zahya.tech';
  return `${cleanOrigin}/pay/${encodeURIComponent(safe)}`;
}

export function buildPaymentShareWhatsappUrl(input: {
  shareUrl: string;
  amountText?: string;
  studioName?: string;
  serviceTitle?: string;
  lang?: 'ar' | 'en';
}): string {
  const cleanUrl = input.shareUrl.trim();
  if (!cleanUrl) return '';
  const isAr = (input.lang ?? 'ar') === 'ar';
  const lines = isAr
    ? [
        `💳 رابط دفع عربون الحجز${input.studioName ? ` لدى ${input.studioName}` : ''}`,
        ...(input.serviceTitle ? [`✨ الخدمة: ${input.serviceTitle}`] : []),
        ...(input.amountText ? [`💰 المطلوب: ${input.amountText}`] : []),
        `افتح الرابط ده وحوّل العربون وارفع صورة التحويل للتأكيد الفوري 👇`,
        cleanUrl,
      ]
    : [
        `💳 Booking Deposit Payment Link${input.studioName ? ` — ${input.studioName}` : ''}`,
        ...(input.serviceTitle ? [`✨ Service: ${input.serviceTitle}`] : []),
        ...(input.amountText ? [`💰 Deposit Due: ${input.amountText}`] : []),
        `Open the link below, transfer the deposit, and upload the receipt screenshot for instant confirmation 👇`,
        cleanUrl,
      ];
  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}
