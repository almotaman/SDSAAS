import type { BrandConfig, OrderData } from '@/config/types';

export async function submitOrderToGoogleSheet(
  config: BrandConfig,
  orderData: OrderData,
): Promise<void> {
  const { entries, actionUrl } = config.googleForm;
  const body = new URLSearchParams({
    [entries.customerName]: orderData.customerName,
    [entries.whatsappPhone]: orderData.whatsappPhone,
    [entries.orderType]: orderData.orderType,
    [entries.itemsSummary]: orderData.itemsSummary,
    [entries.bookingDate]: orderData.bookingDate,
    [entries.bookingTime]: orderData.bookingTime,
    [entries.location]: orderData.location,
    [entries.totalAmount]: String(orderData.totalAmount),
  });

  await fetch(actionUrl, {
    method: 'POST',
    mode: 'no-cors',
    body,
  });
}
