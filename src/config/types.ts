export type StoreMode = 'catalog' | 'booking' | 'both';
export type ItemType = 'product' | 'rental' | 'service';

export interface BrandConfig {
  slug: string;
  brandName: string;
  tagline: string;
  logoUrl: string;
  accentColor: string;
  currency: string;
  whatsappNumber: string;
  instagramUsername: string;
  storeMode: StoreMode;
  deliveryFee: number;
  googleForm: {
    actionUrl: string;
    entries: {
      customerName: string;
      whatsappPhone: string;
      orderType: string;
      itemsSummary: string;
      bookingDate: string;
      bookingTime: string;
      location: string;
      totalAmount: string;
    };
  };
  items: Array<{
    id: string;
    title: string;
    category: string;
    price: number;
    imageUrl: string;
    description: string;
    type: ItemType;
    variants?: string[];
  }>;
  portfolioGallery: Array<{
    id: string;
    imageUrl: string;
    title: string;
    category: string;
  }>;
}

export interface CartLine {
  itemId: string;
  quantity: number;
  variant?: string;
}

export interface OrderData {
  customerName: string;
  whatsappPhone: string;
  orderType: string;
  itemsSummary: string;
  bookingDate: string;
  bookingTime: string;
  location: string;
  totalAmount: number;
}
