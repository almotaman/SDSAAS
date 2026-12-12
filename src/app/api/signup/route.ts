import { NextResponse } from 'next/server';
import { ID, Query, Users } from 'node-appwrite';
import { getAppwriteServerServices, listAllRows } from '@/lib/appwriteServer';
import { evaluateBusinessOwnerSignup } from '@/lib/portalRolePolicy';
import { inspectUserPortalSignals, tagUserPortalRole } from '@/lib/portalRoles';
import { resolveBaseProviderSlug } from '@/lib/providerSlug';
import { revalidateProviderPublicCache } from '@/lib/publicCache';
import { enforceRateLimit } from '@/lib/rateLimit';
import {
  BUSINESS_VERTICALS,
  isBusinessVertical,
  serializeStoreConfig,
  type BusinessVertical,
} from '@/lib/storefrontConfig';
import type { Provider, Service } from '@/types/booking';
import type { Models } from 'node-appwrite';

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, { scope: 'signup', limit: 5, windowMs: 15 * 60 * 1000 });
  if (limited) return limited;

  try {
    const { name, email, password, whatsappNumber, businessType: rawType } = await request.json();
    const businessType: BusinessVertical = isBusinessVertical(rawType) ? rawType : 'general';
    const preset = BUSINESS_VERTICALS[businessType];
    if (
      typeof name !== 'string' ||
      name.trim().length < 2 ||
      typeof email !== 'string' ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
      email.trim().length > 254 ||
      typeof password !== 'string' ||
      password.length < 8 ||
      typeof whatsappNumber !== 'string' ||
      whatsappNumber.trim().length < 7
    ) {
      return NextResponse.json({ error: 'Enter a business name, valid email, password of at least 8 characters, and WhatsApp number.' }, { status: 400 });
    }
    const services = getAppwriteServerServices();
    const users = new Users(services.client);
    const cleanEmail = email.trim().toLowerCase();
    const signals = await inspectUserPortalSignals(services, {
      email: cleanEmail,
      lookupUserByEmail: true,
    });
    const signupDecision = evaluateBusinessOwnerSignup(signals);
    if (!signupDecision.allowed) {
      return NextResponse.json(
        {
          error: signupDecision.error,
          conflictRole: signupDecision.conflictRole,
          redirectTo: signupDecision.redirectTo,
        },
        { status: 409 },
      );
    }

    let user: Models.User<Models.Preferences>;
    try {
      user = await users.create({ userId: ID.unique(), email: cleanEmail, password, name: name.trim() });
    } catch (error) {
      if ((error as { code?: number }).code === 409) {
        return NextResponse.json({ error: 'An account with this email already exists. Please use a separate business email.' }, { status: 409 });
      }
      throw error;
    }
    await tagUserPortalRole(user, 'business_owner', services);
    const providers = await listAllRows<Provider & Models.Row>(services.tablesDB, services.databaseId, 'providers', [
      Query.select(['$id', 'slug']),
    ]);
    const base = resolveBaseProviderSlug(name, user.$id);
    let slug = base;
    let i = 2;
    while (providers.some((p) => p.slug === slug)) {
      slug = `${base.slice(0, Math.max(1, 58 - String(i).length)).replace(/-+$/g, '')}-${i++}`;
    }
    const provider = await services.tablesDB.createRow<Provider & Models.Row>({
      databaseId: services.databaseId,
      tableId: 'providers',
      rowId: ID.unique(),
      data: {
        name: name.trim().slice(0, 128),
        slug,
        ownerEmail: user.email,
        ownerUserId: user.$id,
        tagline: `${preset.labelEn}`,
        accentColor: '#8f5d75',
        whatsappNumber: whatsappNumber.trim().slice(0, 32),
        studioAddress: '',
        offersHomeService: false,
        depositPercent: 25,
        workingDays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
        openTime: '09:00',
        closeTime: '21:00',
        slotIntervalMinutes: 60,
        serviceCategories: JSON.stringify(preset.categories),
        storeConfig: serializeStoreConfig({ businessType, onSiteFeeMode: 'none', onSiteFeeAmount: 0, paymentNote: '' }),
        isActive: true,
        autoApproveDeposits: true,
        subscriptionStatus: 'trialing',
        trialEndsAt: new Date(Date.now() + 14 * 86400000).toISOString(),
      },
    });
    await services.tablesDB.createRow<Service & Models.Row>({
      databaseId: services.databaseId,
      tableId: 'services',
      rowId: ID.unique(),
      data: {
        providerId: provider.$id,
        title: preset.starterServiceTitle,
        category: preset.categories[0] || 'Appointments',
        durationMinutes: 60,
        fullPrice: 0,
        description: preset.starterServiceDesc,
        bufferMinutes: 0,
        depositAmount: 0,
        imageUrl: '',
        isActive: true,
      },
    });
    revalidateProviderPublicCache(slug);
    return NextResponse.json({ userId: user.$id, slug });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'We could not create your shop. Please try again.' }, { status: 500 });
  }
}
