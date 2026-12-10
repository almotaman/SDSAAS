'use client';

import { AlertTriangle, Check, Minus, Plus, ShieldAlert } from 'lucide-react';
import { formatCurrency } from '@/lib/currencyPricing';
import {
  parseServiceConfig,
  type ServiceItemSelectionInput,
} from '@/lib/storefrontConfig';
import type { StorefrontCopy } from '@/lib/storefrontI18n';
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
      Boolean(cfg.unitLabel) ||
      Boolean(cfg.rentalReturnNote) ||
      cfg.collateralRequired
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
            <p className="font-bold text-stone-900">{service.title}</p>

            {(cfg.rentalReturnNote || cfg.collateralRequired) && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {cfg.rentalReturnNote && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-950">
                    ⏱️ {t.rentalReturnLabel} {cfg.rentalReturnNote}
                  </span>
                )}
                {cfg.collateralRequired && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-1 text-[11px] font-semibold text-rose-900">
                    <ShieldAlert size={11} /> {t.collateralRequiredLabel}
                  </span>
                )}
              </div>
            )}

            {cfg.variants.length > 0 && (
              <div className="mt-2.5">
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
                        className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 font-semibold transition ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-stone-200 bg-white text-stone-800 hover:border-stone-300'
                        }`}
                      >
                        {active && <Check size={11} />}
                        {variant.label}
                        {variant.priceDelta > 0 ? ` (+${formatCurrency(variant.priceDelta, currency)})` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {cfg.addons.length > 0 && (
              <div className="mt-2.5">
                <p className="mb-1.5 font-semibold text-stone-600">{t.optionalAddonsLabel}</p>
                <div className="flex flex-wrap gap-1.5">
                  {cfg.addons.map((addon) => {
                    const active = addonSet.has(addon.id);
                    return (
                      <button
                        key={addon.id}
                        type="button"
                        aria-pressed={active}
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
                        className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 font-semibold transition ${
                          active
                            ? 'border-[#271d1a] bg-[#271d1a] text-white'
                            : 'border-stone-200 bg-white text-stone-800 hover:border-stone-300'
                        }`}
                      >
                        {active && <Check size={11} />}
                        {addon.label}
                        {addon.price > 0 ? ` (+${formatCurrency(addon.price, currency)})` : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {(cfg.maxQty > cfg.minQty || cfg.unitLabel) && (
              <div className="mt-2.5 flex items-center justify-between gap-3">
                <span className="font-semibold text-stone-700">
                  {t.quantityLabel}
                  {cfg.unitLabel ? ` (${cfg.unitLabel})` : ''}
                </span>
                <div className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-2 py-1">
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
                    className="grid h-6 w-6 place-items-center rounded-full bg-stone-100 text-stone-800 disabled:opacity-40"
                  >
                    <Minus size={12} />
                  </button>
                  <span className="min-w-6 text-center font-bold">{qty}</span>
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
                    className="grid h-6 w-6 place-items-center rounded-full bg-stone-100 text-stone-800 disabled:opacity-40"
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
  const checklists = [
    ...new Set(services.map((s) => parseServiceConfig(s.serviceConfig).prepChecklist).filter(Boolean)),
  ];
  const questions = [
    ...new Set(services.flatMap((s) => parseServiceConfig(s.serviceConfig).intakeQuestions)),
  ];

  if (checklists.length === 0 && questions.length === 0) return null;

  return (
    <div className="space-y-3">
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

      {checklists.length > 0 && (
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-xs leading-5 text-amber-950">
          <input
            type="checkbox"
            checked={policyAccepted}
            onChange={(event) => onTogglePolicy(event.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-700"
          />
          <span>
            <span className="flex items-center gap-1.5 font-bold">
              <AlertTriangle size={14} className="shrink-0 text-amber-700" /> {t.requiredChecklistTitle}
            </span>
            {checklists.map((item, idx) => (
              <span key={idx} className="mt-1 block whitespace-pre-line font-medium">
                • {item}
              </span>
            ))}
          </span>
        </label>
      )}
    </div>
  );
}
