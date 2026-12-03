import type { Service, ServiceCategory } from '@/types/booking';

const CATEGORIES: ServiceCategory[] = ['makeup', 'hair', 'bridal', 'dress_rental', 'thobe_rental'];
type ServiceFields = Pick<
  Service,
  | 'title'
  | 'category'
  | 'durationMinutes'
  | 'bufferMinutes'
  | 'fullPrice'
  | 'depositAmount'
  | 'imageUrl'
  | 'description'
  | 'isActive'
>;

function isText(value: unknown, maximum: number): value is string {
  return typeof value === 'string' && value.length <= maximum;
}

function isNumber(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

export function serviceData(body: Record<string, unknown>, creating: true): ServiceFields | null;
export function serviceData(body: Record<string, unknown>, creating: false): Partial<ServiceFields> | null;
export function serviceData(body: Record<string, unknown>, creating: boolean): ServiceFields | Partial<ServiceFields> | null;
export function serviceData(body: Record<string, unknown>, creating: boolean): ServiceFields | Partial<ServiceFields> | null {
  const data: Partial<ServiceFields> = {};
  const setText = (key: 'title' | 'imageUrl' | 'description', max: number) => {
    const value = body[key];
    if (value === undefined && !creating) return true;
    if (!isText(value, max) || (key === 'title' && !value.trim())) return false;
    data[key] = value.trim();
    return true;
  };
  if (!setText('title', 128) || !setText('imageUrl', 2048) || !setText('description', 4096)) return null;

  if (body.category !== undefined || creating) {
    if (!CATEGORIES.includes(body.category as ServiceCategory)) return null;
    data.category = body.category as ServiceCategory;
  }
  for (const [key, min, max] of [
    ['durationMinutes', 1, 720],
    ['bufferMinutes', 0, 240],
    ['fullPrice', 0, 1000000000],
    ['depositAmount', 0, 1000000000],
  ] as const) {
    const value = body[key];
    if (value === undefined && !creating) continue;
    if (!isNumber(value, min, max)) return null;
    data[key] = value;
  }
  if (data.fullPrice !== undefined && data.depositAmount !== undefined && data.depositAmount > data.fullPrice) return null;
  if (body.isActive !== undefined || creating) {
    if (creating && body.isActive === undefined) data.isActive = true;
    else if (typeof body.isActive !== 'boolean') return null;
    else data.isActive = body.isActive;
  }
  if (creating) {
    if (
      data.title === undefined ||
      data.category === undefined ||
      data.durationMinutes === undefined ||
      data.bufferMinutes === undefined ||
      data.fullPrice === undefined ||
      data.depositAmount === undefined ||
      data.imageUrl === undefined ||
      data.description === undefined ||
      data.isActive === undefined
    ) return null;
    return {
      title: data.title,
      category: data.category,
      durationMinutes: data.durationMinutes,
      bufferMinutes: data.bufferMinutes,
      fullPrice: data.fullPrice,
      depositAmount: data.depositAmount,
      imageUrl: data.imageUrl,
      description: data.description,
      isActive: data.isActive,
    };
  }
  return data;
}
