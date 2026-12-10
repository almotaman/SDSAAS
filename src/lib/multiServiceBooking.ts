import type { Provider, Service } from '@/types/booking';

const APPWRITE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/;

// Kept self-contained (type-only imports) so Node's strip-types test runner executes directly.
function isSafeId(value: string): boolean {
  return APPWRITE_ID_PATTERN.test(value);
}

function calcDepositAmount(fullPrice: number, depositPercent: number): number {
  const safePrice = Number.isFinite(fullPrice) && fullPrice >= 0 ? fullPrice : 0;
  const safePct = Number.isFinite(depositPercent) && depositPercent >= 0 ? Math.min(100, depositPercent) : 0;
  return Math.round((safePrice * (safePct / 100) + Number.EPSILON) * 100) / 100;
}

function getServicePriceLines(
  provider: Provider,
  service: Service,
): Array<{ currency: 'EGP' | 'SDG'; amount: number }> {
  const mode = service.currencyMode || provider.currencyMode || 'SDG';
  const legacy = Number(service.fullPrice) || 0;
  const egp = Number(service.priceEgp) || (mode === 'EGP' || mode === 'BOTH' ? legacy : 0);
  const sdg = Number(service.priceSdg) || (mode === 'SDG' || mode === 'BOTH' ? legacy : 0);
  if (mode === 'BOTH') {
    return [
      { currency: 'EGP', amount: egp },
      { currency: 'SDG', amount: sdg },
    ];
  }
  const currency: 'EGP' | 'SDG' = mode === 'EGP' ? 'EGP' : 'SDG';
  return [{ currency, amount: currency === 'EGP' ? egp : sdg }];
}

export const MAX_BOOKING_SERVICES = 10;
export const MAX_BOOKING_NOTES_LENGTH = 4096;

export interface PublicSpecialist {
  $id: string;
  name: string;
  role?: string;
}

export interface CurrencySummaryLine {
  currency: 'EGP' | 'SDG';
  totalPrice: number;
  depositRequired: number;
  balanceDue: number;
}

export interface MultiServiceQuote {
  services: Service[];
  serviceIds: string[];
  primaryServiceId: string;
  titlesSummary: string;
  totalDurationMinutes: number;
  combinedBufferMinutes: number;
  totalPrice: number;
  depositRequired: number;
  balanceDue: number;
  currency?: 'EGP' | 'SDG';
}

export interface ParsedBookingNotes {
  serviceIds: string[];
  serviceNames: string[];
  totalDurationMinutes?: number;
  specialistName?: string;
  specialistId?: string;
  telegramCurrency?: 'EGP' | 'SDG';
  onSiteFeeNote?: string;
  extraDetails?: string[];
  clientNotes?: string;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatDurationLabel(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) return `${safe}m`;
  const hours = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${hours}h` : `${hours}h ${rem}m`;
}

export function sanitizeSelectedServiceIds(
  rawServiceIds: unknown,
  fallbackServiceId?: unknown,
): { ok: true; ids: string[] } | { ok: false; error: string } {
  const candidates: string[] = [];

  const pushRaw = (item: unknown) => {
    if (typeof item !== 'string') return;
    const trimmed = item.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (Array.isArray(parsed)) {
          for (const entry of parsed) {
            if (typeof entry === 'string' && entry.trim()) candidates.push(entry.trim());
          }
          return;
        }
      } catch {
        // Fall through to invalid ID handling below.
      }
    }
    if (trimmed.includes(',')) {
      for (const part of trimmed.split(',')) {
        const clean = part.trim();
        if (clean) candidates.push(clean);
      }
      return;
    }
    candidates.push(trimmed);
  };

  if (Array.isArray(rawServiceIds)) {
    for (const item of rawServiceIds) pushRaw(item);
  } else {
    pushRaw(rawServiceIds);
  }

  if (candidates.length === 0 && fallbackServiceId !== undefined) {
    pushRaw(fallbackServiceId);
  }

  const deduped = [...new Set(candidates)];
  if (deduped.length === 0) {
    return { ok: false, error: 'Choose at least one active service.' };
  }
  if (deduped.length > MAX_BOOKING_SERVICES) {
    return { ok: false, error: `You can combine up to ${MAX_BOOKING_SERVICES} services per booking.` };
  }
  if (deduped.some((id) => !isSafeId(id))) {
    return { ok: false, error: 'One or more selected services are invalid.' };
  }

  return { ok: true, ids: deduped };
}

export function parseServiceIdsFromSearchParams(
  searchParams: URLSearchParams,
): { ok: true; ids: string[] } | { ok: false; error: string } {
  const repeated = searchParams.getAll('serviceIds');
  const legacySingle = searchParams.getAll('serviceId');
  const combined = [...repeated, ...legacySingle];
  return sanitizeSelectedServiceIds(combined.length > 0 ? combined : undefined);
}

export function resolveSelectedServices(
  providerId: string,
  providerServices: Service[],
  requestedIds: string[],
): Service[] | null {
  const byId = new Map<string, Service>();
  for (const service of providerServices) {
    if (service.providerId === providerId && service.isActive) {
      byId.set(service.$id, service);
    }
  }

  const resolved: Service[] = [];
  for (const id of requestedIds) {
    const match = byId.get(id);
    if (!match) return null;
    resolved.push(match);
  }
  return resolved.length > 0 ? resolved : null;
}

export function computeServiceDeposit(
  provider: Provider,
  service: Service,
  servicePrice: number,
): number {
  const safePrice = Math.max(0, Number.isFinite(servicePrice) ? servicePrice : 0);
  const rawDeposit =
    service.depositAmount > 0
      ? service.depositAmount
      : calcDepositAmount(safePrice, provider.depositPercent);
  return roundMoney(Math.min(safePrice, Math.max(0, rawDeposit)));
}

export function resolveAvailableCurrencyLines(
  provider: Provider,
  selectedServices: Service[],
): CurrencySummaryLine[] {
  if (selectedServices.length === 0) return [];
  const candidates: Array<'EGP' | 'SDG'> = ['EGP', 'SDG'];
  const lines: CurrencySummaryLine[] = [];

  for (const currency of candidates) {
    let supportedByAll = true;
    let totalPrice = 0;
    let depositRequired = 0;

    for (const service of selectedServices) {
      const match = getServicePriceLines(provider, service).find((line) => line.currency === currency);
      if (!match) {
        supportedByAll = false;
        break;
      }
      const price = Math.max(0, Number(match.amount) || 0);
      totalPrice += price;
      depositRequired += computeServiceDeposit(provider, service, price);
    }

    if (supportedByAll) {
      const roundedTotal = roundMoney(totalPrice);
      const roundedDeposit = roundMoney(Math.min(roundedTotal, depositRequired));
      lines.push({
        currency,
        totalPrice: roundedTotal,
        depositRequired: roundedDeposit,
        balanceDue: roundMoney(Math.max(0, roundedTotal - roundedDeposit)),
      });
    }
  }

  if (lines.length > 0) return lines;

  // Fallback if selected services have disjoint currency modes: compute from authoritative fullPrice.
  const fallbackCurrency: 'EGP' | 'SDG' = provider.currencyMode === 'EGP' ? 'EGP' : 'SDG';
  let totalPrice = 0;
  let depositRequired = 0;
  for (const service of selectedServices) {
    const price = Math.max(0, Number(service.fullPrice) || 0);
    totalPrice += price;
    depositRequired += computeServiceDeposit(provider, service, price);
  }
  const roundedTotal = roundMoney(totalPrice);
  const roundedDeposit = roundMoney(Math.min(roundedTotal, depositRequired));
  return [
    {
      currency: fallbackCurrency,
      totalPrice: roundedTotal,
      depositRequired: roundedDeposit,
      balanceDue: roundMoney(Math.max(0, roundedTotal - roundedDeposit)),
    },
  ];
}

export function computeMultiServiceQuote(
  provider: Provider,
  selectedServices: Service[],
  preferredCurrency?: 'EGP' | 'SDG',
): MultiServiceQuote {
  if (selectedServices.length === 0) {
    throw new Error('Choose at least one active service.');
  }

  let totalPrice = 0;
  let depositRequired = 0;

  for (const service of selectedServices) {
    let unitPrice: number;
    if (preferredCurrency) {
      const match = getServicePriceLines(provider, service).find(
        (line) => line.currency === preferredCurrency,
      );
      if (!match) {
        throw new Error(`Service "${service.title}" is not priced in ${preferredCurrency}.`);
      }
      unitPrice = Math.max(0, Number(match.amount) || 0);
    } else {
      unitPrice = Math.max(0, Number(service.fullPrice) || 0);
    }

    totalPrice += unitPrice;
    depositRequired += computeServiceDeposit(provider, service, unitPrice);
  }

  const roundedTotal = roundMoney(totalPrice);
  const roundedDeposit = roundMoney(Math.min(roundedTotal, depositRequired));
  const totalDurationMinutes = selectedServices.reduce(
    (sum, item) => sum + Math.max(1, Math.round(item.durationMinutes)),
    0,
  );
  const combinedBufferMinutes = selectedServices.reduce(
    (max, item) => Math.max(max, Math.max(0, Math.round(item.bufferMinutes || 0))),
    0,
  );

  return {
    services: selectedServices,
    serviceIds: selectedServices.map((item) => item.$id),
    primaryServiceId: selectedServices[0].$id,
    titlesSummary: selectedServices.map((item) => item.title).join(' + '),
    totalDurationMinutes,
    combinedBufferMinutes,
    totalPrice: roundedTotal,
    depositRequired: roundedDeposit,
    balanceDue: roundMoney(Math.max(0, roundedTotal - roundedDeposit)),
    ...(preferredCurrency ? { currency: preferredCurrency } : {}),
  };
}

export function buildCompositeSlotService(selectedServices: Service[]): Service {
  const first = selectedServices[0];
  if (!first) {
    throw new Error('Choose at least one active service.');
  }
  const totalDurationMinutes = selectedServices.reduce(
    (sum, item) => sum + Math.max(1, Math.round(item.durationMinutes)),
    0,
  );
  const combinedBufferMinutes = selectedServices.reduce(
    (max, item) => Math.max(max, Math.max(0, Math.round(item.bufferMinutes || 0))),
    0,
  );

  return {
    ...first,
    durationMinutes: totalDurationMinutes,
    bufferMinutes: combinedBufferMinutes,
    isActive: true,
  };
}

const RESERVED_NOTE_LINE_PREFIX =
  /^(?:services|service ids|duration|specialist|telegram currency|options|on-site fee|intake|client notes)\s*:/i;

export function sanitizeClientNote(raw: string): string {
  const cleaned = raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .split(/\r?\n/)
    .map((line) => (RESERVED_NOTE_LINE_PREFIX.test(line.trim()) ? `Note: ${line.trim()}` : line))
    .join('\n')
    .trim();
  return cleaned.slice(0, 2000);
}

export function formatBookingNotes(input: {
  services: Service[];
  totalDurationMinutes: number;
  specialist?: PublicSpecialist;
  clientNotes?: string;
  telegramCurrency?: 'EGP' | 'SDG';
  itemSummaries?: string[];
  onSiteFeeNote?: string;
  intakeAnswers?: Array<{ question: string; answer: string }>;
}): string | undefined {
  const cleanNotes = input.clientNotes ? sanitizeClientNote(input.clientNotes) : '';
  const hasExtras =
    Boolean(input.itemSummaries?.some((line) => line.trim())) ||
    Boolean(input.onSiteFeeNote?.trim()) ||
    Boolean(input.intakeAnswers?.length);
  const hasStructuredMeta =
    input.services.length > 1 ||
    Boolean(input.specialist) ||
    Boolean(input.telegramCurrency) ||
    hasExtras;

  if (!hasStructuredMeta) {
    return cleanNotes || undefined;
  }

  const lines: string[] = [];
  if (input.services.length > 0) {
    const names = input.services
      .map((s) => `${s.title.replace(/\|/g, '/').trim()} (${s.durationMinutes}m)`)
      .join(' | ');
    lines.push(`Services: ${names}`);
    lines.push(`Service IDs: ${input.services.map((s) => s.$id).join(',')}`);
    lines.push(`Duration: ${input.totalDurationMinutes} min`);
  }
  if (input.specialist) {
    const cleanName = input.specialist.name.replace(/[\[\]\r\n]/g, ' ').trim();
    lines.push(`Specialist: ${cleanName} [${input.specialist.$id}]`);
  }
  if (input.telegramCurrency) {
    // Keep exact format expected by Telegram webhook receipt verifier.
    lines.push(`Telegram currency: ${input.telegramCurrency}`);
  }
  if (input.itemSummaries && input.itemSummaries.length > 0) {
    const cleaned = input.itemSummaries
      .map((s) => s.replace(/[\r\n]/g, ' ').trim())
      .filter(Boolean);
    if (cleaned.length > 0) {
      lines.push(`Options: ${cleaned.join(' ; ')}`);
    }
  }
  if (input.onSiteFeeNote?.trim()) {
    lines.push(`On-site fee: ${input.onSiteFeeNote.replace(/[\r\n]/g, ' ').trim()}`);
  }
  if (input.intakeAnswers && input.intakeAnswers.length > 0) {
    for (const pair of input.intakeAnswers) {
      const q = pair.question.replace(/[\r\n]/g, ' ').trim().slice(0, 120);
      const a = pair.answer.replace(/[\r\n]/g, ' ').trim().slice(0, 240);
      if (q && a) lines.push(`Intake: ${q} => ${a}`);
    }
  }
  if (cleanNotes) {
    lines.push(`Client notes: ${cleanNotes}`);
  }

  const joined = lines.join('\n').trim();
  return joined.length > MAX_BOOKING_NOTES_LENGTH
    ? joined.slice(0, MAX_BOOKING_NOTES_LENGTH)
    : joined;
}

export function parseBookingNotes(
  rawNotes: string | undefined,
  providerServices: Service[] = [],
  fallbackServiceId?: string,
): ParsedBookingNotes {
  const result: ParsedBookingNotes = {
    serviceIds: [],
    serviceNames: [],
  };

  const trimmed = rawNotes?.trim() ?? '';
  if (!trimmed) {
    const fallback = fallbackServiceId
      ? providerServices.find((s) => s.$id === fallbackServiceId)
      : undefined;
    if (fallback) {
      result.serviceIds = [fallback.$id];
      result.serviceNames = [fallback.title];
    }
    return result;
  }

  const lines = trimmed.split(/\r?\n/);
  const freeLines: string[] = [];
  let hasStructuredPrefix = false;
  let inClientNotes = false;

  for (const line of lines) {
    if (!inClientNotes) {
      const servicesMatch = /^Services:\s*(.+)$/i.exec(line);
      if (servicesMatch) {
        hasStructuredPrefix = true;
        result.serviceNames = servicesMatch[1]
          .split(/\s*\|\s*/)
          .map((item) => item.replace(/\s*\(\d+m\)\s*$/, '').trim())
          .filter(Boolean);
        continue;
      }

      const idsMatch = /^Service IDs:\s*(.+)$/i.exec(line);
      if (idsMatch) {
        hasStructuredPrefix = true;
        result.serviceIds = idsMatch[1]
          .split(',')
          .map((id) => id.trim())
          .filter((id) => isSafeId(id));
        continue;
      }

      const durationMatch = /^Duration:\s*(\d+)\s*min$/i.exec(line);
      if (durationMatch) {
        hasStructuredPrefix = true;
        result.totalDurationMinutes = Number(durationMatch[1]);
        continue;
      }

      const specialistMatch = /^Specialist:\s*(.+?)(?:\s+\[([a-zA-Z0-9._-]+)\])?$/i.exec(line);
      if (specialistMatch) {
        hasStructuredPrefix = true;
        result.specialistName = specialistMatch[1].trim();
        if (specialistMatch[2] && isSafeId(specialistMatch[2])) {
          result.specialistId = specialistMatch[2];
        }
        continue;
      }

      const currencyMatch = /^Telegram currency:\s*(EGP|SDG)$/i.exec(line);
      if (currencyMatch) {
        hasStructuredPrefix = true;
        result.telegramCurrency = currencyMatch[1].toUpperCase() as 'EGP' | 'SDG';
        continue;
      }

      const optionsMatch = /^Options:\s*(.+)$/i.exec(line);
      if (optionsMatch) {
        hasStructuredPrefix = true;
        result.extraDetails = [...(result.extraDetails ?? []), ...optionsMatch[1].split(/\s*;\s*/).filter(Boolean)];
        continue;
      }

      const feeMatch = /^On-site fee:\s*(.+)$/i.exec(line);
      if (feeMatch) {
        hasStructuredPrefix = true;
        result.onSiteFeeNote = feeMatch[1].trim();
        continue;
      }

      const intakeMatch = /^Intake:\s*(.+)$/i.exec(line);
      if (intakeMatch) {
        hasStructuredPrefix = true;
        result.extraDetails = [...(result.extraDetails ?? []), intakeMatch[1].trim()];
        continue;
      }

      const notesMatch = /^Client notes:\s*(.*)$/i.exec(line);
      if (notesMatch) {
        hasStructuredPrefix = true;
        inClientNotes = true;
        if (notesMatch[1]) freeLines.push(notesMatch[1]);
        continue;
      }
    }

    freeLines.push(line);
  }

  if (!hasStructuredPrefix) {
    result.clientNotes = trimmed;
  } else if (freeLines.length > 0) {
    result.clientNotes = freeLines.join('\n').trim() || undefined;
  }

  if (result.serviceIds.length === 0 && fallbackServiceId && isSafeId(fallbackServiceId)) {
    result.serviceIds = [fallbackServiceId];
  }

  if (result.serviceNames.length === 0 && providerServices.length > 0) {
    result.serviceNames = result.serviceIds
      .map((id) => providerServices.find((s) => s.$id === id)?.title)
      .filter((title): title is string => Boolean(title));
  }

  return result;
}
