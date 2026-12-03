import type { BrandConfig } from '../types';

const laylaGlam: BrandConfig = {
  slug: 'layla-glam',
  brandName: 'Layla Glam',
  tagline: 'Your face, your moment, your kind of beautiful.',
  logoUrl:
    'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=180&q=85',
  accentColor: '#a34d62',
  currency: 'SDG',
  whatsappNumber: '249911234567',
  instagramUsername: 'laylaglam.sd',
  storeMode: 'booking',
  deliveryFee: 0,
  googleForm: {
    actionUrl: 'https://docs.google.com/forms/d/e/FORM_ID/formResponse',
    entries: {
      customerName: 'entry.2000000001',
      whatsappPhone: 'entry.2000000002',
      orderType: 'entry.2000000003',
      itemsSummary: 'entry.2000000004',
      bookingDate: 'entry.2000000005',
      bookingTime: 'entry.2000000006',
      location: 'entry.2000000007',
      totalAmount: 'entry.2000000008',
    },
  },
  items: [
    {
      id: 'soft-glam',
      title: 'Soft Glam',
      category: 'Makeup',
      price: 45000,
      imageUrl:
        'https://images.unsplash.com/photo-1487412720507-e7ab37603c6f?auto=format&fit=crop&w=1000&q=85',
      description: 'Fresh skin, soft definition, and a look that still feels like you.',
      type: 'service',
    },
    {
      id: 'bridal-makeup',
      title: 'Bridal Makeup',
      category: 'Makeup',
      price: 120000,
      imageUrl:
        'https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?auto=format&fit=crop&w=1000&q=85',
      description: 'A personal trial and wedding-day look, tailored to your celebration.',
      type: 'service',
    },
    {
      id: 'event-hair',
      title: 'Event Hair',
      category: 'Hair',
      price: 38000,
      imageUrl:
        'https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=1000&q=85',
      description: 'Polished styling with a finish made to last from first photo to last dance.',
      type: 'service',
    },
  ],
  portfolioGallery: [
    {
      id: 'layla-look-1',
      imageUrl:
        'https://images.unsplash.com/photo-1487412720507-e7ab37603c6f?auto=format&fit=crop&w=1100&q=85',
      title: 'Soft, warm, and glowing',
      category: 'Soft glam',
    },
    {
      id: 'layla-look-2',
      imageUrl:
        'https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?auto=format&fit=crop&w=1100&q=85',
      title: 'A day to remember',
      category: 'Bridal',
    },
    {
      id: 'layla-look-3',
      imageUrl:
        'https://images.unsplash.com/photo-1529139574466-a303027c1d8b?auto=format&fit=crop&w=1100&q=85',
      title: 'Sculpted and effortless',
      category: 'Hair',
    },
    {
      id: 'layla-look-4',
      imageUrl:
        'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=1100&q=85',
      title: 'A little extra shimmer',
      category: 'Soft glam',
    },
  ],
};

export default laylaGlam;
