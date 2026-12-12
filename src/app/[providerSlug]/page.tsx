import { notFound } from 'next/navigation';
import ProviderExperience from '@/components/ProviderExperience';
import StorefrontAccountStrip from '@/components/StorefrontAccountStrip';
import { isValidProviderSlug } from '@/lib/providerSlug';
import { getCachedProviderCatalog } from '@/lib/publicCache';

export const revalidate = 60;

export default async function BrandPage({
  params,
}: {
  params: Promise<{ providerSlug: string }>;
}) {
  const { providerSlug } = await params;
  if (!isValidProviderSlug(providerSlug)) notFound();
  const catalog = await getCachedProviderCatalog(providerSlug);
  if (!catalog) notFound();
  return (
    <>
      <StorefrontAccountStrip />
      <ProviderExperience providerSlug={providerSlug} initialCatalog={catalog} />
    </>
  );
}
