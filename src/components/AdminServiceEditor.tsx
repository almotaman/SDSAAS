'use client';

import { Minus, Plus, ShieldAlert, Sparkles, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { categoryLabel } from '@/lib/categories';
import {
  parseServiceConfig,
  serializeServiceConfig,
  type ServiceAddonOption,
  type ServicePricingMode,
  type ServiceVariantOption,
} from '@/lib/storefrontConfig';
import type { UiLang } from '@/lib/storefrontI18n';
import type { Service } from '@/types/booking';

const DURATIONS = [
  [15, '15 mins · ١٥ د'],
  [30, '30 mins · ٣٠ د'],
  [45, '45 mins · ٤٥ د'],
  [60, '1 hour · ساعة'],
  [90, '1.5 hours · ساعة ونص'],
  [120, '2 hours · ساعتين'],
  [180, '3 hours · ٣ ساعات'],
  [240, '4 hours · ٤ ساعات'],
  [480, 'Full Day (8h) · يوم كامل'],
] as const;

const BREAKS = [
  [0, 'No break · بدون استراحة'],
  [15, '15 mins · ١٥ د'],
  [30, '30 mins · ٣٠ د'],
  [45, '45 mins · ٤٥ د'],
  [60, '1 hour · ساعة'],
] as const;

export default function AdminServiceEditor({
  service,
  defaultCurrencyMode = 'SDG',
  categories,
  lang = 'ar',
  onAddCategory,
  onUpload,
  onSave,
}: {
  service?: Service;
  defaultCurrencyMode?: 'EGP' | 'SDG' | 'BOTH';
  categories: string[];
  lang?: UiLang;
  onAddCategory: (name: string) => Promise<string>;
  onUpload: (file: File, serviceId?: string) => Promise<string>;
  onSave: (formData: FormData) => void;
}) {
  const isAr = lang === 'ar';
  const initialCfg = parseServiceConfig(service?.serviceConfig);

  const [title, setTitle] = useState(service?.title ?? '');
  const [serviceCategory, setServiceCategory] = useState(service?.category ?? categories[0] ?? '');
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [categoryError, setCategoryError] = useState('');

  const [currencyMode, setCurrencyMode] = useState<'EGP' | 'SDG' | 'BOTH'>(
    service?.currencyMode ?? defaultCurrencyMode,
  );
  const [pricingMode, setPricingMode] = useState<ServicePricingMode>(initialCfg.pricingMode);
  const [fullPrice, setFullPrice] = useState<number>(service?.fullPrice ?? 0);
  const [priceEgp, setPriceEgp] = useState<number>(Number(service?.priceEgp ?? service?.fullPrice ?? 0) || 0);
  const [priceSdg, setPriceSdg] = useState<number>(Number(service?.priceSdg ?? service?.fullPrice ?? 0) || 0);
  const [maxPrice, setMaxPrice] = useState<number>(initialCfg.maxPrice || 0);
  const [depositAmount, setDepositAmount] = useState<number>(service?.depositAmount ?? 0);

  // Quantity & units
  const [useUnits, setUseUnits] = useState(Boolean(initialCfg.unitLabel || initialCfg.maxQty > 1));
  const [unitLabel, setUnitLabel] = useState(initialCfg.unitLabel);
  const [maxQty, setMaxQty] = useState(Math.max(1, initialCfg.maxQty));

  // Variants & addons
  const [showOptions, setShowOptions] = useState(
    initialCfg.variants.length > 0 || initialCfg.addons.length > 0,
  );
  const [variants, setVariants] = useState<ServiceVariantOption[]>(initialCfg.variants);
  const [addons, setAddons] = useState<ServiceAddonOption[]>(initialCfg.addons);

  // Prep rules, intake questions & rental
  const [showRules, setShowRules] = useState(
    Boolean(
      initialCfg.prepChecklist ||
        initialCfg.intakeQuestions.length > 0 ||
        initialCfg.rentalReturnNote ||
        initialCfg.collateralRequired,
    ),
  );
  const [prepChecklist, setPrepChecklist] = useState(initialCfg.prepChecklist);
  const [questionsText, setQuestionsText] = useState(initialCfg.intakeQuestions.join('\n'));
  const [rentalReturnNote, setRentalReturnNote] = useState(initialCfg.rentalReturnNote);
  const [collateralRequired, setCollateralRequired] = useState(initialCfg.collateralRequired);

  const [imageUrl, setImageUrl] = useState(service?.imageUrl ?? '');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const photoInput = useRef<HTMLInputElement | null>(null);

  async function createCategory() {
    try {
      const category = await onAddCategory(newCategory);
      setServiceCategory(category);
      setNewCategory('');
      setAddingCategory(false);
      setCategoryError('');
    } catch (error) {
      setCategoryError(error instanceof Error ? error.message : 'Could not add category.');
    }
  }

  function applyQuickTemplate(preset: 'fixed' | 'range' | 'unit' | 'rental') {
    if (preset === 'fixed') {
      setPricingMode('fixed');
      setUseUnits(false);
      setShowRules(false);
    } else if (preset === 'range') {
      setPricingMode('range');
      if (!maxPrice) setMaxPrice(Math.max(fullPrice * 2, 1000));
    } else if (preset === 'unit') {
      setPricingMode('fixed');
      setUseUnits(true);
      if (!unitLabel) setUnitLabel(isAr ? 'قطعة / فرد' : 'unit');
      if (maxQty <= 1) setMaxQty(10);
    } else if (preset === 'rental') {
      setPricingMode('fixed');
      setShowRules(true);
      setCollateralRequired(true);
      if (!rentalReturnNote) {
        setRentalReturnNote(isAr ? 'الإرجاع قبل 1 ظهر اليوم التالي' : 'Return before 1:00 PM next day');
      }
    }
  }

  const effectivePrimaryPrice =
    currencyMode === 'EGP' ? priceEgp : currencyMode === 'SDG' ? priceSdg : fullPrice;

  function syncCurrencyPrice(val: number) {
    setFullPrice(val);
    if (currencyMode === 'EGP') setPriceEgp(val);
    else if (currencyMode === 'SDG') setPriceSdg(val);
  }

  function handleSubmit(formData: FormData) {
    const basePrice = currencyMode === 'BOTH' ? fullPrice : effectivePrimaryPrice;
    formData.set('fullPrice', String(basePrice || 0));
    formData.set('currencyMode', currencyMode);
    formData.set('priceEgp', String(currencyMode === 'SDG' ? 0 : currencyMode === 'EGP' ? basePrice : priceEgp));
    formData.set('priceSdg', String(currencyMode === 'EGP' ? 0 : currencyMode === 'SDG' ? basePrice : priceSdg));

    const intakeQuestions = questionsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 5);

    const configJson = serializeServiceConfig({
      pricingMode,
      maxPrice: pricingMode === 'range' ? Math.max(basePrice, maxPrice) : 0,
      unitLabel: useUnits ? unitLabel.trim() : '',
      minQty: 1,
      maxQty: useUnits ? Math.max(1, maxQty) : 1,
      variants: variants.filter((v) => v.label.trim()),
      addons: addons.filter((a) => a.label.trim()),
      prepChecklist: prepChecklist.trim(),
      intakeQuestions,
      rentalReturnNote: rentalReturnNote.trim(),
      collateralRequired,
    });
    formData.set('serviceConfig', configJson);
    onSave(formData);
  }

  return (
    <form action={handleSubmit} dir={isAr ? 'rtl' : 'ltr'} className="space-y-5">
      {!service && (
        <div className="rounded-2xl bg-amber-50/70 p-3.5">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-950">
            <Sparkles size={14} /> {isAr ? 'اختار نوع الخدمة بسرعة:' : 'Quick Preset:'}
          </p>
          <div className="grid grid-cols-2 gap-2 text-xs font-bold">
            <button type="button" onClick={() => applyQuickTemplate('fixed')} className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-start hover:bg-amber-100/50">
              📅 {isAr ? 'موعد بسعر ثابت' : 'Fixed Price Visit'}
            </button>
            <button type="button" onClick={() => applyQuickTemplate('range')} className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-start hover:bg-amber-100/50">
              📊 {isAr ? 'سعر يبدأ من / رينج' : 'Price Range / From'}
            </button>
            <button type="button" onClick={() => applyQuickTemplate('unit')} className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-start hover:bg-amber-100/50">
              🔢 {isAr ? 'بالعدد / الجرام / الساعة' : 'Per Unit / Quantity'}
            </button>
            <button type="button" onClick={() => applyQuickTemplate('rental')} className="rounded-xl border border-amber-200 bg-white px-3 py-2 text-start hover:bg-amber-100/50">
              🏷️ {isAr ? 'إيجار بموعد تسليم' : 'Rental + Return Rule'}
            </button>
          </div>
        </div>
      )}

      {/* Step 1: Basics */}
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wide text-stone-500">
          {isAr ? '١. الاسم والمدة' : '1. Name & Time'}
        </p>
        <label className="block text-sm font-bold text-stone-800">
          {isAr ? 'اسم الخدمة إيه؟ *' : 'What do customers book? *'}
          <input
            name="title"
            required
            maxLength={128}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isAr ? 'مثال: قص شعر / كشف طبي / جلسة تصوير' : 'e.g. Haircut / Consultation / Studio Session'}
            className="field-input mt-1.5"
          />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-bold text-stone-800">
            {isAr ? 'القسم' : 'Category'}
            <select
              name="category"
              required
              value={serviceCategory}
              onChange={(event) => {
                if (event.target.value === '__add_category__') {
                  setAddingCategory(true);
                  return;
                }
                setServiceCategory(event.target.value);
              }}
              className="field-input mt-1.5"
            >
              {categories.map((category) => (
                <option key={category} value={category}>{categoryLabel(category)}</option>
              ))}
              <option value="__add_category__">{isAr ? '+ قسم جديد…' : '+ Add category…'}</option>
            </select>
            {addingCategory && (
              <span className="mt-2 flex gap-2">
                <input
                  aria-label="New service category"
                  value={newCategory}
                  maxLength={64}
                  onChange={(event) => setNewCategory(event.target.value)}
                  placeholder={isAr ? 'اسم القسم' : 'Category name'}
                  className="field-input min-w-0 flex-1"
                />
                <button type="button" onClick={() => void createCategory()} className="min-h-11 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white">
                  {isAr ? 'حفظ' : 'Add'}
                </button>
              </span>
            )}
            {categoryError && <span role="alert" className="mt-1 block text-xs text-rose-700">{categoryError}</span>}
          </label>

          <label className="text-sm font-bold text-stone-800">
            {isAr ? 'بتاخد وقت قد إيه؟' : 'How long does it take?'}
            <select
              name="durationMinutes"
              defaultValue={DURATIONS.some(([v]) => v === service?.durationMinutes) ? service?.durationMinutes : 60}
              className="field-input mt-1.5"
            >
              {service && !DURATIONS.some(([v]) => v === service.durationMinutes) && (
                <option value={service.durationMinutes}>{service.durationMinutes}m</option>
              )}
              {DURATIONS.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
        </div>

        <label className="block text-xs font-semibold text-stone-600">
          {isAr ? 'وقت راحة وتجهيز بعد الموعد (اختياري)' : 'Prep / cleanup time after (optional)'}
          <select
            name="bufferMinutes"
            defaultValue={BREAKS.some(([v]) => v === service?.bufferMinutes) ? service?.bufferMinutes : 0}
            className="field-input mt-1"
          >
            {BREAKS.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      </section>

      {/* Step 2: Simple Pricing */}
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-wide text-stone-500">
          {isAr ? '٢. السعر والعربون' : '2. Price & Deposit'}
        </p>

        <div className="grid grid-cols-3 gap-1.5 text-xs font-bold">
          {(
            [
              ['fixed', isAr ? 'سعر ثابت' : 'Fixed'],
              ['starting_from', isAr ? 'يبدأ من' : 'Starting from'],
              ['range', isAr ? 'من – إلى' : 'Price range'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              onClick={() => setPricingMode(mode)}
              className={`rounded-xl border py-2.5 ${
                pricingMode === mode
                  ? 'border-ink bg-ink text-white'
                  : 'border-stone-200 bg-stone-50 text-stone-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold text-stone-700">
            {isAr ? 'العملة' : 'Currency'}
            <select
              value={currencyMode}
              onChange={(e) => setCurrencyMode(e.target.value as 'EGP' | 'SDG' | 'BOTH')}
              className="field-input mt-1"
            >
              <option value="EGP">EGP (جنيه مصري)</option>
              <option value="SDG">SDG (جنيه سوداني)</option>
              <option value="BOTH">Both (الاتنين)</option>
            </select>
          </label>

          {currencyMode === 'BOTH' ? (
            <label className="text-xs font-bold text-stone-700">
              {isAr ? 'السعر الأساسي' : 'Base price'}
              <input
                type="number"
                min="0"
                step="0.01"
                value={fullPrice}
                onChange={(e) => setFullPrice(Number(e.target.value) || 0)}
                className="field-input mt-1"
              />
            </label>
          ) : (
            <label className="text-xs font-bold text-stone-700">
              {pricingMode === 'range'
                ? isAr ? `أقل سعر (${currencyMode})` : `Min price (${currencyMode})`
                : pricingMode === 'starting_from'
                  ? isAr ? `يبدأ من (${currencyMode})` : `Starts at (${currencyMode})`
                  : isAr ? `السعر (${currencyMode})` : `Price (${currencyMode})`}
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={effectivePrimaryPrice}
                onChange={(e) => syncCurrencyPrice(Number(e.target.value) || 0)}
                className="field-input mt-1"
              />
            </label>
          )}
        </div>

        {currencyMode === 'BOTH' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold text-stone-700">
              {isAr ? 'السعر بالمصري (EGP)' : 'Price in EGP'}
              <input type="number" min="0" step="0.01" value={priceEgp} onChange={(e) => setPriceEgp(Number(e.target.value) || 0)} className="field-input mt-1" />
            </label>
            <label className="text-xs font-bold text-stone-700">
              {isAr ? 'السعر بالسوداني (SDG)' : 'Price in SDG'}
              <input type="number" min="0" step="0.01" value={priceSdg} onChange={(e) => setPriceSdg(Number(e.target.value) || 0)} className="field-input mt-1" />
            </label>
          </div>
        )}

        {pricingMode === 'range' && (
          <label className="block text-xs font-bold text-stone-700">
            {isAr ? 'أعلى سعر في الرينج (مثلاً: 3000)' : 'Max price in range (e.g. 3000)'}
            <input
              type="number"
              min={effectivePrimaryPrice || 0}
              step="0.01"
              value={maxPrice}
              onChange={(e) => setMaxPrice(Number(e.target.value) || 0)}
              className="field-input mt-1"
            />
          </label>
        )}

        <label className="block text-xs font-bold text-stone-700">
          {isAr ? 'العربون المطلوب للحجز (اكتب 0 لو الدفع كله عند الحضور أو لاستخدام نسبة المتجر)' : 'Fixed Deposit (leave 0 to use shop default %)'}
          <input
            name="depositAmount"
            type="number"
            min="0"
            step="0.01"
            value={depositAmount}
            onChange={(e) => setDepositAmount(Number(e.target.value) || 0)}
            className="field-input mt-1"
          />
        </label>

        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-stone-50 p-3 text-xs font-bold">
          <span>{isAr ? 'السعر بالعدد / الجرام / الساعة / الشخص؟' : 'Charge per unit / quantity? (e.g. per gram, hour, person)'}</span>
          <input
            type="checkbox"
            checked={useUnits}
            onChange={(e) => {
              setUseUnits(e.target.checked);
              if (e.target.checked && maxQty <= 1) setMaxQty(10);
            }}
            className="h-5 w-5 accent-emerald-600"
          />
        </label>

        {useUnits && (
          <div className="grid gap-3 rounded-xl border border-stone-200 p-3 sm:grid-cols-2">
            <label className="text-xs font-bold text-stone-700">
              {isAr ? 'اسم الوحدة (مثال: جرام، شخص، ساعة)' : 'Unit name (e.g. gram, person, hour)'}
              <input
                value={unitLabel}
                maxLength={24}
                onChange={(e) => setUnitLabel(e.target.value)}
                placeholder={isAr ? 'جرام' : 'gram'}
                className="field-input mt-1"
              />
            </label>
            <label className="text-xs font-bold text-stone-700">
              {isAr ? 'أقصى عدد مسموح في الحجز' : 'Max quantity per booking'}
              <input
                type="number"
                min="1"
                max="100"
                value={maxQty}
                onChange={(e) => setMaxQty(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                className="field-input mt-1"
              />
            </label>
          </div>
        )}
      </section>

      {/* Step 3: Options & Add-ons (Collapsible) */}
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <button
          type="button"
          onClick={() => setShowOptions((v) => !v)}
          className="flex w-full items-center justify-between text-start text-sm font-bold text-stone-800"
        >
          <span>🎛️ {isAr ? '٣. خيارات / أحجام وإضافات (اختياري)' : '3. Options / Sizes & Add-ons (Optional)'}</span>
          <span className="text-xs text-stone-500">{showOptions ? '▲' : '▼'}</span>
        </button>

        {showOptions && (
          <div className="mt-4 space-y-4 border-t border-stone-100 pt-3">
            <div>
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-stone-700">
                  {isAr ? 'أنواع أو أحجام (مثال: طول متوسط / 26–30 إنش)' : 'Variants / Tiers (e.g. Medium / Long)'}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setVariants((prev) => [
                      ...prev,
                      { id: `v_${Date.now()}`, label: '', priceDelta: 0 },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-3 py-1 text-xs font-bold"
                >
                  <Plus size={12} /> {isAr ? 'أضف خيار' : 'Add Option'}
                </button>
              </div>
              <div className="mt-2 space-y-2">
                {variants.map((variant, idx) => (
                  <div key={variant.id} className="flex items-center gap-2">
                    <input
                      value={variant.label}
                      maxLength={64}
                      placeholder={isAr ? 'اسم الخيار' : 'Option name'}
                      onChange={(e) =>
                        setVariants((prev) => prev.map((v, i) => (i === idx ? { ...v, label: e.target.value } : v)))
                      }
                      className="field-input min-w-0 flex-1 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min="0"
                      placeholder={isAr ? '+زيادة السعر' : '+Price'}
                      value={variant.priceDelta}
                      onChange={(e) =>
                        setVariants((prev) =>
                          prev.map((v, i) => (i === idx ? { ...v, priceDelta: Number(e.target.value) || 0 } : v)),
                        )
                      }
                      className="field-input w-24 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Delete option"
                      className="rounded-xl p-2 text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-stone-700">
                  {isAr ? 'إضافات اختيارية (مثال: إكستنشن / تركيب)' : 'Optional Add-ons (Extras)'}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setAddons((prev) => [
                      ...prev,
                      { id: `a_${Date.now()}`, label: '', price: 0 },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-3 py-1 text-xs font-bold"
                >
                  <Plus size={12} /> {isAr ? 'أضف إضافة' : 'Add Extra'}
                </button>
              </div>
              <div className="mt-2 space-y-2">
                {addons.map((addon, idx) => (
                  <div key={addon.id} className="flex items-center gap-2">
                    <input
                      value={addon.label}
                      maxLength={64}
                      placeholder={isAr ? 'اسم الإضافة' : 'Add-on name'}
                      onChange={(e) =>
                        setAddons((prev) => prev.map((a, i) => (i === idx ? { ...a, label: e.target.value } : a)))
                      }
                      className="field-input min-w-0 flex-1 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min="0"
                      placeholder={isAr ? 'السعر' : 'Price'}
                      value={addon.price}
                      onChange={(e) =>
                        setAddons((prev) =>
                          prev.map((a, i) => (i === idx ? { ...a, price: Number(e.target.value) || 0 } : a)),
                        )
                      }
                      className="field-input w-24 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setAddons((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Delete add-on"
                      className="rounded-xl p-2 text-rose-700 hover:bg-rose-50"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Step 4: Rules, Questions, Rental & Photo */}
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <button
          type="button"
          onClick={() => setShowRules((v) => !v)}
          className="flex w-full items-center justify-between text-start text-sm font-bold text-stone-800"
        >
          <span>📋 {isAr ? '٤. شروط التجهيز، أسئلة العميل والإيجار (اختياري)' : '4. Prep Rules, Questions & Rental Terms (Optional)'}</span>
          <span className="text-xs text-stone-500">{showRules ? '▲' : '▼'}</span>
        </button>

        {showRules && (
          <div className="mt-4 space-y-3 border-t border-stone-100 pt-3">
            <label className="block text-xs font-bold text-stone-700">
              {isAr ? 'شرط لازم العميل يوافق عليه قبل الحجز' : 'Required condition checkbox before booking'}
              <textarea
                rows={2}
                maxLength={500}
                value={prepChecklist}
                onChange={(e) => setPrepChecklist(e.target.value)}
                placeholder={isAr ? 'مثال: الشعر يكون نظيف وبدون زيوت / الحضور قبل الموعد بـ 10 دقائق' : 'e.g. Clean oil-free hair / Arrive 10 mins early'}
                className="field-input mt-1 text-xs"
              />
            </label>

            <label className="block text-xs font-bold text-stone-700">
              {isAr ? 'أسئلة مطلوبة من العميل (اكتب كل سؤال في سطر)' : 'Required intake questions (one per line)'}
              <textarea
                rows={2}
                value={questionsText}
                onChange={(e) => setQuestionsText(e.target.value)}
                placeholder={isAr ? 'نوع الطلب أو الستايل؟\nهل يوجد صبغة أو علاج سابق؟' : 'Style or service details?\nAny allergies or previous treatments?'}
                className="field-input mt-1 text-xs"
              />
            </label>

            <label className="block text-xs font-bold text-stone-700">
              {isAr ? 'سياسة وموعد الإرجاع (لو إيجار فقط)' : 'Return deadline note (for rentals only)'}
              <input
                maxLength={180}
                value={rentalReturnNote}
                onChange={(e) => setRentalReturnNote(e.target.value)}
                placeholder={isAr ? 'مثال: الإرجاع قبل 1 ظهر اليوم التالي' : 'e.g. Return before 1:00 PM next day'}
                className="field-input mt-1 text-xs"
              />
            </label>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-950">
              <input
                type="checkbox"
                checked={collateralRequired}
                onChange={(e) => setCollateralRequired(e.target.checked)}
                className="h-5 w-5 accent-rose-700"
              />
              <ShieldAlert size={15} className="shrink-0" />
              <span>{isAr ? 'يتطلب ضمان عند الاستلام (بطاقة أو جواز سفر)' : 'Require ID / Passport collateral on pickup'}</span>
            </label>
          </div>
        )}
      </section>

      {/* Photo & Description */}
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <p className="text-sm font-bold text-stone-800">{isAr ? 'صورة ووصف الخدمة' : 'Photo & Description'}</p>
        <input type="hidden" name="imageUrl" value={imageUrl} />
        {imageUrl && (
          <div className="flex items-center gap-4 rounded-2xl bg-stone-50 p-3">
            <img src={imageUrl} alt="Preview" className="h-20 w-20 rounded-xl object-cover" />
            <button
              type="button"
              onClick={() => {
                setImageUrl('');
                setPhotoError('');
              }}
              className="min-h-10 rounded-xl border border-rose-200 px-3 text-xs font-bold text-rose-800"
            >
              {isAr ? 'شيل الصورة' : 'Remove Photo'}
            </button>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => photoInput.current?.click()}
            disabled={uploadingPhoto}
            className="primary-button flex items-center gap-2 bg-ink px-4 text-xs disabled:opacity-60"
          >
            <Upload size={15} /> {uploadingPhoto ? (isAr ? 'جاري الرفع…' : 'Uploading…') : (isAr ? 'ارفع صورة' : 'Upload Photo')}
          </button>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (!file) return;
              setUploadingPhoto(true);
              setPhotoError('');
              void onUpload(file, service?.$id)
                .then(setImageUrl)
                .catch((err) => setPhotoError(err instanceof Error ? err.message : 'Upload failed'))
                .finally(() => setUploadingPhoto(false));
            }}
          />
        </div>
        {photoError && <p role="alert" className="text-xs font-semibold text-rose-700">{photoError}</p>}

        <label className="block text-xs font-bold text-stone-700">
          {isAr ? 'تفاصيل إضافية (اختياري)' : 'Description (optional)'}
          <textarea
            name="description"
            rows={2}
            maxLength={4096}
            defaultValue={service?.description ?? ''}
            placeholder={isAr ? 'اكتب أي تفاصيل بتشملها الخدمة…' : 'What is included?'}
            className="field-input mt-1"
          />
        </label>
      </section>

      <button type="submit" disabled={uploadingPhoto} className="primary-button w-full bg-ink py-4 text-base disabled:opacity-60">
        {service ? (isAr ? 'حفظ التعديلات ✅' : 'Save Changes ✅') : (isAr ? 'إضافة الخدمة الآن ✅' : 'Add Service ✅')}
      </button>
    </form>
  );
}
