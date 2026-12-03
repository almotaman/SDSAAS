import laylaGlam from './brands/layla-glam';
import noorAtelier from './brands/noor-atelier';
import type { BrandConfig } from './types';

export const BRANDS: Record<string, BrandConfig> = {
  [noorAtelier.slug]: noorAtelier,
  [laylaGlam.slug]: laylaGlam,
};

export function getBrandBySlug(slug: string): BrandConfig | undefined {
  return BRANDS[slug];
}
