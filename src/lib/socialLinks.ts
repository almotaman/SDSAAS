export function normalizeInstagramHandle(value: string): string {
  let handle = value.trim();
  handle = handle.replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '');
  handle = handle.split(/[?#]/, 1)[0].replace(/\/+$/, '').replace(/^@+/, '').trim();
  return /^[A-Za-z0-9._]{1,30}$/.test(handle) ? handle : '';
}

export function normalizeWhatsappDigits(value: string): string {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('2490')) digits = `249${digits.slice(4)}`;
  if (digits.startsWith('2001')) digits = `20${digits.slice(3)}`;
  if (digits.startsWith('0')) {
    if (digits.startsWith('09')) return `249${digits.slice(1)}`;
    if (digits.startsWith('01')) return `20${digits.slice(1)}`;
  }
  return digits;
}
