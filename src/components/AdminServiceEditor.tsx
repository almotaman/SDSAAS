'use client';

import { ArrowLeft, ArrowRight, Check, ClipboardCheck, Minus, Plus, ShieldAlert, SlidersHorizontal, Tag, Trash2, Upload, Zap } from 'lucide-react';
import { useRef, useState } from 'react';
import { SelectionFloatingToolbar } from '@/components/MotionPrimitives';
import { categoryLabel } from '@/lib/categories';
import { formatCurrency } from '@/lib/currencyPricing';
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

function makeOptionId(prefix: 'v' | 'a'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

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

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [stepError, setStepError] = useState('');

  // Step 1: Basics & photo
  const [title, setTitle] = useState(service?.title ?? '');
  const [serviceCategory, setServiceCategory] = useState(service?.category ?? categories[0] ?? '');
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [durationMinutes, setDurationMinutes] = useState<number>(service?.durationMinutes ?? 60);
  const [bufferMinutes, setBufferMinutes] = useState<number>(service?.bufferMinutes ?? 0);
  const [description, setDescription] = useState(service?.description ?? '');
  const [imageUrl, setImageUrl] = useState(service?.imageUrl ?? '');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const photoInput = useRef<HTMLInputElement | null>(null);
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);

  // Step 2: Price & deposit
  const [currencyMode, setCurrencyMode] = useState<'EGP' | 'SDG' | 'BOTH'>(
    service?.currencyMode ?? defaultCurrencyMode,
  );
  const [pricingMode, setPricingMode] = useState<ServicePricingMode>(initialCfg.pricingMode);
  const [fullPrice, setFullPrice] = useState<number>(service?.fullPrice ?? 0);
  const [priceEgp, setPriceEgp] = useState<number>(Number(service?.priceEgp ?? service?.fullPrice ?? 0) || 0);
  const [priceSdg, setPriceSdg] = useState<number>(Number(service?.priceSdg ?? service?.fullPrice ?? 0) || 0);
  const [maxPrice, setMaxPrice] = useState<number>(initialCfg.maxPrice || 0);
  const [depositAmount, setDepositAmount] = useState<number>(service?.depositAmount ?? 0);
  const [useUnits, setUseUnits] = useState(Boolean(initialCfg.unitLabel || initialCfg.maxQty > 1));
  const [unitLabel, setUnitLabel] = useState(initialCfg.unitLabel);
  const [maxQty, setMaxQty] = useState(Math.max(1, initialCfg.maxQty));

  // Step 3: Optional variants, add-ons, checklist & rental rules
  const [variantsEnabled, setVariantsEnabled] = useState(
    initialCfg.variants.length > 0 || initialCfg.addons.length > 0,
  );
  const [variants, setVariants] = useState<ServiceVariantOption[]>(initialCfg.variants);
  const [addons, setAddons] = useState<ServiceAddonOption[]>(initialCfg.addons);

  const [rulesEnabled, setRulesEnabled] = useState(
    Boolean(initialCfg.prepChecklist || initialCfg.intakeQuestions.length > 0),
  );
  const [prepChecklist, setPrepChecklist] = useState(initialCfg.prepChecklist);
  const [questionsText, setQuestionsText] = useState(initialCfg.intakeQuestions.join('\n'));

  const [rentalEnabled, setRentalEnabled] = useState(
    Boolean(initialCfg.rentalReturnNote || initialCfg.collateralRequired),
  );
  const [rentalReturnNote, setRentalReturnNote] = useState(initialCfg.rentalReturnNote);
  const [collateralRequired, setCollateralRequired] = useState(initialCfg.collateralRequired);

  const effectivePrimaryPrice =
    currencyMode === 'EGP' ? priceEgp : currencyMode === 'SDG' ? priceSdg : fullPrice;
  const activeCurrencyLabel =
    currencyMode === 'BOTH' ? 'EGP / SDG' : currencyMode;
  const depositBaseCurrency =
    currencyMode === 'EGP'
      ? 'EGP'
      : currencyMode === 'SDG'
        ? 'SDG'
        : priceSdg > 0
          ? 'SDG'
          : priceEgp > 0
            ? 'EGP'
            : 'SDG';

  function handleCurrencyModeChange(nextMode: 'EGP' | 'SDG' | 'BOTH') {
    const previousPrice = effectivePrimaryPrice || fullPrice || priceEgp || priceSdg;
    setCurrencyMode(nextMode);
    if (nextMode === 'EGP') {
      const nextPrice = priceEgp > 0 ? priceEgp : previousPrice;
      if (priceEgp <= 0 && previousPrice > 0) setPriceEgp(previousPrice);
      if (nextPrice > 0) setFullPrice(nextPrice);
    } else if (nextMode === 'SDG') {
      const nextPrice = priceSdg > 0 ? priceSdg : previousPrice;
      if (priceSdg <= 0 && previousPrice > 0) setPriceSdg(previousPrice);
      if (nextPrice > 0) setFullPrice(nextPrice);
    } else {
      const nextFull = priceSdg || priceEgp || previousPrice;
      if (nextFull > 0) setFullPrice(nextFull);
    }
  }

  function syncCurrencyPrice(val: number) {
    setFullPrice(val);
    if (currencyMode === 'EGP') setPriceEgp(val);
    else if (currencyMode === 'SDG') setPriceSdg(val);
  }

  function applyDepositPercent(percent: number) {
    const base = effectivePrimaryPrice;
    const next = Math.round(((base * percent) / 100 + Number.EPSILON) * 100) / 100;
    setDepositAmount(next);
  }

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

  function applyQuickTemplate(preset: 'fixed' | 'unit' | 'rental') {
    if (preset === 'fixed') {
      setPricingMode('fixed');
      setUseUnits(false);
      setRentalEnabled(false);
    } else if (preset === 'unit') {
      setPricingMode('fixed');
      setUseUnits(true);
      if (!unitLabel) setUnitLabel(isAr ? 'قطعة / فرد' : 'unit');
      if (maxQty <= 1) setMaxQty(10);
    } else if (preset === 'rental') {
      setPricingMode('fixed');
      setRentalEnabled(true);
      setCollateralRequired(true);
      if (!rentalReturnNote) {
        setRentalReturnNote(isAr ? 'الإرجاع قبل 1 ظهر اليوم التالي' : 'Return before 1:00 PM next day');
      }
    }
  }

  function goToStep(target: 1 | 2 | 3) {
    if (target > 1 && !title.trim()) {
      setStep(1);
      setStepError(isAr ? 'اكتب اسم الخدمة أولاً.' : 'Please enter the service name first.');
      return;
    }
    setStepError('');
    setStep(target);
  }

  function submitForm() {
    if (!title.trim()) {
      setStep(1);
      setStepError(isAr ? 'اكتب اسم الخدمة أولاً.' : 'Please enter the service name first.');
      return;
    }
    setStepError('');

    const formData = new FormData();
    const basePrice = currencyMode === 'BOTH' ? priceSdg || priceEgp || fullPrice : effectivePrimaryPrice;
    formData.set('title', title.trim());
    formData.set('category', serviceCategory || categories[0] || '');
    formData.set('durationMinutes', String(durationMinutes));
    formData.set('bufferMinutes', String(bufferMinutes));
    formData.set('fullPrice', String(basePrice || 0));
    formData.set('currencyMode', currencyMode);
    formData.set('priceEgp', String(currencyMode === 'SDG' ? 0 : currencyMode === 'EGP' ? basePrice : priceEgp));
    formData.set('priceSdg', String(currencyMode === 'EGP' ? 0 : currencyMode === 'SDG' ? basePrice : priceSdg));
    formData.set('depositAmount', String(Math.max(0, depositAmount || 0)));
    formData.set('imageUrl', imageUrl.trim());
    formData.set('description', description.trim());

    const intakeQuestions = rulesEnabled
      ? questionsText
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(0, 5)
      : [];

    const configJson = serializeServiceConfig({
      pricingMode,
      maxPrice: pricingMode === 'range' ? Math.max(basePrice, maxPrice) : 0,
      unitLabel: useUnits ? unitLabel.trim() : '',
      minQty: 1,
      maxQty: useUnits ? Math.max(1, maxQty) : 1,
      variants: variantsEnabled ? variants.filter((v) => v.label.trim()) : [],
      addons: variantsEnabled ? addons.filter((a) => a.label.trim()) : [],
      prepChecklist: rulesEnabled ? prepChecklist.trim() : '',
      intakeQuestions,
      rentalReturnNote: rentalEnabled ? rentalReturnNote.trim() : '',
      collateralRequired: rentalEnabled ? collateralRequired : false,
    });
    formData.set('serviceConfig', configJson);
    onSave(formData);
  }

  const steps = [
    { id: 1 as const, label: isAr ? '١. الخدمة' : '1. Basics' },
    { id: 2 as const, label: isAr ? '٢. السعر' : '2. Pricing' },
    { id: 3 as const, label: isAr ? '٣. إضافات' : '3. Options' },
  ];

  const NextIcon = isAr ? ArrowLeft : ArrowRight;
  const PrevIcon = isAr ? ArrowRight : ArrowLeft;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submitForm();
      }}
      dir={isAr ? 'rtl' : 'ltr'}
      className="space-y-4"
    >
      {/* Clean 3-step stepper with continuous progress track */}
      <nav aria-label={isAr ? 'خطوات إضافة الخدمة' : 'Service setup steps'} className="relative rounded-2xl bg-stone-100 p-2">
        <div aria-hidden="true" className="mx-8 mb-2 h-1 overflow-hidden rounded-full bg-stone-200">
          <div
            style={{
              width: `${step === 1 ? 0 : step === 2 ? 50 : 100}%`,
              transition: 'width 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="h-full rounded-full bg-emerald-600"
          />
        </div>
        <div className="grid grid-cols-3 gap-2">
          {steps.map((item) => {
            const active = step === item.id;
            const completed = step > item.id && Boolean(title.trim());
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => goToStep(item.id)}
                className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-ink text-white shadow-sm'
                    : completed
                      ? 'bg-white text-emerald-800'
                      : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {completed && <Check size={13} className="shrink-0" />}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {stepError && (
        <p role="alert" className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800">
          {stepError}
        </p>
      )}

      {/* STEP 1: BASICS & PHOTO */}
      {step === 1 && (
        <div className="space-y-4">
          {!service && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-amber-50/80 px-3 py-2.5 text-xs">
              <span className="flex items-center gap-1 font-medium text-amber-950">
                <Zap size={13} strokeWidth={1.5} /> {isAr ? 'نوع سريع' : 'Quick type'}
              </span>
              {(
                [
                  ['fixed', isAr ? 'موعد عادي' : 'Standard Visit'],
                  ['unit', isAr ? 'بالعدد / الجرام' : 'Per Unit / Qty'],
                  ['rental', isAr ? 'إيجار' : 'Rental'],
                ] as const
              ).map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyQuickTemplate(preset)}
                  className="rounded-lg border border-amber-200 bg-white px-2.5 py-1 font-medium text-amber-950 transition-colors duration-150 hover:bg-amber-100"
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
            <label className="block text-sm font-bold text-stone-800">
              {isAr ? 'اسم الخدمة إيه؟ *' : 'Service name *'}
              <input
                required
                maxLength={128}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (stepError) setStepError('');
                }}
                placeholder={isAr ? 'مثال: قص شعر / كشف طبي / جلسة تصوير' : 'e.g. Haircut / Consultation / Studio Session'}
                className="field-input mt-1.5"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-bold text-stone-800">
                {isAr ? 'القسم' : 'Category'}
                <select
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
                    <option key={category} value={category}>
                      {categoryLabel(category)}
                    </option>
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
                    <button
                      type="button"
                      onClick={() => void createCategory()}
                      className="min-h-11 rounded-xl bg-emerald-700 px-3 text-xs font-bold text-white"
                    >
                      {isAr ? 'حفظ' : 'Add'}
                    </button>
                  </span>
                )}
                {categoryError && <span role="alert" className="mt-1 block text-xs text-rose-700">{categoryError}</span>}
              </label>

              <label className="text-sm font-bold text-stone-800">
                {isAr ? 'المدة' : 'Duration'}
                <select
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value) || 60)}
                  className="field-input mt-1.5"
                >
                  {!DURATIONS.some(([v]) => v === durationMinutes) && (
                    <option value={durationMinutes}>{durationMinutes}m</option>
                  )}
                  {DURATIONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block text-xs font-semibold text-stone-600">
              {isAr ? 'استراحة تجهيز بعد الموعد (اختياري)' : 'Cleanup break after visit (optional)'}
              <select
                value={bufferMinutes}
                onChange={(e) => setBufferMinutes(Number(e.target.value) || 0)}
                className="field-input mt-1"
              >
                {BREAKS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-bold text-stone-800">{isAr ? 'صورة الخدمة (اختياري)' : 'Photo (optional)'}</p>
              <button
                type="button"
                onClick={() => photoInput.current?.click()}
                disabled={uploadingPhoto}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-stone-100 px-3.5 text-xs font-bold text-stone-800 transition hover:bg-stone-200 disabled:opacity-60"
              >
                <Upload size={14} /> {uploadingPhoto ? (isAr ? 'جاري الرفع…' : 'Uploading…') : (isAr ? 'ارفع صورة' : 'Upload Photo')}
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

            {imageUrl && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 p-2.5">
                <img src={imageUrl} alt="Preview" className="h-14 w-14 rounded-lg object-cover" />
                <button
                  type="button"
                  onClick={() => {
                    setImageUrl('');
                    setPhotoError('');
                  }}
                  className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-800"
                >
                  {isAr ? 'حذف الصورة' : 'Remove'}
                </button>
              </div>
            )}
            {photoError && <p role="alert" className="text-xs font-semibold text-rose-700">{photoError}</p>}

            <label className="block text-xs font-bold text-stone-700">
              {isAr ? 'وصف مختصر (اختياري)' : 'Short description (optional)'}
              <textarea
                ref={descriptionRef}
                rows={2}
                maxLength={4096}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={isAr ? 'مثال: يشمل استشوار وتجهيز كامل…' : 'What is included?'}
                className="field-input mt-1"
              />
            </label>
            <SelectionFloatingToolbar
              targetRef={descriptionRef}
              value={description}
              onChangeValue={setDescription}
            />
          </div>

          <button
            type="button"
            onClick={() => goToStep(2)}
            className="primary-button flex w-full items-center justify-center gap-2 bg-ink py-4 text-sm"
          >
            {isAr ? 'التالي: السعر والعربون' : 'Next: Price & Deposit'} <NextIcon size={16} />
          </button>
        </div>
      )}

      {/* STEP 2: PRICE & DEPOSIT */}
      {step === 2 && (
        <div className="space-y-4">
          <div className="space-y-4 rounded-2xl bg-white p-4 shadow-sm">
            <div>
              <p className="mb-1.5 text-xs font-bold text-stone-700">{isAr ? 'العملة' : 'Currency'}</p>
              <div className="grid grid-cols-3 gap-2 text-xs font-bold">
                {(
                  [
                    ['EGP', isAr ? 'مصري (EGP)' : 'EGP'],
                    ['SDG', isAr ? 'سوداني (SDG)' : 'SDG'],
                    ['BOTH', isAr ? 'الاتنين (BOTH)' : 'Both'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleCurrencyModeChange(mode)}
                    className={`rounded-xl border py-2.5 transition ${
                      currencyMode === mode
                        ? 'border-ink bg-ink text-white'
                        : 'border-stone-200 bg-stone-50 text-stone-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="mb-1.5 text-xs font-bold text-stone-700">{isAr ? 'نوع السعر' : 'Price type'}</p>
              <div className="grid grid-cols-3 gap-2 text-xs font-bold">
                {(
                  [
                    ['fixed', isAr ? 'سعر ثابت' : 'Fixed'],
                    ['starting_from', isAr ? 'يبدأ من' : 'Starts at'],
                    ['range', isAr ? 'من – إلى' : 'Range'],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPricingMode(mode)}
                    className={`rounded-xl border py-2 text-xs font-bold transition ${
                      pricingMode === mode
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : 'border-stone-200 bg-stone-50 text-stone-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {currencyMode === 'BOTH' ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-bold text-stone-700">
                  {isAr ? 'السعر بالمصري (EGP)' : 'Price in EGP'}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={priceEgp}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setPriceEgp(val);
                      if (!fullPrice) setFullPrice(val);
                    }}
                    className="field-input mt-1"
                  />
                </label>
                <label className="text-xs font-bold text-stone-700">
                  {isAr ? 'السعر بالسوداني (SDG)' : 'Price in SDG'}
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={priceSdg}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setPriceSdg(val);
                      setFullPrice(val);
                    }}
                    className="field-input mt-1"
                  />
                </label>
              </div>
            ) : (
              <label className="block text-sm font-bold text-stone-800">
                {pricingMode === 'range'
                  ? isAr
                    ? `أقل سعر (${currencyMode})`
                    : `Minimum price (${currencyMode})`
                  : pricingMode === 'starting_from'
                    ? isAr
                      ? `يبدأ من (${currencyMode})`
                      : `Starts at (${currencyMode})`
                    : isAr
                      ? `السعر (${currencyMode})`
                      : `Price (${currencyMode})`}
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={effectivePrimaryPrice}
                  onChange={(e) => syncCurrencyPrice(Number(e.target.value) || 0)}
                  className="field-input mt-1.5"
                />
              </label>
            )}

            {pricingMode === 'range' && (
              <label className="block text-xs font-bold text-stone-700">
                {isAr ? `أعلى سعر (${activeCurrencyLabel})` : `Maximum price (${activeCurrencyLabel})`}
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(Number(e.target.value) || 0)}
                  className="field-input mt-1"
                />
              </label>
            )}

            <div className="rounded-2xl bg-stone-50 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="service-deposit-input" className="text-xs font-bold text-stone-800">
                  {isAr
                    ? `العربون المطلوب (${currencyMode === 'BOTH' ? `${depositBaseCurrency} الأساسي` : currencyMode})`
                    : `Deposit required (${currencyMode === 'BOTH' ? `${depositBaseCurrency} base` : currencyMode})`}
                </label>
                {effectivePrimaryPrice > 0 && (
                  <span className="text-[11px] font-semibold text-stone-500">
                    {formatCurrency(depositAmount, depositBaseCurrency)}
                  </span>
                )}
              </div>
              <input
                id="service-deposit-input"
                type="number"
                min="0"
                step="0.01"
                value={depositAmount}
                onChange={(e) => setDepositAmount(Number(e.target.value) || 0)}
                className="field-input mt-1.5 bg-white"
              />
              {effectivePrimaryPrice > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {[
                    [0, isAr ? 'بدون (0%)' : 'None (0%)'],
                    [25, '25%'],
                    [50, '50%'],
                    [100, isAr ? 'كامل (100%)' : 'Full (100%)'],
                  ].map(([pct, label]) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => applyDepositPercent(Number(pct))}
                      className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-bold text-stone-700 transition hover:border-ink"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-1.5 text-[11px] text-stone-500">
                {isAr
                  ? 'لو 0 يستخدم نسبة العربون العامة للمتجر.'
                  : 'Leave at 0 to use your default store deposit percentage.'}
              </p>
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-stone-50 p-3 text-xs font-bold">
              <span>{isAr ? 'الحساب بالوحدة / الجرام / الساعة؟' : 'Charge per unit / gram / hour?'}</span>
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
                  {isAr ? 'اسم الوحدة (مثال: جرام، شخص)' : 'Unit name (e.g. gram, guest)'}
                  <input
                    value={unitLabel}
                    maxLength={24}
                    onChange={(e) => setUnitLabel(e.target.value)}
                    placeholder={isAr ? 'جرام' : 'gram'}
                    className="field-input mt-1"
                  />
                </label>
                <label className="text-xs font-bold text-stone-700">
                  {isAr ? 'أقصى عدد مسموح' : 'Max quantity'}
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
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => goToStep(1)}
              className="flex min-h-12 items-center justify-center gap-1.5 rounded-full border border-stone-300 bg-white px-4 text-xs font-bold text-stone-800"
            >
              <PrevIcon size={15} /> {isAr ? 'السابق' : 'Back'}
            </button>
            <button
              type="button"
              onClick={() => goToStep(3)}
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] border border-stone-300 bg-stone-50 px-4 text-xs font-medium text-stone-800"
            >
              {isAr ? 'إضافات وشروط' : 'Options & rules'} <NextIcon size={15} />
            </button>
            <button
              type="submit"
              disabled={uploadingPhoto}
              className="primary-button flex min-h-11 items-center justify-center bg-ink px-4 text-xs disabled:opacity-60"
            >
              {service ? (isAr ? 'حفظ التعديلات' : 'Save changes') : (isAr ? 'نشر الخدمة' : 'Publish')}
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: OPTIONAL EXTRAS, QUESTIONS & RENTAL RULES */}
      {step === 3 && (
        <div className="space-y-3">
          {/* Switch 1: Variants & Add-ons */}
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
                  <SlidersHorizontal size={14} strokeWidth={1.5} className="text-stone-600" />
                  <span>{isAr ? 'أحجام / أنواع وإضافات اختيارية' : 'Variants / sizes & optional add-ons'}</span>
                </p>
                <p className="text-xs text-stone-500">
                  {isAr ? 'مثال: طول متوسط أو إكستنشن إضافي' : 'e.g. Medium / Large or paid extras'}
                </p>
              </div>
              <input
                type="checkbox"
                checked={variantsEnabled}
                onChange={(e) => setVariantsEnabled(e.target.checked)}
                className="h-5 w-5 accent-ink"
              />
            </label>

            {variantsEnabled && (
              <div className="mt-4 space-y-4 border-t border-stone-100 pt-3">
                <div>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-stone-700">
                      {isAr ? 'الأنواع أو الأحجام' : 'Options / Tiers'}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setVariants((prev) => [...prev, { id: makeOptionId('v'), label: '', priceDelta: 0 }])
                      }
                      className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-3 py-1 text-xs font-bold"
                    >
                      <Plus size={12} /> {isAr ? 'أضف نوع' : 'Add Option'}
                    </button>
                  </div>
                  <div className="mt-2 space-y-2">
                    {variants.map((variant, idx) => (
                      <div key={variant.id} className="flex items-center gap-2">
                        <input
                          value={variant.label}
                          maxLength={64}
                          placeholder={isAr ? 'اسم النوع' : 'Option name'}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((v, i) => (i === idx ? { ...v, label: e.target.value } : v)),
                            )
                          }
                          className="field-input min-w-0 flex-1 py-2 text-xs"
                        />
                        <input
                          type="number"
                          min="0"
                          placeholder={isAr ? '+زيادة' : '+Price'}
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
                      {isAr ? 'إضافات اختيارية' : 'Optional Add-ons'}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setAddons((prev) => [...prev, { id: makeOptionId('a'), label: '', price: 0 }])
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
                            setAddons((prev) =>
                              prev.map((a, i) => (i === idx ? { ...a, label: e.target.value } : a)),
                            )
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
          </div>

          {/* Switch 2: Prep checklist & questions */}
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
                  <ClipboardCheck size={14} strokeWidth={1.5} className="text-stone-600" />
                  <span>{isAr ? 'شروط تجهيز وأسئلة للعميل' : 'Prep checklist & client questions'}</span>
                </p>
                <p className="text-xs text-stone-500">
                  {isAr ? 'تنبيه يوافق عليه العميل قبل تأكيد الحجز' : 'Required condition or intake questions'}
                </p>
              </div>
              <input
                type="checkbox"
                checked={rulesEnabled}
                onChange={(e) => setRulesEnabled(e.target.checked)}
                className="h-5 w-5 accent-ink"
              />
            </label>

            {rulesEnabled && (
              <div className="mt-4 space-y-3 border-t border-stone-100 pt-3">
                <label className="block text-xs font-bold text-stone-700">
                  {isAr ? 'شرط يوافق عليه العميل' : 'Required checkbox note'}
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={prepChecklist}
                    onChange={(e) => setPrepChecklist(e.target.value)}
                    placeholder={isAr ? 'مثال: الحضور قبل الموعد بـ 10 دقائق' : 'e.g. Arrive 10 mins early'}
                    className="field-input mt-1 text-xs"
                  />
                </label>
                <label className="block text-xs font-bold text-stone-700">
                  {isAr ? 'أسئلة مطلوبة (كل سؤال في سطر)' : 'Intake questions (one per line)'}
                  <textarea
                    rows={2}
                    value={questionsText}
                    onChange={(e) => setQuestionsText(e.target.value)}
                    placeholder={isAr ? 'أي تفاصيل أو ملاحظات مهمة؟' : 'Any special notes or measurements?'}
                    className="field-input mt-1 text-xs"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Switch 3: Rental rules */}
          <div className="rounded-2xl bg-white p-4 shadow-sm">
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-stone-900">
                  <Tag size={14} strokeWidth={1.5} className="text-stone-600" />
                  <span>{isAr ? 'شروط إيجار وضمان' : 'Rental return & collateral'}</span>
                </p>
                <p className="text-xs text-stone-500">
                  {isAr ? 'موعد الإرجاع وطلب إثبات شخصية عند الاستلام' : 'Return deadline and ID requirement'}
                </p>
              </div>
              <input
                type="checkbox"
                checked={rentalEnabled}
                onChange={(e) => setRentalEnabled(e.target.checked)}
                className="h-5 w-5 accent-ink"
              />
            </label>

            {rentalEnabled && (
              <div className="mt-4 space-y-3 border-t border-stone-100 pt-3">
                <label className="block text-xs font-bold text-stone-700">
                  {isAr ? 'موعد الإرجاع' : 'Return deadline note'}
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
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => goToStep(2)}
              className="flex min-h-11 items-center justify-center gap-1.5 rounded-[10px] border border-stone-300 bg-white px-4 text-xs font-medium text-stone-800"
            >
              <PrevIcon size={15} /> {isAr ? 'السابق' : 'Back'}
            </button>
            <button
              type="submit"
              disabled={uploadingPhoto}
              className="primary-button flex min-h-11 items-center justify-center bg-ink px-4 text-sm disabled:opacity-60"
            >
              {service ? (isAr ? 'حفظ التعديلات' : 'Save changes') : (isAr ? 'نشر الخدمة الآن' : 'Publish service')}
            </button>
          </div>
        </div>
      )}
    </form>
  );
}
