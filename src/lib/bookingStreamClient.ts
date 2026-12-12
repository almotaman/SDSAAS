import type { BookingProgressEvent, BookingProgressStep } from '@/lib/bookingProgress';

export const MAX_RECEIPT_SIZE = 20 * 1024 * 1024;
export const RECEIPT_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'avif',
  'heic',
  'bmp',
  'tif',
  'tiff',
  'pdf',
]);

export interface BookingApiResponse {
  bookingId: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  totalPrice: number;
  depositRequired: number;
  totalDurationMinutes?: number;
  serviceIds?: string[];
  serviceTitles?: string[];
  specialistName?: string;
  currency?: 'EGP' | 'SDG';
  locationMode: 'studio' | 'home';
  depositStatus: 'unpaid' | 'pending_review' | 'verified';
  bookingStatus: 'pending' | 'confirmed';
  verificationMessage?: string;
  receiptOutcome: 'verified' | 'rejected' | 'manual_review' | 'unverified' | 'none';
  receiptAccessToken: string;
  paymentShareToken?: string;
  paymentShareUrl?: string;
  qrPassUrl?: string;
  qrDataUrl?: string;
}

export class BookingRequestError extends Error {
  constructor(message: string, readonly uncertain: boolean) {
    super(message);
  }
}

export function validateClientReceiptFile(file: File | undefined): string | null {
  if (!file) return null;
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (
    !extension ||
    !RECEIPT_EXTENSIONS.has(extension) ||
    (file.type !== 'application/pdf' && !file.type.startsWith('image/'))
  ) {
    return 'Upload a supported image format or PDF receipt.';
  }
  if (file.size > MAX_RECEIPT_SIZE) {
    return 'The receipt must be 20 MB or smaller.';
  }
  return null;
}

export function getLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function postBookingWithProgress<T>(
  url: string,
  body: FormData,
  onProgress: (step: BookingProgressStep) => void,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { method: 'POST', body });
  } catch {
    throw new BookingRequestError(
      'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.',
      true,
    );
  }

  if (!response.headers.get('content-type')?.includes('application/x-ndjson')) {
    const result = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (!response.ok) throw new BookingRequestError(result.error ?? 'We could not complete this request.', false);
    return result;
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new BookingRequestError(
      'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.',
      true,
    );
  }

  const decoder = new TextDecoder();
  let buffered = '';
  let result: T | undefined;
  let failure: Extract<BookingProgressEvent, { type: 'error' }> | undefined;

  const processLine = (line: string) => {
    if (!line.trim()) return;
    let event: BookingProgressEvent;
    try {
      event = JSON.parse(line) as BookingProgressEvent;
    } catch {
      throw new BookingRequestError(
        'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.',
        true,
      );
    }
    if (event.type === 'progress') onProgress(event.step);
    else if (event.type === 'result') result = event.data as T;
    else failure = event;
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffered += decoder.decode(value, { stream: !done });
      const lines = buffered.split('\n');
      buffered = lines.pop() ?? '';
      lines.forEach(processLine);
      if (done) break;
    }
    processLine(buffered);
  } catch (streamError) {
    if (streamError instanceof BookingRequestError) throw streamError;
    throw new BookingRequestError(
      'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.',
      true,
    );
  }

  if (failure) throw new BookingRequestError(failure.message, failure.uncertain);
  if (result === undefined) {
    throw new BookingRequestError(
      'We could not confirm the result. Your booking or receipt may already have been received; please contact the studio before trying again.',
      true,
    );
  }
  return result;
}
