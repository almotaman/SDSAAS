import 'server-only';
import { GoogleGenAI, Type, type Schema } from '@google/genai';
import type { Models } from 'node-appwrite';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import type { Booking } from '@/types/booking';

export interface VerifyDepositReceiptInput {
  imageBuffer: Buffer;
  mimeType: string;
  expectedAmount: number;
  currency: 'EGP' | 'SDG';
  bookingCreatedAt: string;
  studioPaymentHandles: {
    instapay?: string;
    vodafoneCash?: string;
    bankak?: string;
  };
  bookingId?: string;
}

interface ReceiptAnalysis {
  isValidReceipt: boolean;
  isSuccessfulTransfer: boolean;
  extractedAmount: number | null;
  extractedCurrency: 'EGP' | 'SDG' | 'UNKNOWN';
  amountMatches: boolean;
  recipientMatches: boolean;
  timestampIsAfterBooking: boolean;
  transactionRef: string | null;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
}

const receiptSchema: Schema = {
  type: Type.OBJECT,
  properties: {
    isValidReceipt: { type: Type.BOOLEAN },
    isSuccessfulTransfer: { type: Type.BOOLEAN },
    extractedAmount: { type: Type.NUMBER, nullable: true },
    extractedCurrency: { type: Type.STRING, format: 'enum', enum: ['EGP', 'SDG', 'UNKNOWN'] },
    amountMatches: { type: Type.BOOLEAN },
    recipientMatches: { type: Type.BOOLEAN },
    timestampIsAfterBooking: { type: Type.BOOLEAN },
    transactionRef: { type: Type.STRING, nullable: true },
    confidence: { type: Type.STRING, format: 'enum', enum: ['high', 'medium', 'low'] },
    reason: { type: Type.STRING },
  },
  required: [
    'isValidReceipt', 'isSuccessfulTransfer', 'extractedAmount', 'extractedCurrency',
    'amountMatches', 'recipientMatches', 'timestampIsAfterBooking', 'transactionRef', 'confidence', 'reason',
  ],
  propertyOrdering: [
    'isValidReceipt', 'isSuccessfulTransfer', 'extractedAmount', 'extractedCurrency',
    'amountMatches', 'recipientMatches', 'timestampIsAfterBooking', 'transactionRef', 'confidence', 'reason',
  ],
};

function parseAnalysis(text: string | undefined): ReceiptAnalysis {
  if (!text) throw new Error('Gemini returned an empty receipt analysis.');
  const parsed = JSON.parse(text) as ReceiptAnalysis;
  if (
    typeof parsed.isValidReceipt !== 'boolean' ||
    typeof parsed.isSuccessfulTransfer !== 'boolean' ||
    typeof parsed.amountMatches !== 'boolean' ||
    typeof parsed.recipientMatches !== 'boolean' ||
    typeof parsed.timestampIsAfterBooking !== 'boolean' ||
    !['EGP', 'SDG', 'UNKNOWN'].includes(parsed.extractedCurrency) ||
    !['high', 'medium', 'low'].includes(parsed.confidence) ||
    typeof parsed.reason !== 'string'
  ) throw new Error('Gemini returned an invalid receipt analysis.');
  return parsed;
}

async function analyze(input: VerifyDepositReceiptInput): Promise<ReceiptAnalysis> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Automatic receipt verification is unavailable because GEMINI_API_KEY is not configured. No automatic approval was made; please have the studio review this receipt manually.');
  }
  const ai = new GoogleGenAI({ apiKey });
  const prompt = [
    'Verify this image as evidence of a completed bank or mobile-wallet transfer. Do not infer unreadable values.',
    'Reject QR codes, barcodes, logos, banners, flyers, random photos, and any non-receipt image. Also reject screenshots that do not clearly show a completed transfer confirmation with amount, currency, recipient details, successful status, and a timestamp or transaction reference.',
    'For any QR code, barcode, non-receipt, incomplete screenshot, or unclear transfer, set isValidReceipt=false, isSuccessfulTransfer=false, confidence="low", and explain the missing proof in reason.',
    `Expected amount: ${input.expectedAmount} ${input.currency}.`,
    `Booking created at (ISO 8601): ${input.bookingCreatedAt}. The transfer timestamp must be strictly after this time.`,
    `Studio payment handles: ${JSON.stringify(input.studioPaymentHandles)}. Recipient must match one of these handles or the clearly corresponding account holder.`,
    'Set each match boolean only when the receipt visibly supports it. Mark confidence high only when all key fields are clearly legible.',
    'Use UNKNOWN currency when not legible or not EGP/SDG. Return only the requested JSON object.',
  ].join('\n');
  const imagePart = { inlineData: { mimeType: input.mimeType, data: input.imageBuffer.toString('base64') } };
  const config = { responseMimeType: 'application/json', responseSchema: receiptSchema };
  try {
    const primary = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [{ role: 'user', parts: [{ text: prompt }, imagePart] }],
      config,
    });
    return parseAnalysis(primary.text);
  } catch (primaryError) {
    try {
      const fallback = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: [{ role: 'user', parts: [{ text: prompt }, imagePart] }],
        config,
      });
      return parseAnalysis(fallback.text);
    } catch (fallbackError) {
      const primaryMessage = (primaryError instanceof Error ? primaryError.message : String(primaryError)).slice(0, 300);
      const fallbackMessage = (fallbackError instanceof Error ? fallbackError.message : String(fallbackError)).slice(0, 300);
      const diagnostic = `Automatic receipt verification failed. Primary model (gemini-3.5-flash-lite): ${primaryMessage}; fallback model (gemini-3.8-flash): ${fallbackMessage}. No automatic approval was made; please have the studio review this receipt manually.`;
      console.error('[aiReceiptVerifier] Both Gemini receipt verification attempts failed.', {
        primaryModel: 'gemini-3.5-flash-lite',
        primaryError: primaryMessage,
        fallbackModel: 'gemini-3.8-flash',
        fallbackError: fallbackMessage,
      });
      throw new Error(diagnostic);
    }
  }
}

function truncateCodePoints(value: string, maxCodePoints: number): string {
  const chars = Array.from(value);
  return chars.length <= maxCodePoints ? value : chars.slice(0, maxCodePoints).join('');
}

export async function verifyDepositReceiptWithAI(input: VerifyDepositReceiptInput): Promise<{
  approved: boolean;
  transactionRef: string | null;
  note: string;
  userMessage: string;
}> {
  let analysis: ReceiptAnalysis;
  try {
    analysis = await analyze(input);
  } catch (error) {
    const note = error instanceof Error
      ? error.message
      : 'Automatic receipt verification failed. No automatic approval was made; please have the studio review this receipt manually.';
    console.error('[aiReceiptVerifier] Receipt was not auto-approved because verification failed.', {
      bookingId: input.bookingId,
      error: note,
    });
    return {
      approved: false,
      transactionRef: null,
      note: truncateCodePoints(note, 1000),
      userMessage: 'We could not verify the transfer automatically.',
    };
  }

  const rawRef = analysis.transactionRef?.trim() || '';
  const transactionRef = rawRef ? truncateCodePoints(rawRef, 128) : null;
  let duplicate = false;
  if (transactionRef) {
    try {
      const { tablesDB, databaseId } = getAppwriteServerServices();
      const bookings = await listAllRows<Booking & Models.Row>(tablesDB, databaseId, 'bookings', []);
      duplicate = bookings.some((booking) =>
        booking.$id !== input.bookingId &&
        booking.depositTransactionRef?.trim().toLowerCase() === transactionRef.toLowerCase() &&
        (booking.bookingStatus === 'confirmed' || booking.bookingStatus === 'checked_in'),
      );
    } catch {
      return {
        approved: false,
        transactionRef,
        note: 'Could not check whether this transaction reference was used before.',
        userMessage: 'We could not verify the transfer automatically.',
      };
    }
  }

  const approved = Boolean(
    !duplicate &&
    transactionRef !== null &&
    transactionRef.length > 0 &&
    analysis.isValidReceipt &&
    analysis.isSuccessfulTransfer &&
    analysis.extractedCurrency === input.currency &&
    analysis.amountMatches &&
    analysis.recipientMatches &&
    analysis.timestampIsAfterBooking &&
    analysis.confidence === 'high',
  );
  const note = duplicate
    ? 'This transaction reference has already been used on a confirmed booking.'
    : analysis.reason;
  const userMessage = duplicate
    ? 'Transaction reference could not be verified.'
    : !analysis.isValidReceipt || !analysis.isSuccessfulTransfer
      ? 'The image does not appear to be a valid transfer receipt.'
      : !analysis.amountMatches || !analysis.recipientMatches || analysis.extractedCurrency !== input.currency
        ? 'Transfer amount or recipient details did not match.'
        : !transactionRef || !analysis.timestampIsAfterBooking || analysis.confidence !== 'high'
          ? 'Transaction reference could not be verified.'
          : 'We could not verify the transfer automatically.';
  return { approved, transactionRef, note: truncateCodePoints(note, 1000), userMessage };
}
