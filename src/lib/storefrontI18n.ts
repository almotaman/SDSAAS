import { categoryLabel } from '@/lib/categories';
import { BUSINESS_VERTICALS, parseStoreConfig } from '@/lib/storefrontConfig';

export type UiLang = 'ar' | 'en';

export const LANG_STORAGE_KEY = 'zahya_lang';

const ARABIC_CATEGORIES: Record<string, string> = {
  general: 'عام',
  appointments: 'مواعيد',
  packages: 'باقات',
  rentals: 'إيجار',
  consultation: 'استشارة / كشف',
  'follow-up': 'متابعة',
  procedures: 'إجراءات',
  haircut: 'قص شعر',
  'beard & shave': 'لحية وحلاقة',
  sessions: 'جلسات',
  events: 'مناسبات',
  'studio rental': 'إيجار استوديو',
  '1-on-1 session': 'جلسة فردية',
  coaching: 'تدريب',
  workshops: 'ورش عمل',
  'standard rental': 'إيجار قياسي',
  premium: 'باقة مميزة',
  accessories: 'إكسسوارات',
  inspection: 'فحص',
  'full service': 'صيانة كاملة',
  'add-ons': 'إضافات',
  makeup: 'ميك اب',
  hair: 'شعر',
  bridal: 'باقة عروسة',
  dress_rental: 'إيجار فساتين',
  thobe_rental: 'إيجار ثياب',
};

export function localizedCategory(category: string, lang: UiLang): string {
  if (lang === 'ar') {
    const direct = ARABIC_CATEGORIES[category.toLowerCase()];
    if (direct) return direct;
  }
  return categoryLabel(category);
}

export interface StorefrontCopy {
  langToggleLabel: string;
  verifiedStudio: string;
  back: string;
  clear: string;
  close: string;
  details: string;
  compare: string;
  comparing: string;
  select: string;
  selected: string;
  remove: string;
  addMore: string;
  allServices: string;
  allWork: string;
  searchPlaceholder: string;
  noSearchResults: string;
  tapCardHint: string;
  tapCardWebHint: string;
  depositLabel: string;
  dueAtStudio: string;
  subtotal: string;
  total: string;
  noDepositNeeded: string;
  freeBookingBannerTitle: string;
  freeBookingBannerText: string;
  continueBtn: string;
  continueToBook: string;
  stepServices: string;
  stepTimeInfo: string;
  stepConfirm: string;
  yourServices: string;
  combinedDuration: string;
  currency: string;
  preferredSpecialist: string;
  anyAvailable: string;
  pickDate: string;
  availableTimes: string;
  checkingTimes: string;
  noSlotsForDuration: string;
  noSlotsDay: string;
  yourDetails: string;
  atStudio: string;
  homeService: string;
  homeAddress: string;
  homeAddressPlaceholder: string;
  fullName: string;
  namePlaceholder: string;
  whatsappPhone: string;
  prepNotesOptional: string;
  prepNotesPlaceholder: string;
  continueToPayBtn: string;
  summaryPayment: string;
  servicesLabel: string;
  whenLabel: string;
  specialistLabel: string;
  locationLabel: string;
  depositDueNow: string;
  payUsingHeader: string;
  copy: string;
  copied: string;
  uploadReceiptBtn: string;
  selectedFilePrefix: string;
  removeFile: string;
  confirmAppointment: string;
  submitVerifyReceipt: string;
  holdSlotUploadLater: string;
  sendBookingRequest: string;
  processingBooking: string;
  contactStudioBeforeRetry: string;
  confirmedTitle: string;
  confirmedBadge: string;
  pendingTitle: string;
  pendingBadge: string;
  rejectedTitle: string;
  rejectedBadge: string;
  unclearTitle: string;
  unclearBadge: string;
  qrReadyHeading: string;
  qrReadyHint: string;
  qrPendingHeading: string;
  qrPendingHint: string;
  openFullPass: string;
  reuploadClearer: string;
  uploadReceiptOptional: string;
  checkingReplacement: string;
  messageOnWhatsApp: string;
  bookAnother: string;
  continueBrowsing: string;
  serviceWord: (count: number) => string;
  compareTitle: string;
  compareNeedTwo: string;
  compareFeature: string;
  compareDuration: string;
  compareFullPrice: string;
  compareDeposit: string;
  compareSelect: string;
  addWord: string;
  removeFromSelection: string;
  selectThisService: string;
  durationWord: string;
  prepWord: string;
  personalizedFallback: string;
  closedBanner: string;
  open247: string;
  rescheduleTitle: string;
  cancelTitle: string;
  noUpcomingBookings: string;
  newDate: string;
  chooseSlot: string;
  saveNewTime: string;
  cancelBookingBtn: string;
  openInsideTelegramTitle: string;
  openInsideTelegramBody: string;
  // Web storefront extras
  bookAppointmentBtn: string;
  welcomeTo: string;
  eyebrowBeauty: string;
  studioAppointmentsNote: string;
  studioAndHomeNote: string;
  chooseServiceBtn: string;
  depositShownNote: string;
  portfolioEyebrow: string;
  portfolioTitle: string;
  appointmentsEyebrow: string;
  appointmentsTitle: string;
  noActiveServices: string;
  slotDurationSuffix: string;
  receiptOptionalLabel: string;
  receiptHelpText: string;
  progressUploading: string;
  progressSubmitting: string;
  progressVerifying: string;
  progressFinalizing: string;
  progressUpdating: string;
  progressTitle: string;
  progressReplaceTitle: string;
  progressSlowHint: string;
  errMissingSlot: string;
  errMissingNamePhone: string;
  errMissingAddress: string;
  errMissingChecklist: string;
  errMissingIntake: string;
  startingFromWord: string;
  perUnitWord: string;
  quantityLabel: string;
  chooseOptionLabel: string;
  optionalAddonsLabel: string;
  requiredChecklistTitle: string;
  requiredQuestionsTitle: string;
  answerPlaceholder: string;
  onSiteFeeLabel: string;
  onSiteFeeTbdNote: string;
  rentalReturnLabel: string;
  collateralRequiredLabel: string;
  estimatedPriceNote: string;
  infoAndNoticesTitle: string;
  includedAddonsInfoTitle: string;
  requiredCheckboxesHint: string;
  hasNoticesBadge: string;
  optionsAvailableBadge: string;
  checkAllLabel: string;
  bookLookBadge: string;
  bookServiceBadge: string;
  viewPhotoLabel: string;
  inspiredByPhotoLabel: string;
  servicesIncludedCount: (count: number) => string;
}

const AR_COPY: StorefrontCopy = {
  langToggleLabel: 'English',
  verifiedStudio: 'نشاط موثّق',
  back: 'رجوع',
  clear: 'مسح',
  close: 'إغلاق',
  details: 'التفاصيل',
  compare: 'قارن',
  comparing: 'في المقارنة',
  select: 'اختار',
  selected: 'مختار',
  remove: 'شيل',
  addMore: '+ ضيف خدمة تانية',
  allServices: 'كل الخدمات',
  allWork: 'كل الأعمال',
  searchPlaceholder: 'ابحث عن خدمة...',
  noSearchResults: 'مفيش خدمات مطابقة للبحث ده.',
  tapCardHint: 'اضغط على أي خدمة عشان تختارها أو تشيلها.',
  tapCardWebHint: 'اضغط على أي كارت عشان تضيف خدمة أو أكتر في حجز واحد.',
  depositLabel: 'العربون',
  dueAtStudio: 'الباقي عند الحضور',
  subtotal: 'الإجمالي',
  total: 'الإجمالي',
  noDepositNeeded: 'مفيش عربون',
  freeBookingBannerTitle: 'ادفع عند الحضور — مفيش عربون دلوقتي',
  freeBookingBannerText: 'أكد حجزك دلوقتي وهتاخد كود الدخول علطول!',
  continueBtn: 'كمل الحجز',
  continueToBook: 'كمل الحجز',
  stepServices: '١. الخدمات',
  stepTimeInfo: '٢. الموعد والبيانات',
  stepConfirm: '٣. التأكيد',
  yourServices: 'الخدمات اللي اخترتها',
  combinedDuration: 'الوقت الكلي',
  currency: 'العملة',
  preferredSpecialist: 'تفضل تحجز مع مين؟',
  anyAvailable: 'أي حد متاح',
  pickDate: 'اختار اليوم',
  availableTimes: 'الأوقات المتاحة',
  checkingTimes: 'بنشوف المواعيد المتاحة…',
  noSlotsForDuration: 'مفيش وقت فاضي يكفي المدة دي اليوم ده. جرب يوم تاني.',
  noSlotsDay: 'مفيش مواعيد متاحة اليوم ده. جرب يوم تاني.',
  yourDetails: 'بياناتك',
  atStudio: 'في الفرع',
  homeService: 'زيارة لموقعك / المنزل',
  homeAddress: 'العنوان بالتفصيل',
  homeAddressPlaceholder: 'الشارع، المنطقة، وأي علامة قريبة',
  fullName: 'الاسم الكامل',
  namePlaceholder: 'اكتب اسمك',
  whatsappPhone: 'رقم الواتساب / الموبايل',
  prepNotesOptional: 'ملاحظات إضافية (اختياري)',
  prepNotesPlaceholder: 'أي تفاصيل أو طلبات تحب تضيفها؟',
  continueToPayBtn: 'راجع وأكّد الحجز',
  summaryPayment: 'ملخص الحجز والدفع',
  servicesLabel: 'الخدمات',
  whenLabel: 'الموعد',
  specialistLabel: 'المختص',
  locationLabel: 'المكان',
  depositDueNow: 'العربون المطلوب دلوقتي',
  payUsingHeader: 'حوّل العربون على:',
  copy: 'نسخ',
  copied: 'اتنسخ!',
  uploadReceiptBtn: 'ارفع صورة الإيصال (صورة أو PDF)',
  selectedFilePrefix: 'تم اختيار:',
  removeFile: 'شيل الصورة',
  confirmAppointment: 'أكّد الحجز دلوقتي',
  submitVerifyReceipt: 'ابعت وأكّد بالإيصال',
  holdSlotUploadLater: 'احجز الموعد وأدفع لاحقاً',
  sendBookingRequest: 'ابعت طلب الحجز',
  processingBooking: 'جاري تسجيل حجزك…',
  contactStudioBeforeRetry: 'تواصل مع المكان قبل ما تحاول تاني',
  confirmedTitle: 'حجزك اتأكد! 🎉',
  confirmedBadge: 'حجز مؤكد',
  pendingTitle: 'طلبك وصلنا! ⏳',
  pendingBadge: 'في انتظار التأكيد',
  rejectedTitle: 'الإيصال محتاج مراجعة',
  rejectedBadge: 'الإيصال غير مقبول',
  unclearTitle: 'الصورة مش واضحة',
  unclearBadge: 'محتاجين صورة أوضح',
  qrReadyHeading: 'كود الدخول الخاص بك ✅',
  qrReadyHint: 'ورّي الكود ده عند الوصول!',
  qrPendingHeading: 'كود الحجز الخاص بك 🎟️',
  qrPendingHint: 'احتفظ بالكود ده — هيتفعّل للدخول أول ما يتم تأكيد الموعد.',
  openFullPass: 'افتح الكود بحجم كبير',
  reuploadClearer: 'ارفع صورة إيصال أوضح',
  uploadReceiptOptional: 'ارفع صورة الإيصال (اختياري)',
  checkingReplacement: 'بنراجع الإيصال الجديد…',
  messageOnWhatsApp: 'راسلنا على واتساب',
  bookAnother: 'احجز موعد تاني',
  continueBrowsing: 'رجوع للخدمات',
  serviceWord: (count) => (count === 1 ? 'خدمة واحدة' : count === 2 ? 'خدمتين' : `${count} خدمات`),
  compareTitle: 'مقارنة الخدمات',
  compareNeedTwo: 'اختار خدمتين أو تلاتة بـ "قارن" عشان تشوفهم جنب بعض.',
  compareFeature: 'التفاصيل',
  compareDuration: 'المدة',
  compareFullPrice: 'السعر الكامل',
  compareDeposit: 'العربون',
  compareSelect: 'الاختيار',
  addWord: 'ضيف',
  removeFromSelection: 'شيل من الحجز',
  selectThisService: 'اختار الخدمة دي',
  durationWord: 'المدة',
  prepWord: 'تجهيز',
  personalizedFallback: 'خدمة مميزة ومخصصة لاحتياجاتك.',
  closedBanner: 'الحجز أونلاين متوقف مؤقتاً دلوقتي.',
  open247: 'مفتوح 24 ساعة في الأيام المختارة.',
  rescheduleTitle: 'تغيير موعد الحجز',
  cancelTitle: 'إلغاء الحجز',
  noUpcomingBookings: 'مفيش حجوزات جاية دلوقتي.',
  newDate: 'اختار اليوم الجديد',
  chooseSlot: 'اختار الوقت',
  saveNewTime: 'حفظ الموعد الجديد',
  cancelBookingBtn: 'إلغاء الحجز ده',
  openInsideTelegramTitle: 'افتح الصفحة دي من داخل تيليجرام',
  openInsideTelegramBody: 'عشان تعدل أو تلغي حجزك، افتح البوت على تيليجرام واضغط من جواه.',
  bookAppointmentBtn: 'احجز موعد',
  welcomeTo: 'أهلاً بك في',
  eyebrowBeauty: 'مواعيد وخدمات وإيجار',
  studioAppointmentsNote: 'الحجز متاح في الفرع.',
  studioAndHomeNote: 'متاح الحجز في الفرع أو زيارة لموقعك.',
  chooseServiceBtn: 'اختار خدمتك دلوقتي',
  depositShownNote: 'العربون المطلوب لتثبيت الموعد مكتوب عند كل خدمة.',
  portfolioEyebrow: 'معرض الأعمال',
  portfolioTitle: 'أعمالنا وتجهيزاتنا.',
  appointmentsEyebrow: 'الخدمات والحجز',
  appointmentsTitle: 'اختار خدمة أو أكتر واحجز وقتك.',
  noActiveServices: 'مفيش خدمات متاحة دلوقتي.',
  slotDurationSuffix: 'مدة الخدمة',
  receiptOptionalLabel: 'صورة الإيصال (اختياري)',
  receiptHelpText: 'صور عادية أو ملف PDF لحد 20 ميجا.',
  progressUploading: 'بنرفع الإيصال...',
  progressSubmitting: 'بنبعت بيانات الحجز...',
  progressVerifying: 'بنتأكد من الإيصال...',
  progressFinalizing: 'بنثبت الموعد...',
  progressUpdating: 'بنحدّث الحجز...',
  progressTitle: 'خطوات الحجز',
  progressReplaceTitle: 'تحديث الإيصال',
  progressSlowHint: 'العملية واخدة ثواني زيادة، سيب الشاشة مفتوحة وماتدوسش تاني.',
  errMissingSlot: 'اختار اليوم والوقت المتاح الأول.',
  errMissingNamePhone: 'اكتب اسمك ورقم الواتساب / الموبايل.',
  errMissingAddress: 'اكتب العنوان بالتفصيل للزيارة الخارجية.',
  errMissingChecklist: 'لازم توافق على شروط التجهيز قبل ما تكمل.',
  errMissingIntake: 'من فضلك جاوب على كل الأسئلة المطلوبة.',
  startingFromWord: 'يبدأ من',
  perUnitWord: 'لكل',
  quantityLabel: 'الكمية / العدد',
  chooseOptionLabel: 'اختار النوع / الحجم',
  optionalAddonsLabel: 'إضافات اختيارية',
  requiredChecklistTitle: 'تأكيد وشروط مهمة',
  requiredQuestionsTitle: 'أسئلة مطلوبة للحجز',
  answerPlaceholder: 'اكتب إجابتك هنا...',
  onSiteFeeLabel: 'رسوم الانتقال للموقع',
  onSiteFeeTbdNote: 'مصاريف الانتقال / الترحيل بتتحدد حسب المسافة والموقع',
  rentalReturnLabel: 'موعد الإرجاع:',
  collateralRequiredLabel: 'يتطلب ضمان (بطاقة أو جواز)',
  estimatedPriceNote: 'السعر النهائي يتحدد حسب التفاصيل والاختيار',
  infoAndNoticesTitle: 'معلومات وتنبيهات مهمة',
  includedAddonsInfoTitle: 'الخيارات والإضافات المتاحة',
  requiredCheckboxesHint: 'علّم على كل نقطة تحت للتأكيد والمواصلة',
  hasNoticesBadge: 'معلومات وتنبيهات',
  optionsAvailableBadge: 'خيارات وإضافات',
  checkAllLabel: 'تحديد الكل',
  bookLookBadge: 'احجز اللوك',
  bookServiceBadge: 'احجز الآن',
  viewPhotoLabel: 'عرض الصورة',
  inspiredByPhotoLabel: 'من الصورة:',
  servicesIncludedCount: (count: number) => (count === 1 ? 'خدمة واحدة' : `${count} خدمات`),
};

const EN_COPY: StorefrontCopy = {
  langToggleLabel: 'عربي',
  verifiedStudio: 'Verified Business',
  back: 'Back',
  clear: 'Clear',
  close: 'Close',
  details: 'Details',
  compare: 'Compare',
  comparing: 'Comparing',
  select: 'Select',
  selected: 'Selected',
  remove: 'Remove',
  addMore: '+ Add more',
  allServices: 'All services',
  allWork: 'All work',
  searchPlaceholder: 'Search services...',
  noSearchResults: 'No services match that search.',
  tapCardHint: 'Tap any card to add or remove it.',
  tapCardWebHint: 'Tap any card to combine one or more services into one visit.',
  depositLabel: 'Deposit',
  dueAtStudio: 'Left to pay later',
  subtotal: 'Total',
  total: 'Total',
  noDepositNeeded: 'No deposit needed',
  freeBookingBannerTitle: 'Pay when you arrive — No deposit needed',
  freeBookingBannerText: 'Tap confirm below to lock your spot and get your QR pass right away!',
  continueBtn: 'Continue',
  continueToBook: 'Continue to Book',
  stepServices: '1. Services',
  stepTimeInfo: '2. Time & Info',
  stepConfirm: '3. Confirm',
  yourServices: 'Your Services',
  combinedDuration: 'Total time',
  currency: 'Currency',
  preferredSpecialist: 'Who would you like?',
  anyAvailable: 'Anyone available',
  pickDate: 'Pick a day',
  availableTimes: 'Open times',
  checkingTimes: 'Finding open times…',
  noSlotsForDuration: 'No open window fits this total time on that day. Try another day.',
  noSlotsDay: 'No open times left for this day. Pick another day.',
  yourDetails: 'Your Details',
  atStudio: 'At Location',
  homeService: 'On-site / Home Visit',
  homeAddress: 'Visit address',
  homeAddressPlaceholder: 'Street, area, landmarks',
  fullName: 'Full name',
  namePlaceholder: 'Type your name',
  whatsappPhone: 'WhatsApp / Phone number',
  prepNotesOptional: 'Extra notes (optional)',
  prepNotesPlaceholder: 'Any details or special requests?',
  continueToPayBtn: 'Review & Confirm',
  summaryPayment: 'Review & Pay',
  servicesLabel: 'Services',
  whenLabel: 'When',
  specialistLabel: 'Specialist',
  locationLabel: 'Place',
  depositDueNow: 'Deposit to pay now',
  payUsingHeader: 'Send deposit here:',
  copy: 'Copy',
  copied: 'Copied!',
  uploadReceiptBtn: 'Upload Receipt Photo or PDF',
  selectedFilePrefix: 'Picked:',
  removeFile: 'Remove file',
  confirmAppointment: 'Confirm Booking',
  submitVerifyReceipt: 'Send & Check Receipt',
  holdSlotUploadLater: 'Book & Pay Later',
  sendBookingRequest: 'Book Now',
  processingBooking: 'Booking your spot…',
  contactStudioBeforeRetry: 'Contact business before retrying',
  confirmedTitle: 'You are booked! 🎉',
  confirmedBadge: 'Booking Confirmed',
  pendingTitle: 'Got your booking! ⏳',
  pendingBadge: 'Waiting Confirmation',
  rejectedTitle: 'Receipt needs another try',
  rejectedBadge: 'Receipt Not Accepted',
  unclearTitle: 'Photo not clear',
  unclearBadge: 'Clearer Photo Needed',
  qrReadyHeading: 'Your Door QR Pass ✅',
  qrReadyHint: 'Show this QR code when you arrive!',
  qrPendingHeading: 'Your Booking QR Code 🎟️',
  qrPendingHint: 'Save this code — it activates for check-in once your booking is confirmed.',
  openFullPass: 'Open full-screen QR',
  reuploadClearer: 'Upload Clearer Receipt',
  uploadReceiptOptional: 'Upload Receipt Photo / PDF',
  checkingReplacement: 'Checking new receipt…',
  messageOnWhatsApp: 'Chat on WhatsApp',
  bookAnother: 'Book another visit',
  continueBrowsing: 'Back to services',
  serviceWord: (count) => `${count} service${count === 1 ? '' : 's'}`,
  compareTitle: 'Compare Services',
  compareNeedTwo: 'Pick 2 or 3 services with Compare to view them side by side.',
  compareFeature: 'Info',
  compareDuration: 'Time',
  compareFullPrice: 'Price',
  compareDeposit: 'Deposit',
  compareSelect: 'Pick',
  addWord: 'Add',
  removeFromSelection: 'Remove from visit',
  selectThisService: 'Pick this service',
  durationWord: 'Time',
  prepWord: 'prep',
  personalizedFallback: 'Tailored service appointment.',
  closedBanner: 'Online booking is temporarily paused for this business.',
  open247: 'Open 24/7 on selected days.',
  rescheduleTitle: 'Pick a New Time',
  cancelTitle: 'Cancel Booking',
  noUpcomingBookings: 'No upcoming bookings found.',
  newDate: 'New day',
  chooseSlot: 'Pick a time',
  saveNewTime: 'Save New Time',
  cancelBookingBtn: 'Cancel Booking',
  openInsideTelegramTitle: 'Open inside Telegram',
  openInsideTelegramBody: 'To change or cancel your booking, open it from the business bot inside Telegram.',
  bookAppointmentBtn: 'Book now',
  welcomeTo: 'Welcome to',
  eyebrowBeauty: 'Appointments, services & rentals',
  studioAppointmentsNote: 'On-location appointments available.',
  studioAndHomeNote: 'On-location and on-site/home visits available.',
  chooseServiceBtn: 'Pick a service',
  depositShownNote: 'Deposit needed to hold your spot is shown on each card.',
  portfolioEyebrow: 'Portfolio',
  portfolioTitle: 'Work & highlights.',
  appointmentsEyebrow: 'Services',
  appointmentsTitle: 'Pick one or more services.',
  noActiveServices: 'No services are open right now.',
  slotDurationSuffix: 'visit',
  receiptOptionalLabel: 'Receipt photo (optional)',
  receiptHelpText: 'Photo or PDF up to 20 MB.',
  progressUploading: 'Uploading photo...',
  progressSubmitting: 'Sending booking...',
  progressVerifying: 'Checking receipt...',
  progressFinalizing: 'Saving booking...',
  progressUpdating: 'Updating booking...',
  progressTitle: 'Booking progress',
  progressReplaceTitle: 'Updating receipt',
  progressSlowHint: 'Taking a few extra seconds — please keep this open.',
  errMissingSlot: 'Pick a day and time first.',
  errMissingNamePhone: 'Type your name and WhatsApp / phone number.',
  errMissingAddress: 'Type your address for the on-site visit.',
  errMissingChecklist: 'Please accept the preparation / policy conditions first.',
  errMissingIntake: 'Please answer all required booking questions.',
  startingFromWord: 'From',
  perUnitWord: 'per',
  quantityLabel: 'Quantity',
  chooseOptionLabel: 'Select option',
  optionalAddonsLabel: 'Optional add-ons',
  requiredChecklistTitle: 'Required Policy / Prep Check',
  requiredQuestionsTitle: 'Required Questions',
  answerPlaceholder: 'Type your answer...',
  onSiteFeeLabel: 'On-site / travel fee',
  onSiteFeeTbdNote: 'Travel / delivery fee is calculated by distance and address.',
  rentalReturnLabel: 'Return deadline:',
  collateralRequiredLabel: 'ID / Passport collateral required',
  estimatedPriceNote: 'Final price depends on selected options/details',
  infoAndNoticesTitle: 'Important Info & Notices',
  includedAddonsInfoTitle: 'Available Options & Add-ons',
  requiredCheckboxesHint: 'Check each box below to confirm and continue',
  hasNoticesBadge: 'Info & Notices',
  optionsAvailableBadge: 'Options & Add-ons',
  checkAllLabel: 'Check all',
  bookLookBadge: 'Book look',
  bookServiceBadge: 'Book now',
  viewPhotoLabel: 'View photo',
  inspiredByPhotoLabel: 'From photo:',
  servicesIncludedCount: (count: number) => (count === 1 ? '1 service' : `${count} services`),
};

export function getStorefrontCopy(lang: UiLang, storeConfigRaw?: string): StorefrontCopy {
  const base = lang === 'ar' ? AR_COPY : EN_COPY;
  if (!storeConfigRaw) return base;
  const preset = BUSINESS_VERTICALS[parseStoreConfig(storeConfigRaw).businessType];
  if (!preset || preset.id === 'general') return base;
  return {
    ...base,
    verifiedStudio: lang === 'ar' ? preset.verifiedBadgeAr : preset.verifiedBadgeEn,
    atStudio: lang === 'ar' ? preset.placeAtAr : preset.placeAtEn,
    specialistLabel: lang === 'ar' ? preset.specialistAr : preset.specialistEn,
    eyebrowBeauty: lang === 'ar' ? preset.labelAr : preset.labelEn,
  };
}

export function readSavedUiLang(): UiLang {
  if (typeof window === 'undefined') return 'ar';
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'en' || saved === 'ar') return saved;
  } catch {
    // Ignore storage access errors in private webviews.
  }
  return 'ar';
}

export function saveUiLang(lang: UiLang): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // Ignore storage access errors.
  }
}
