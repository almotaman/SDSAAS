import type { BrandConfig } from '../types';

const noorAtelier: BrandConfig = {
  slug: 'noor-atelier',
  brandName: 'Noor Atelier',
  tagline: 'Made for the moments that matter.',
  logoUrl:
    'https://images.unsplash.com/photo-1539109136881-3be0616acf4b?auto=format&fit=crop&w=180&q=85',
  accentColor: '#8b493f',
  currency: 'SDG',
  whatsappNumber: '249912345678',
  instagramUsername: 'noor.atelier',
  storeMode: 'both',
  deliveryFee: 2500,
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
      id: 'heritage-thobe',
      title: 'The Heritage Thobe',
      category: 'Thobes',
      price: 58000,
      imageUrl:
        'https://images.unsplash.com/photo-1598554747436-c9293d6a588f?auto=format&fit=crop&w=1000&q=85',
      description: 'A crisp, flowing thobe with hand-finished details and an easy drape.',
      type: 'product',
      variants: ['S', 'M', 'L', 'XL'],
    },
    {
      id: 'evening-kaftan',
      title: 'Amara Evening Kaftan',
      category: 'Dress rental',
      price: 32000,
      imageUrl:
        'https://images.unsplash.com/photo-1539008835657-9e8e9680c956?auto=format&fit=crop&w=1000&q=85',
      description: 'A statement piece for celebrations, available for a three-day rental.',
      type: 'rental',
      variants: ['S', 'M', 'L'],
    },
    {
      id: 'shea-balm',
      title: 'Nile Shea Balm',
      category: 'Skincare',
      price: 9500,
      imageUrl:
        'https://images.unsplash.com/photo-1608248543803-ba4f8c70ae0b?auto=format&fit=crop&w=1000&q=85',
      description: 'A rich, fragrance-free balm made for dry skin and everyday care.',
      type: 'product',
      variants: ['Unscented', 'Rose'],
    },
    {
      id: 'bridal-fitting',
      title: 'Bridal Fitting',
      category: 'Appointments',
      price: 18000,
      imageUrl:
        'https://images.unsplash.com/photo-1594552072238-b8a33785b261?auto=format&fit=crop&w=1000&q=85',
      description: 'A one-to-one fitting to shape your look, details, and final measurements.',
      type: 'service',
    },
  ],
  portfolioGallery: [
    {
      id: 'noor-look-1',
      imageUrl:
        'https://images.unsplash.com/photo-1610030469983-98e550d6193c?auto=format&fit=crop&w=1000&q=85',
      title: 'Ivory for the evening',
      category: 'Occasionwear',
    },
    {
      id: 'noor-look-2',
      imageUrl:
        'https://images.unsplash.com/photo-1539008835657-9e8e9680c956?auto=format&fit=crop&w=1000&q=85',
      title: 'A little golden hour',
      category: 'Occasionwear',
    },
    {
      id: 'noor-look-3',
      imageUrl:
        'https://images.unsplash.com/photo-1598554747436-c9293d6a588f?auto=format&fit=crop&w=1000&q=85',
      title: 'The everyday thobe',
      category: 'Made to wear',
    },
  ],
};

export default noorAtelier;
