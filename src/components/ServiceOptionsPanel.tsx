'use client';

import { Bell, Check, Clock3, Info, Minus, Plus, ShieldAlert, Truck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ParticleBurstLayer, useParticleBurst } from '@/components/MotionPrimitives';
import { formatCurrency } from '@/lib/currencyPricing';
import {
  extractServiceCheckboxes,
  extractServiceNotices,
  parseServiceConfig,
  type ServiceItemSelectionInput,
} from '@/lib/storefrontConfig';
import { getStorefrontCopy, type StorefrontCopy, type UiLang } from '@/lib/storefrontI18n';
import type { Service } from '@/types/booking';

export function ServiceCustomizers({
  services,
  selections,
  currency,
  t,
  onChangeSelection,
}: {
  services: Service[];
  selections: Record<string, ServiceItemSelectionInput>;
  currency: 'EGP' | 'SDG';
  t: StorefrontCopy;
  onChangeSelection: (
    serviceId: string,
    updater:
      | ServiceItemSelectionInput
      | ((prev: ServiceItemSelectionInput) => ServiceItemSelectionInput),
  ) => void;
}) {
  const configurable = services.filter((service) => {
    const cfg = parseServiceConfig(service.serviceConfig);
    return (
      cfg.variants.length > 0 ||
      cfg.addons.length > 0 ||
      cfg.maxQty > cfg.minQty ||
      Boolean(cfg.unitLabel)
    );
  });

  if (configurable.length === 0) return null;

  return (
    <div className="space-y-3">
      {configurable.map((service) => {
        const cfg = parseServiceConfig(service.serviceConfig);
        const current = selections[service.$id] ?? {
          serviceId: service.$id,
          qty: cfg.minQty,
          variantId: undefined,
          addonIds: [],
        };
        const qty = Math.min(cfg.maxQty, Math.max(cfg.minQty, current.qty ?? cfg.minQty));
        const addonSet = new Set(Array.isArray(current.addonIds) ? current.addonIds : []);

        return (
          <div key={service.$id} className="rounded-2xl border border-stone-200/80 bg-stone-50/70 p-3.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-stone-900">{service.title}</p>
                {service.description && (
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-stone-500">
                    {service.description}
                  </p>
                )}
              </div>
            </div>

            {cfg.variants.length > 0 && (
              <div className="mt-3">
                <p className="mb-1.5 font-semibold text-stone-600">{t.chooseOptionLabel}</p>
                <div className="flex flex-wrap gap-1.5">
                  {cfg.variants.map((variant) => {
                    const active = current.variantId === variant.id;
                    return (
                      <button
                        key={variant.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          onChangeSelection(service.$id, (prev) => {
                            const prevActive = prev.variantId === variant.id;
                            return {
                              ...prev,
                              serviceId: service.$id,
                              variantId: prevActive ? undefined : variant.id,
                            };
                          })
                        }
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium transition-colors duration-150 ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-stone-200 bg-white text-stone-800 hover:border-stone-300'
                        }`}
                      >
                        {active && <Check size={12} />}
                        <span>{variant.label}</span>
                        {variant.priceDelta > 0 && (
                          <span className="opacity-90">
                            (+{formatCurrency(variant.priceDelta, currency)})
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {cfg.addons.length > 0 && (
              <div className="mt-3">
                <p className="mb-1.5 font-semibold text-stone-600">{t.optionalAddonsLabel}</p>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {cfg.addons.map((addon) => {
                    const active = addonSet.has(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        role="checkbox"
                        aria-checked={active}
                        onClick={() =>
                          onChangeSelection(service.$id, (prev) => {
                            const prevAddons = new Set(Array.isArray(prev.addonIds) ? prev.addonIds : []);
                            if (prevAddons.has(addon.id)) {
                              prevAddons.delete(addon.id);
                            } else {
                              prevAddons.add(addon.id);
                            }
                            return {
                              ...prev,
                              serviceId: service.$id,
                              addonIds: [...prevAddons],
                            };
                          })
                        }
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-start font-semibold transition ${
                          active
                            ? 'border-[#271d1a] bg-[#271d1a] text-white shadow-sm'
                            : 'border-stone-200 bg-white text-stone-800 hover:border-stone-300'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={`grid h-4 w-4 shrink-0 place-items-center rounded border transition ${
                              active
                                ? 'border-white bg-white text-[#271d1a]'
                                : 'border-stone-300 bg-stone-50 text-transparent'
                            }`}
                          >
                            <Check size={11} strokeWidth={3} />
                          </span>
                          <span className="truncate">{addon.label}</span>
                        </span>
                        {addon.price > 0 && (
                          <span className="shrink-0 text-[11px] font-bold opacity-90">
                            +{formatCurrency(addon.price, currency)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {(cfg.maxQty > cfg.minQty || cfg.unitLabel) && (
              <div className="mt-3 flex items-center justify-between gap-3 border-t border-stone-200/70 pt-2.5">
                <span className="font-semibold text-stone-700">
                  {t.quantityLabel}
                  {cfg.unitLabel ? ` (${cfg.unitLabel})` : ''}
                </span>
                <div className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-2 py-1">
                  <button
                    type="button"
                    disabled={qty <= cfg.minQty}
                    onClick={() =>
                      onChangeSelection(service.$id, (prev) => ({
                        ...prev,
                        serviceId: service.$id,
                        qty: Math.max(cfg.minQty, (prev.qty ?? cfg.minQty) - 1),
                      }))
                    }
                    aria-label="Decrease quantity"
                    className="grid h-6 w-6 place-items-center rounded-md bg-stone-100 text-stone-800 disabled:opacity-40"
                  >
                    <Minus size={12} />
                  </button>
                  <span className="min-w-6 text-center font-medium tabular-nums">{qty}</span>
                  <button
                    type="button"
                    disabled={qty >= cfg.maxQty}
                    onClick={() =>
                      onChangeSelection(service.$id, (prev) => ({
                        ...prev,
                        serviceId: service.$id,
                        qty: Math.min(cfg.maxQty, (prev.qty ?? cfg.minQty) + 1),
                      }))
                    }
                    aria-label="Increase quantity"
                    className="grid h-6 w-6 place-items-center rounded-md bg-stone-100 text-stone-800 disabled:opacity-40"
                  >
                    <Plus size={12} />
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ServiceNoticesPanel({
  services,
  storeConfigRaw,
  currency,
  t,
  lang = 'ar',
  showDescriptions = true,
  includePaymentNote = false,
}: {
  services: Service[];
  storeConfigRaw?: string;
  currency: string;
  t?: StorefrontCopy;
  lang?: UiLang;
  showDescriptions?: boolean;
  includePaymentNote?: boolean;
}) {
  const copy = useMemo(() => t ?? getStorefrontCopy(lang, storeConfigRaw), [t, lang, storeConfigRaw]);
  const notices = useMemo(
    () => extractServiceNotices(services, storeConfigRaw),
    [services, storeConfigRaw],
  );

  const visibleDescriptions = showDescriptions ? notices.descriptions : [];
  const hasTravelNote = notices.onSiteFeeMode !== 'none';
  const hasPaymentNote = includePaymentNote && Boolean(notices.paymentNote);

  if (
    visibleDescriptions.length === 0 &&
    notices.rentalNotices.length === 0 &&
    notices.collateralServices.length === 0 &&
    !hasTravelNote &&
    !hasPaymentNote
  ) {
    return null;
  }

  return (
    <section
      aria-label={copy.infoAndNoticesTitle}
      className="space-y-2 rounded-2xl border border-amber-200/80 bg-amber-50/75 p-3.5 text-xs text-stone-800"
    >
      <p className="flex items-center gap-1.5 font-bold text-amber-950">
        <Bell size={14} className="shrink-0 text-amber-700" />
        <span>{copy.infoAndNoticesTitle}</span>
      </p>

      {visibleDescriptions.map((item) => (
        <div
          key={`desc-${item.serviceId}`}
          className="flex items-start gap-2 rounded-xl bg-white/90 px-3 py-2 text-xs leading-5 text-stone-700"
        >
          <Info size={14} className="mt-0.5 shrink-0 text-stone-500" />
          <div className="min-w-0">
            {services.length > 1 && (
              <p className="font-bold text-stone-900">{item.serviceTitle}</p>
            )}
            <p className="whitespace-pre-line">{item.description}</p>
          </div>
        </div>
      ))}

      {notices.rentalNotices.map((item) => (
        <div
          key={`ret-${item.serviceId}`}
          className="flex items-start gap-2 rounded-xl border border-amber-300/70 bg-amber-100/70 px-3 py-2 font-semibold text-amber-950"
        >
          <Clock3 size={15} className="mt-0.5 shrink-0 text-amber-800" aria-hidden="true" />
          <span>
            {services.length > 1 ? `${item.serviceTitle}: ` : ''}
            {copy.rentalReturnLabel} {item.note}
          </span>
        </div>
      ))}

      {notices.collateralServices.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-900">
          <ShieldAlert size={14} className="mt-0.5 shrink-0" />
          <span>{copy.collateralRequiredLabel}</span>
        </div>
      )}

      {hasTravelNote && (
        <div className="flex items-start gap-2 rounded-xl bg-white/90 px-3 py-2 font-medium text-stone-700">
          <Truck size={14} className="mt-0.5 shrink-0 text-stone-500" />
          <span>
            {notices.onSiteFeeMode === 'flat' && notices.onSiteFeeAmount > 0
              ? `${copy.onSiteFeeLabel}: ${formatCurrency(notices.onSiteFeeAmount, currency)}`
              : copy.onSiteFeeTbdNote}
          </span>
        </div>
      )}

      {hasPaymentNote && (
        <div className="flex items-start gap-1.5 rounded-xl border border-amber-200 bg-white px-3 py-2 font-medium text-amber-950">
          <ShieldAlert size={13} strokeWidth={1.5} className="mt-0.5 shrink-0 text-amber-700" />
          <span>{notices.paymentNote}</span>
        </div>
      )}
    </section>
  );
}

export function ServiceAddonsOverview({
  service,
  currency,
  t,
  lang = 'ar',
  storeConfigRaw,
}: {
  service: Service;
  currency: string;
  t?: StorefrontCopy;
  lang?: UiLang;
  storeConfigRaw?: string;
}) {
  const copy = useMemo(() => t ?? getStorefrontCopy(lang, storeConfigRaw), [t, lang, storeConfigRaw]);
  const cfg = parseServiceConfig(service.serviceConfig);
  if (cfg.variants.length === 0 && cfg.addons.length === 0 && !cfg.unitLabel) {
    return null;
  }

  return (
    <div className="space-y-2.5 rounded-2xl border border-stone-200/80 bg-stone-50/75 p-3.5 text-xs">
      <p className="font-bold text-stone-900">{copy.includedAddonsInfoTitle}</p>
      {cfg.unitLabel && (
        <p className="text-[11px] font-medium text-stone-600">
          • {copy.quantityLabel}: {cfg.minQty}–{cfg.maxQty} ({cfg.unitLabel})
        </p>
      )}
      {cfg.variants.length > 0 && (
        <div>
          <p className="mb-1 text-[11px] font-semibold text-stone-500">{copy.chooseOptionLabel}</p>
          <div className="flex flex-wrap gap-1.5">
            {cfg.variants.map((variant) => (
              <span
                key={variant.id}
                className="rounded-md border border-stone-200 bg-white px-2.5 py-1 font-medium tabular-nums text-stone-800"
              >
                {variant.label}
                {variant.priceDelta > 0 ? ` (+${formatCurrency(variant.priceDelta, currency)})` : ''}
              </span>
            ))}
          </div>
        </div>
      )}
      {cfg.addons.length > 0 && (
        <div>
          <p className="mb-1 text-[11px] font-semibold text-stone-500">{copy.optionalAddonsLabel}</p>
          <div className="flex flex-wrap gap-1.5">
            {cfg.addons.map((addon) => (
              <span
                key={addon.id}
                className="rounded-md border border-stone-200 bg-white px-2.5 py-1 font-medium tabular-nums text-stone-800"
              >
                + {addon.label}
                {addon.price > 0 ? ` (${formatCurrency(addon.price, currency)})` : ''}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function ServiceRequirementsPanel({
  services,
  intakeAnswers,
  policyAccepted,
  t,
  onChangeIntake,
  onTogglePolicy,
}: {
  services: Service[];
  intakeAnswers: Record<string, string>;
  policyAccepted: boolean;
  t: StorefrontCopy;
  onChangeIntake: (question: string, answer: string) => void;
  onTogglePolicy: (accepted: boolean) => void;
}) {
  const checkboxes = useMemo(
    () =>
      extractServiceCheckboxes(services, {
        returnPrefix: t.rentalReturnLabel,
        collateralLabel: t.collateralRequiredLabel,
      }),
    [services, t.rentalReturnLabel, t.collateralRequiredLabel],
  );
  const questions = useMemo(
    () => [...new Set(services.flatMap((s) => parseServiceConfig(s.serviceConfig).intakeQuestions))],
    [services],
  );

  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>(() => {
    if (!policyAccepted) return {};
    const initial: Record<string, boolean> = {};
    for (const item of checkboxes) initial[item.id] = true;
    return initial;
  });
  const { bursts, triggerBurst } = useParticleBurst();

  useEffect(() => {
    if (checkboxes.length === 0) return;
    const allChecked = checkboxes.every((item) => Boolean(checkedIds[item.id]));
    if (allChecked !== policyAccepted) {
      onTogglePolicy(allChecked);
    }
  }, [checkboxes, checkedIds, policyAccepted, onTogglePolicy]);

  if (checkboxes.length === 0 && questions.length === 0) return null;

  const checkedCount = checkboxes.filter((item) => Boolean(checkedIds[item.id])).length;
  const allChecked = checkboxes.length > 0 && checkedCount === checkboxes.length;

  function toggleOne(id: string, nextValue: boolean, anchorEl?: HTMLElement | null) {
    if (nextValue) triggerBurst(anchorEl, '#10b981');
    setCheckedIds((prev) => {
      const next = { ...prev, [id]: nextValue };
      const nextAll = checkboxes.every((item) => Boolean(next[item.id]));
      onTogglePolicy(nextAll);
      return next;
    });
  }

  function toggleAll(anchorEl?: HTMLElement | null) {
    const target = !allChecked;
    if (target) triggerBurst(anchorEl, '#10b981');
    const next: Record<string, boolean> = {};
    for (const item of checkboxes) next[item.id] = target;
    setCheckedIds(next);
    onTogglePolicy(target);
  }

  return (
    <div className="space-y-3">
      <ParticleBurstLayer bursts={bursts} />
      {questions.length > 0 && (
        <div className="space-y-2.5 rounded-2xl border border-stone-200 bg-white p-4">
          <p className="text-xs font-bold text-stone-800">{t.requiredQuestionsTitle}</p>
          {questions.map((question) => (
            <label key={question} className="block text-xs font-semibold text-stone-700">
              {question} *
              <input
                value={intakeAnswers[question] ?? ''}
                maxLength={240}
                required
                onChange={(event) => onChangeIntake(question, event.target.value)}
                placeholder={t.answerPlaceholder}
                className="mt-1.5 w-full rounded-xl border border-stone-200 p-2.5 text-sm font-normal"
              />
            </label>
          ))}
        </div>
      )}

      {checkboxes.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-stone-200 bg-white p-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 font-semibold text-stone-900 tabular-nums">
                <Check size={13} strokeWidth={2} className="text-emerald-700" />
                <span>{t.requiredChecklistTitle} ({checkedCount}/{checkboxes.length})</span>
              </p>
              <p className="mt-0.5 text-[11px] text-stone-500">{t.requiredCheckboxesHint}</p>
            </div>
            {checkboxes.length > 1 && (
              <button
                type="button"
                onClick={(event) => toggleAll(event.currentTarget)}
                className="shrink-0 rounded-lg border border-stone-200 bg-stone-50 px-3 py-1 text-[11px] font-medium text-stone-800 hover:bg-stone-100"
              >
                {allChecked ? t.clear : t.checkAllLabel}
              </button>
            )}
          </div>

          <div className="space-y-2 pt-1">
            {checkboxes.map((item) => {
              const checked = Boolean(checkedIds[item.id]);
              return (
                <label
                  key={item.id}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                    checked
                      ? 'border-emerald-400 bg-emerald-50/70 text-emerald-950'
                      : 'border-stone-200 bg-stone-50/70 text-stone-800 hover:border-stone-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => toggleOne(item.id, event.target.checked, event.currentTarget)}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-700"
                  />
                  <span className="min-w-0 leading-5">
                    {services.length > 1 && item.serviceTitle && (
                      <span className="block text-[10px] font-bold text-stone-500">
                        {item.serviceTitle}
                      </span>
                    )}
                    <span className="font-semibold">{item.text}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
