import { notFound } from 'next/navigation';
import { BRANDS, getBrandBySlug } from '@/config';
import Storefront from '@/components/Storefront';

export function generateStaticParams() {
  return Object.keys(BRANDS).map((brandSlug) => ({ brandSlug }));
}

export default async function BrandPage({
  params,
}: {
  params: Promise<{ brandSlug: string }>;
}) {
  const { brandSlug } = await params;
  const brand = getBrandBySlug(brandSlug);
  if (!brand) notFound();

  return <Storefront brand={brand} />;
}
