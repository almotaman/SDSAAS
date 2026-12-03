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
    actionUrl:
      'https://docs.google.com/forms/d/e/1FAIpQLSdpB6jiClcyjZMCSVWJeu8mAyi4KmudWcM5oooyF5sVJbVP8A/formResponse',
    entries: {
      customerName: 'entry.1409587053',
      whatsappPhone: 'entry.977830496',
      orderType: 'entry.1984537102',
      itemsSummary: 'entry.464136593',
      bookingDate: 'entry.345993505',
      bookingTime: 'entry.5213050',
      location: 'entry.856654929',
      totalAmount: 'entry.1515868368',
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
