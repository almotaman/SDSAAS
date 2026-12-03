import ProviderExperience from '@/components/ProviderExperience';

export default async function BrandPage({
  params,
}: {
  params: Promise<{ providerSlug: string }>;
}) {
  const { providerSlug } = await params;
  return <ProviderExperience providerSlug={providerSlug} />;
}
