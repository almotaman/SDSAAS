import type { Booking, Provider, Service } from '../types/booking';

export type ReceiptOutcomeKind =
  | 'ai_approved'
  | 'manual_approved'
  | 'rejected'
  | 'pending_review';

export interface ReceiptStatsSummary {
  total: number;
  aiApproved: number;
  manualApproved: number;
  rejected: number;
  pendingReview: number;
  verifiedDepositByCurrency: {
    EGP: number;
    SDG: number;
  };
}

export interface AdminReceiptListItem {
  bookingId: string;
  clientName: string;
  clientWhatsapp: string;
  bookingDate: string;
  startTime: string;
  uploadedAt: string;
  serviceSummary: string;
  depositRequired: number;
  totalPrice: number;
  currency: 'EGP' | 'SDG';
  depositStatus: Booking['depositStatus'];
  bookingStatus: Booking['bookingStatus'];
  transactionRef: string;
  aiVerificationNote: string;
  outcome: ReceiptOutcomeKind;
}

export function classifyReceiptOutcome(
  booking: Pick<Booking, 'depositStatus' | 'aiVerificationNote' | 'depositReceiptUrl'>,
): ReceiptOutcomeKind {
  const note = (booking.aiVerificationNote ?? '').trim();
  const status = booking.depositStatus;

  if (status === 'verified') {
    if (note.startsWith('AI_APPROVED:')) return 'ai_approved';
    return 'manual_approved';
  }

  if (note.startsWith('AI_REJECTED:') || note.startsWith('MANUAL_REJECTED:')) {
    return 'rejected';
  }

  if (status === 'unpaid' && Boolean((booking.depositReceiptUrl ?? '').trim())) {
    return 'rejected';
  }

  return 'pending_review';
}

export function resolveReceiptCurrency(
  booking: Pick<Booking, 'notes' | 'serviceId'>,
  services: Service[],
  provider: Pick<Provider, 'currencyMode'>,
): 'EGP' | 'SDG' {
  let serviceIdsFromNotes: string[] = [];
  for (const line of (booking.notes ?? '').split(/\r?\n/)) {
    if (/^Client notes:/i.test(line)) break;
    const trimmed = line.trim();
    const match = /^Telegram currency:\s*(EGP|SDG)\b/i.exec(trimmed);
    if (match) {
      return match[1].toUpperCase() === 'EGP' ? 'EGP' : 'SDG';
    }
    const idsMatch = /^Service IDs:\s*(.+)$/i.exec(trimmed);
    if (idsMatch) {
      serviceIdsFromNotes = idsMatch[1]
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);
    }
  }
  const matchedService = services.find((s) => s.$id === booking.serviceId);
  if (matchedService?.currencyMode === 'EGP') return 'EGP';
  if (matchedService?.currencyMode === 'SDG') return 'SDG';

  const noteMatchedServices = serviceIdsFromNotes
    .map((id) => services.find((s) => s.$id === id))
    .filter((s): s is Service => Boolean(s));
  if (noteMatchedServices.some((s) => s.currencyMode === 'EGP')) return 'EGP';
  if (noteMatchedServices.some((s) => s.currencyMode === 'SDG')) return 'SDG';

  if (
    matchedService?.currencyMode === 'BOTH' ||
    noteMatchedServices.some((s) => s.currencyMode === 'BOTH')
  ) {
    return provider.currencyMode === 'SDG' ? 'SDG' : 'EGP';
  }
  return provider.currencyMode === 'EGP' ? 'EGP' : 'SDG';
}

export function summarizeReceipts(items: Pick<AdminReceiptListItem, 'outcome' | 'depositRequired' | 'currency'>[]): ReceiptStatsSummary {
  let aiApproved = 0;
  let manualApproved = 0;
  let rejected = 0;
  let pendingReview = 0;
  let egp = 0;
  let sdg = 0;

  for (const item of items) {
    if (item.outcome === 'ai_approved') {
      aiApproved++;
    } else if (item.outcome === 'manual_approved') {
      manualApproved++;
    } else if (item.outcome === 'rejected') {
      rejected++;
    } else {
      pendingReview++;
    }

    if (item.outcome === 'ai_approved' || item.outcome === 'manual_approved') {
      const amt = Number(item.depositRequired) || 0;
      if (item.currency === 'EGP') egp += amt;
      else sdg += amt;
    }
  }

  return {
    total: items.length,
    aiApproved,
    manualApproved,
    rejected,
    pendingReview,
    verifiedDepositByCurrency: {
      EGP: Math.round((egp + Number.EPSILON) * 100) / 100,
      SDG: Math.round((sdg + Number.EPSILON) * 100) / 100,
    },
  };
}

export function buildReceiptDownloadFilename(
  booking: Pick<Booking, '$id' | 'bookingDate' | 'depositTransactionRef' | 'clientName'>,
  mimeType: string,
): string {
  const ext = mimeType === 'application/pdf'
    ? 'pdf'
    : mimeType === 'image/png'
      ? 'png'
      : mimeType === 'image/webp'
        ? 'webp'
        : 'jpg';
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(booking.bookingDate) ? booking.bookingDate : 'receipt';
  const refRaw = (booking.depositTransactionRef || booking.$id).replace(/[^A-Za-z0-9_-]+/g, '').slice(0, 24) || 'file';
  return `zahya-receipt-${safeDate}-${refRaw}.${ext}`;
}
