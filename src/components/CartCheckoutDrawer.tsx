'use client';

import { ArrowLeft, Check, Minus, Plus, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BrandConfig, CartLine, OrderData } from '@/config/types';
import LocationPicker, { type LocationValue } from './LocationPicker';
import { submitOrderToGoogleSheet } from '@/lib/submitOrder';

interface CartCheckoutDrawerProps {
  brand: BrandConfig;
  cart: CartLine[];
  open: boolean;
  onClose: () => void;
  onQuantityChange: (itemId: string, variant: string | undefined, quantity: number) => void;
  onRemove: (itemId: string, variant?: string) => void;
  onClear: () => void;
}

interface CartItem extends CartLine {
  item: BrandConfig['items'][number];
}

export default function CartCheckoutDrawer({
  brand,
  cart,
  open,
  onClose,
  onQuantityChange,
  onRemove,
  onClear,
}: CartCheckoutDrawerProps) {
  const [submitted, setSubmitted] = useState(false);
  const [submittedSummary, setSubmittedSummary] = useState<{ items: string; total: number } | null>(null);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [location, setLocation] = useState<LocationValue>({ address: '', mapUrl: '' });
  const lines: CartItem[] = cart.flatMap((line) => {
    const item = brand.items.find((candidate) => candidate.id === line.itemId);
    return item ? [{ ...line, item }] : [];
  });
  const subtotal = lines.reduce((sum, line) => sum + line.item.price * line.quantity, 0);
  const hasProducts = lines.some((line) => line.item.type === 'product');
  const needsDate = lines.some((line) => line.item.type !== 'product');
  const deliveryFee = hasProducts ? brand.deliveryFee : 0;
  const total = subtotal + deliveryFee;
  const orderType = useMemo(() => {
    const types = [...new Set(lines.map(({ item }) => item.type))];
    return types.length > 1 ? 'Order and booking' : types[0] ?? 'Order';
  }, [lines]);

  if (!open) return null;

  function close() {
    onClose();
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setIsSubmitting(true);
    const formData = new FormData(event.currentTarget);
    const orderData: OrderData = {
      customerName: String(formData.get('customerName') ?? '').trim(),
      whatsappPhone: String(formData.get('whatsappPhone') ?? '').trim(),
      orderType,
      itemsSummary: lines
        .map(({ item, quantity, variant }) => `${quantity} x ${item.title}${variant ? ` (${variant})` : ''}`)
        .join('; '),
      bookingDate: String(formData.get('bookingDate') ?? ''),
      bookingTime: String(formData.get('bookingTime') ?? ''),
      location: [location.address.trim(), location.mapUrl].filter(Boolean).join('\n'),
      totalAmount: total,
    };

    try {
      await submitOrderToGoogleSheet(brand, orderData);
      setSubmittedSummary({ items: orderData.itemsSummary, total: orderData.totalAmount });
      onClear();
      setSubmitted(true);
    } catch {
      setError('We could not send your request. Please check your connection and try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const whatsappText = encodeURIComponent(
    `Hi ${brand.brandName}, I just sent a ${orderType.toLowerCase()} request for ${lines
      .map(({ item, quantity }) => `${quantity} ${item.title}`)
      .join(', ')}.`,
  );

  return (
    <div className="fixed inset-0 z-50">
      <button
        type="button"
        aria-label="Close checkout"
        onClick={close}
        className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]"
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-title"
        className="absolute bottom-0 end-0 flex h-[94dvh] w-full flex-col overflow-hidden rounded-t-2xl bg-paper sm:top-0 sm:h-full sm:max-w-lg sm:rounded-none sm:border-s sm:border-stone-200"
      >
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-4 sm:px-7">
          <div className="flex items-center gap-3">
            {submitted && (
              <button type="button" onClick={() => setSubmitted(false)} aria-label="Back to bag" className="icon-button">
                <ArrowLeft size={17} />
              </button>
            )}
            <div>
              <p className="eyebrow">{brand.brandName}</p>
              <h2 id="cart-title" className="font-display text-2xl">
                {submitted ? 'You’re all set.' : 'Your bag'}
              </h2>
            </div>
          </div>
          <button type="button" onClick={close} className="icon-button" aria-label="Close">
            <X size={19} />
          </button>
        </div>

        {submitted ? (
          <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10 text-center">
            <div className="grid h-16 w-16 place-items-center rounded-full bg-[var(--accent)] text-white">
              <Check size={27} />
            </div>
            <p className="eyebrow mt-6">Order submitted · Pending</p>
            <h3 className="mt-2 max-w-sm font-display text-3xl">Thanks for reaching out.</h3>
            <p className="mt-3 max-w-sm text-sm leading-6 text-stone-600">
              Your request is with {brand.brandName}. They’ll message you on WhatsApp shortly to confirm the details.
            </p>
            <div className="my-7 w-full rounded-xl border border-stone-200/80 bg-white p-4 text-start">
              <p className="text-xs font-medium text-stone-500">Request summary</p>
              <p className="mt-2 text-sm leading-6">{submittedSummary?.items || 'Request received'}</p>
              <p className="mt-3 text-sm font-semibold tabular-nums">{new Intl.NumberFormat('en').format(submittedSummary?.total ?? 0)} {brand.currency}</p>
            </div>
            <a
              className="primary-button w-full"
              href={`https://wa.me/${brand.whatsappNumber}?text=${whatsappText}`}
              target="_blank"
              rel="noreferrer"
            >
              Chat on WhatsApp now
            </a>
            <button type="button" onClick={close} className="mt-4 text-sm text-stone-500 underline underline-offset-4">
              Keep browsing
            </button>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-7">
              {lines.length === 0 ? (
                <div className="grid h-full place-items-center text-center">
                  <div>
                    <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-stone-100 text-stone-500">
                      <Plus size={22} />
                    </div>
                    <p className="mt-4 font-display text-2xl">Your bag is waiting.</p>
                    <p className="mt-2 text-sm text-stone-500">Add something you love and it’ll show up here.</p>
                    <button type="button" onClick={close} className="mt-5 text-sm font-semibold text-[var(--accent)]">Explore the collection</button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-4">
                    {lines.map(({ item, quantity, variant }) => (
                      <div key={`${item.id}-${variant ?? ''}`} className="flex gap-3 border-b border-stone-200 pb-4">
                        <img src={item.imageUrl} alt="" className="h-20 w-16 rounded-xl object-cover" />
                        <div className="min-w-0 flex-1">
                          <div className="flex justify-between gap-2">
                            <div>
                              <p className="font-display text-lg leading-tight">{item.title}</p>
                              {variant && <p className="mt-1 text-xs text-stone-500">{variant}</p>}
                            </div>
                            <p className="whitespace-nowrap text-xs font-medium">{new Intl.NumberFormat('en').format(item.price * quantity)} {brand.currency}</p>
                          </div>
                          <div className="mt-3 flex items-center justify-between">
                            <div className="flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-2 py-1">
                              <button type="button" aria-label={`Decrease ${item.title}`} onClick={() => onQuantityChange(item.id, variant, quantity - 1)} className="p-1"><Minus size={13} /></button>
                              <span className="min-w-4 text-center text-xs tabular-nums">{quantity}</span>
                              <button type="button" aria-label={`Increase ${item.title}`} onClick={() => onQuantityChange(item.id, variant, quantity + 1)} className="p-1"><Plus size={13} /></button>
                            </div>
                            <button type="button" onClick={() => onRemove(item.id, variant)} aria-label={`Remove ${item.title}`} className="text-stone-400 hover:text-rose-700"><Trash2 size={15} /></button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <form id="checkout-form" onSubmit={submit} className="space-y-5 pb-4 pt-7">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label htmlFor="customer-name" className="field-label">Full name <span className="text-rose-700">*</span></label>
                        <input id="customer-name" name="customerName" autoComplete="name" required className="field-input" placeholder="Your name" />
                      </div>
                      <div className="sm:col-span-2">
                        <label htmlFor="customer-phone" className="field-label">WhatsApp number <span className="text-rose-700">*</span></label>
                        <input id="customer-phone" name="whatsappPhone" type="tel" autoComplete="tel" required className="field-input" placeholder="+249 ..." />
                        <p className="mt-1.5 text-xs text-stone-500">We will message you on WhatsApp to confirm your order &amp; payment.</p>
                      </div>
                    </div>
                    <LocationPicker value={location} onChange={setLocation} />
                    {needsDate && (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label htmlFor="booking-date" className="field-label">Preferred date <span className="text-rose-700">*</span></label>
                          <input id="booking-date" name="bookingDate" type="date" required className="field-input" />
                        </div>
                        <div>
                          <label htmlFor="booking-time" className="field-label">Preferred time <span className="text-rose-700">*</span></label>
                          <input id="booking-time" name="bookingTime" type="time" required className="field-input" />
                        </div>
                      </div>
                    )}
                  </form>
                </>
              )}
            </div>
            {lines.length > 0 && (
              <div className="border-t border-stone-200 bg-paper px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 sm:px-7">
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-stone-500">Subtotal</span><span>{new Intl.NumberFormat('en').format(subtotal)} {brand.currency}</span></div>
                  {hasProducts && <div className="flex justify-between"><span className="text-stone-500">Delivery</span><span>{deliveryFee ? `${new Intl.NumberFormat('en').format(deliveryFee)} ${brand.currency}` : 'Free'}</span></div>}
                  <div className="flex justify-between border-t border-stone-200 pt-2 font-semibold"><span>Total</span><span>{new Intl.NumberFormat('en').format(total)} {brand.currency}</span></div>
                </div>
                {error && <p role="alert" className="mt-3 text-xs text-rose-700">{error}</p>}
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={isSubmitting}
                  className="primary-button mt-4 w-full disabled:cursor-wait disabled:opacity-60"
                >
                  {isSubmitting ? 'Sending request…' : needsDate ? 'Request booking' : 'Confirm order'}
                </button>
                <p className="mt-2 text-center text-[10px] leading-4 text-stone-500">Your request is pending until confirmed by {brand.brandName}.</p>
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
