'use client';

import { Bold, Check, Copy, Italic, Moon, Sun } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  clampElasticOffset,
  computeSwipeRatio,
  evaluatePasscodeFeedback,
  evaluatePasswordStrength,
  evaluatePhoneFeedback,
  HOLD_CONFIRM_DURATION_MS,
  prefersReducedMotion,
  readSavedTheme,
  toggleThemeWithOrigin,
  type UiTheme,
} from '@/lib/motion';

/* -------------------------------------------------------------------------- */
/* 01. Theme Switching (Circular Reveal From Toggle Origin)                   */
/* -------------------------------------------------------------------------- */

export function ThemeToggle({
  className = '',
  showLabel = false,
  lang = 'en',
}: {
  className?: string;
  showLabel?: boolean;
  lang?: 'ar' | 'en';
}) {
  const [theme, setTheme] = useState<UiTheme>('light');

  useEffect(() => {
    setTheme(readSavedTheme());
  }, []);

  const nextTheme: UiTheme = theme === 'dark' ? 'light' : 'dark';
  const label =
    nextTheme === 'dark'
      ? lang === 'ar'
        ? 'داكن'
        : 'Dark'
      : lang === 'ar'
        ? 'فاتح'
        : 'Light';

  return (
    <button
      type="button"
      onClick={(event) => void toggleThemeWithOrigin(event.currentTarget, nextTheme, setTheme)}
      aria-label={nextTheme === 'dark' ? 'Switch to dark theme' : 'Switch to light theme'}
      aria-pressed={theme === 'dark'}
      className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 text-xs font-medium text-stone-700 transition-colors duration-150 hover:bg-stone-50 ${className}`}
    >
      {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
      {showLabel && <span>{label}</span>}
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* 03. Skeleton Transition (Same Bounds · Zero Layout Shift Crossfade)        */
/* -------------------------------------------------------------------------- */

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton-shimmer rounded-xl ${className}`} />;
}

export function CrossfadeContent({
  loading,
  skeleton,
  children,
  className = '',
}: {
  loading: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      {loading ? (
        <div aria-busy="true">{skeleton}</div>
      ) : (
        <div className="animate-fade-content">{children}</div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 04. Live Input Feedback (Password Rules, Passcode & Phone Validation)      */
/* -------------------------------------------------------------------------- */

const STRENGTH_LABELS: Record<string, { en: string; ar: string; bar: string; badge: string }> = {
  empty: { en: '—', ar: '—', bar: 'bg-stone-200', badge: 'text-stone-400' },
  weak: { en: 'Weak', ar: 'ضعيفة', bar: 'bg-rose-500', badge: 'text-rose-700' },
  fair: { en: 'Fair', ar: 'متوسطة', bar: 'bg-amber-500', badge: 'text-amber-700' },
  good: { en: 'Good', ar: 'جيدة', bar: 'bg-lime-600', badge: 'text-lime-700' },
  strong: { en: 'Strong', ar: 'قوية', bar: 'bg-emerald-600', badge: 'text-emerald-700' },
};

export function PasswordStrengthMeter({
  password,
  minLength = 8,
  lang = 'en',
}: {
  password: string;
  minLength?: number;
  lang?: 'ar' | 'en';
}) {
  const feedback = useMemo(
    () => evaluatePasswordStrength(password, minLength),
    [password, minLength],
  );
  const style = STRENGTH_LABELS[feedback.level];
  const isAr = lang === 'ar';

  const rules = [
    {
      ok: feedback.checks.minLengthMet,
      label: isAr ? `${minLength}+ أحرف على الأقل` : `${minLength}+ characters`,
    },
    {
      ok: feedback.checks.hasNumber,
      label: isAr ? 'يحتوي على رقم' : 'Contains a number',
    },
    {
      ok: feedback.checks.hasSymbolOrUpper,
      label: isAr ? 'حرف كبير أو رمز' : 'Contains an uppercase letter or symbol',
    },
  ];

  return (
    <div className="mt-2 space-y-1.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-stone-500">{isAr ? 'قوة كلمة المرور' : 'Strength'}</span>
        <span className={`font-medium transition-colors duration-150 ${style.badge}`}>
          {isAr ? style.ar : style.en}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1" aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={`h-1.5 rounded-full transition-colors duration-150 ${
              feedback.score >= segment ? style.bar : 'bg-stone-200'
            }`}
          />
        ))}
      </div>
      <ul className="space-y-1 pt-0.5">
        {rules.map((rule) => (
          <li
            key={rule.label}
            className={`flex items-center gap-1.5 transition-colors duration-150 ${
              rule.ok ? 'font-medium text-emerald-700' : 'text-stone-500'
            }`}
          >
            <span
              className={`grid h-4 w-4 shrink-0 place-items-center rounded-full border transition-colors duration-150 ${
                rule.ok
                  ? 'border-emerald-600 bg-emerald-600 text-white'
                  : 'border-stone-300 bg-transparent text-transparent'
              }`}
            >
              <Check size={10} strokeWidth={2.5} />
            </span>
            <span>{rule.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PasscodeLiveFeedback({ passcode }: { passcode: string }) {
  const feedback = useMemo(() => evaluatePasscodeFeedback(passcode), [passcode]);
  if (!passcode) return null;

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
      <span
        className={`inline-flex items-center gap-1 ${feedback.minLengthMet ? 'font-medium text-emerald-700' : 'text-amber-700'}`}
      >
        {feedback.minLengthMet ? <Check size={11} strokeWidth={2} /> : null}
        {feedback.length}/12 chars (4+ needed)
      </span>
      {!feedback.notTrivial && (
        <span className="font-medium text-rose-700">Avoid identical repeated characters</span>
      )}
    </div>
  );
}

export function LivePhoneFeedback({
  phone,
  lang = 'en',
}: {
  phone: string;
  lang?: 'ar' | 'en';
}) {
  const status = useMemo(() => evaluatePhoneFeedback(phone), [phone]);
  const isAr = lang === 'ar';
  if (status.state === 'empty') return null;

  if (status.state === 'invalid') {
    return (
      <p className="mt-1 text-[11px] font-medium text-rose-700">
        {isAr ? (
          <>
            استخدم أرقاماً فقط مع رمز الدولة (مثل <bdi dir="ltr">+249</bdi>)
          </>
        ) : (
          'Use digits and country code only (e.g. +249)'
        )}
      </p>
    );
  }
  if (status.state === 'valid') {
    return (
      <p className="mt-1 flex items-center gap-1 text-[11px] font-medium text-emerald-700">
        <Check size={12} strokeWidth={1.75} /> {isAr ? 'رقم صالح' : 'Valid number'}
      </p>
    );
  }
  return (
    <p className="mt-1 text-[11px] text-stone-500 tabular-nums">
      {isAr ? `أدخل ${Math.max(1, 8 - status.digitsCount)} أرقام إضافية على الأقل` : `Enter ${Math.max(1, 8 - status.digitsCount)} more digits`}
    </p>
  );
}

/* -------------------------------------------------------------------------- */
/* 05. Elastic Overscroll (Resistance -> Release Spring Back)                 */
/* -------------------------------------------------------------------------- */

export function ElasticScrollContainer({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pullY, setPullY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const touchStartY = useRef<number | null>(null);
  const wheelDeltaAcc = useRef(0);
  const wheelReleaseTimer = useRef<number | null>(null);

  const springBack = useCallback(() => {
    setDragging(false);
    setPullY(0);
    wheelDeltaAcc.current = 0;
  }, []);

  useEffect(() => {
    return () => {
      if (wheelReleaseTimer.current) window.clearTimeout(wheelReleaseTimer.current);
    };
  }, []);

  function onTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    if (prefersReducedMotion()) return;
    touchStartY.current = e.touches[0]?.clientY ?? null;
    setDragging(true);
  }

  function onTouchMove(e: React.TouchEvent<HTMLDivElement>) {
    if (prefersReducedMotion() || touchStartY.current === null) return;
    const el = containerRef.current;
    if (!el) return;
    const currentY = e.touches[0]?.clientY ?? touchStartY.current;
    const dy = currentY - touchStartY.current;
    const atTop = el.scrollTop <= 1;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;

    if ((atTop && dy > 0) || (atBottom && dy < 0)) {
      setPullY(clampElasticOffset(dy, 24));
    } else if (pullY !== 0) {
      setPullY(0);
    }
  }

  function onWheel(e: React.WheelEvent<HTMLDivElement>) {
    if (prefersReducedMotion()) return;
    const el = containerRef.current;
    if (!el) return;
    const atTop = el.scrollTop <= 1;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    if ((atTop && e.deltaY < 0) || (atBottom && e.deltaY > 0)) {
      setDragging(false);
      wheelDeltaAcc.current = Math.max(-180, Math.min(180, wheelDeltaAcc.current - e.deltaY * 0.45));
      setPullY(clampElasticOffset(wheelDeltaAcc.current, 18));
      if (wheelReleaseTimer.current) window.clearTimeout(wheelReleaseTimer.current);
      wheelReleaseTimer.current = window.setTimeout(springBack, 110);
    }
  }

  return (
    <div
      ref={containerRef}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={springBack}
      onTouchCancel={springBack}
      onWheel={onWheel}
      className={`overscroll-contain ${className}`}
    >
      <div
        style={{
          transform: pullY ? `translate3d(0, ${pullY.toFixed(1)}px, 0)` : undefined,
          transition: dragging ? 'none' : 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: pullY ? 'transform' : 'auto',
        }}
      >
        {children}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 06. Swipe Actions (Drag -> Proportional Reveal -> Snap)                    */
/* -------------------------------------------------------------------------- */

export interface SwipeActionItem {
  id: string;
  label: string;
  tone: 'emerald' | 'rose' | 'stone' | 'amber';
  icon?: ReactNode;
  disabled?: boolean;
  onTrigger: () => void;
}

const SWIPE_TONE_CLASS: Record<SwipeActionItem['tone'], string> = {
  emerald: 'bg-emerald-700 text-white hover:bg-emerald-800',
  rose: 'bg-rose-700 text-white hover:bg-rose-800',
  amber: 'bg-amber-600 text-white hover:bg-amber-700',
  stone: 'bg-stone-800 text-white hover:bg-stone-900',
};

export function SwipeActionRow({
  actions,
  children,
  dir = 'ltr',
  className = '',
}: {
  actions: SwipeActionItem[];
  children: ReactNode;
  dir?: 'ltr' | 'rtl';
  className?: string;
}) {
  const [offsetX, setOffsetX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startPoint = useRef<{ x: number; y: number; baseOffset: number; locked: 'x' | 'y' | null } | null>(null);

  const actionWidth = Math.min(200, Math.max(76, actions.length * 76));
  const revealSideMultiplier = dir === 'rtl' ? 1 : -1;

  useEffect(() => {
    if (offsetX === 0) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOffsetX(0);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [offsetX]);

  if (actions.length === 0) {
    return <div className={className}>{children}</div>;
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select, textarea')) return;
    startPoint.current = { x: e.clientX, y: e.clientY, baseOffset: offsetX, locked: null };
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const start = startPoint.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;

    if (!start.locked) {
      if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
        start.locked = 'y';
        return;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        start.locked = 'x';
        setDragging(true);
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } else {
        return;
      }
    }

    if (start.locked !== 'x') return;
    const rawNext = start.baseOffset + dx;
    // Allow dragging cleanly toward revealSideMultiplier, gently clamp opposite side
    const min = dir === 'rtl' ? 0 : -actionWidth;
    const max = dir === 'rtl' ? actionWidth : 0;
    const clamped = Math.max(min, Math.min(max, rawNext));
    setOffsetX(clamped);
  }

  function finishDrag() {
    if (!startPoint.current) return;
    const wasLockedX = startPoint.current.locked === 'x';
    startPoint.current = null;
    setDragging(false);
    if (!wasLockedX) return;
    const snapped = Math.abs(offsetX) >= actionWidth * 0.42 ? revealSideMultiplier * actionWidth : 0;
    setOffsetX(snapped);
  }

  const ratio = computeSwipeRatio(offsetX, actionWidth);

  return (
    <div className={`relative overflow-hidden ${className}`}>
      {/* Proportional Reveal Tray */}
      <div
        aria-hidden={ratio === 0}
        className={`absolute inset-y-0 flex items-stretch gap-1 p-1.5 ${
          dir === 'rtl' ? 'left-0' : 'right-0'
        }`}
        style={{
          width: `${actionWidth}px`,
          opacity: ratio,
          transform: `translate3d(${((1 - ratio) * 18 * -revealSideMultiplier).toFixed(1)}px, 0, 0)`,
          transition: dragging ? 'none' : 'opacity 220ms ease, transform 240ms cubic-bezier(0.22, 1, 0.36, 1)',
          pointerEvents: ratio > 0.35 ? 'auto' : 'none',
        }}
      >
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            disabled={action.disabled}
            tabIndex={ratio > 0.5 ? 0 : -1}
            onClick={() => {
              setOffsetX(0);
              action.onTrigger();
            }}
            className={`flex flex-1 flex-col items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-medium transition-colors disabled:opacity-50 ${SWIPE_TONE_CLASS[action.tone]}`}
          >
            {action.icon}
            <span className="truncate">{action.label}</span>
          </button>
        ))}
      </div>

      {/* Sliding Foreground */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onClick={() => {
          if (Math.abs(offsetX) > 6) setOffsetX(0);
        }}
        style={{
          transform: offsetX ? `translate3d(${offsetX.toFixed(1)}px, 0, 0)` : undefined,
          transition: dragging ? 'none' : 'transform 260ms cubic-bezier(0.22, 1, 0.36, 1)',
          touchAction: 'pan-y',
        }}
        className="relative"
      >
        {children}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 07. Hold to Confirm (1.2s Fill Sweep · Early Release Cancels)              */
/* -------------------------------------------------------------------------- */

export function HoldToConfirmButton({
  onConfirm,
  disabled = false,
  durationMs = HOLD_CONFIRM_DURATION_MS,
  className = '',
  fillClassName = 'bg-rose-700/20',
  holdLabel,
  children,
  ariaLabel,
}: {
  onConfirm: () => void | Promise<void>;
  disabled?: boolean;
  durationMs?: number;
  className?: string;
  fillClassName?: string;
  holdLabel?: string;
  children: ReactNode;
  ariaLabel?: string;
}) {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const completedRef = useRef(false);

  const cancelHold = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHolding(false);
    setProgress(0);
  }, []);

  useEffect(() => () => cancelHold(), [cancelHold]);

  const startHold = useCallback(() => {
    if (disabled || holding) return;
    completedRef.current = false;
    setHolding(true);
    startTimeRef.current = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTimeRef.current;
      const pct = Math.min(1, elapsed / durationMs);
      setProgress(pct);
      if (pct >= 1) {
        rafRef.current = null;
        completedRef.current = true;
        setHolding(false);
        setProgress(0);
        void onConfirm();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [disabled, durationMs, holding, onConfirm]);

  function handleKeyDown(e: ReactKeyboardEvent<HTMLButtonElement>) {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      startHold();
    }
  }

  function handleKeyUp(e: ReactKeyboardEvent<HTMLButtonElement>) {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!completedRef.current) cancelHold();
    }
  }

  const remainingSec = ((1 - progress) * (durationMs / 1000)).toFixed(1);

  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={ariaLabel}
      onPointerDown={(e) => {
        if (e.button !== 0 && e.pointerType === 'mouse') return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        startHold();
      }}
      onPointerUp={cancelHold}
      onPointerCancel={cancelHold}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={cancelHold}
      className={`relative overflow-hidden select-none ${className}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 left-0 ${fillClassName}`}
        style={{
          width: `${Math.round(progress * 100)}%`,
          transition: holding ? 'none' : 'width 180ms ease-out',
        }}
      />
      <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
        {holding ? (
          <span>{holdLabel ? `${holdLabel} ${remainingSec}s` : `${remainingSec}s`}</span>
        ) : (
          children
        )}
      </span>
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* 08. Floating Toolbar (Anchored To Selection Bounds Inside Textarea)        */
/* -------------------------------------------------------------------------- */

function getTextareaSelectionAnchor(textarea: HTMLTextAreaElement): { x: number; y: number } | null {
  const start = textarea.selectionStart ?? 0;
  const end = textarea.selectionEnd ?? 0;
  if (end <= start) return null;

  const style = window.getComputedStyle(textarea);
  const mirror = document.createElement('div');
  const props = [
    'boxSizing',
    'width',
    'fontFamily',
    'fontSize',
    'fontWeight',
    'fontStyle',
    'letterSpacing',
    'lineHeight',
    'paddingTop',
    'paddingRight',
    'paddingBottom',
    'paddingLeft',
    'borderTopWidth',
    'borderRightWidth',
    'borderBottomWidth',
    'borderLeftWidth',
    'textTransform',
    'wordWrap',
  ] as const;

  mirror.style.position = 'fixed';
  mirror.style.visibility = 'hidden';
  mirror.style.pointerEvents = 'none';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.style.top = '0';
  mirror.style.left = '-9999px';
  for (const prop of props) {
    mirror.style[prop] = style[prop];
  }

  const mid = Math.floor((start + end) / 2);
  mirror.textContent = textarea.value.slice(0, mid);
  const marker = document.createElement('span');
  marker.textContent = textarea.value.slice(mid, mid + 1) || '.';
  mirror.appendChild(marker);
  document.body.appendChild(mirror);

  const markerOffsetTop = marker.offsetTop;
  const markerOffsetLeft = marker.offsetLeft;
  document.body.removeChild(mirror);

  const taRect = textarea.getBoundingClientRect();
  const x = taRect.left + markerOffsetLeft - textarea.scrollLeft;
  const y = taRect.top + markerOffsetTop - textarea.scrollTop;
  return { x, y };
}

export function SelectionFloatingToolbar({
  targetRef,
  value,
  onChangeValue,
  supportsFormatting = true,
  extraChips = [],
}: {
  targetRef: RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChangeValue: (next: string) => void;
  supportsFormatting?: boolean;
  extraChips?: { label: string; insertText: string }[];
}) {
  const [selectionState, setSelectionState] = useState<{
    start: number;
    end: number;
    text: string;
    x: number;
    y: number;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const updateSelection = useCallback(() => {
    const el = targetRef.current;
    if (!el || document.activeElement !== el) {
      setSelectionState(null);
      return;
    }
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (end <= start) {
      setSelectionState(null);
      return;
    }
    const text = el.value.slice(start, end);
    if (!text.trim()) {
      setSelectionState(null);
      return;
    }
    const anchor = getTextareaSelectionAnchor(el);
    if (!anchor) return;
    const safeX = Math.max(96, Math.min(window.innerWidth - 96, anchor.x));
    const safeY = Math.max(52, anchor.y - 10);
    setSelectionState({ start, end, text, x: safeX, y: safeY });
  }, [targetRef]);

  useEffect(() => {
    const el = targetRef.current;
    if (!el) return;
    const onSelectionEvent = () => updateSelection();
    const onBlur = () => window.setTimeout(() => setSelectionState(null), 150);
    el.addEventListener('mouseup', onSelectionEvent);
    el.addEventListener('keyup', onSelectionEvent);
    el.addEventListener('select', onSelectionEvent);
    el.addEventListener('scroll', onSelectionEvent, { passive: true });
    el.addEventListener('blur', onBlur);
    return () => {
      el.removeEventListener('mouseup', onSelectionEvent);
      el.removeEventListener('keyup', onSelectionEvent);
      el.removeEventListener('select', onSelectionEvent);
      el.removeEventListener('scroll', onSelectionEvent);
      el.removeEventListener('blur', onBlur);
    };
  }, [targetRef, updateSelection]);

  if (!selectionState) return null;

  function wrapSelection(marker: string) {
    if (!selectionState) return;
    const next =
      value.slice(0, selectionState.start) +
      marker +
      selectionState.text +
      marker +
      value.slice(selectionState.end);
    onChangeValue(next);
    setSelectionState(null);
  }

  function replaceSelection(replacement: string) {
    if (!selectionState) return;
    const next =
      value.slice(0, selectionState.start) + replacement + value.slice(selectionState.end);
    onChangeValue(next);
    setSelectionState(null);
  }

  return (
    <div
      role="toolbar"
      aria-label="Selection actions"
      onMouseDown={(e) => e.preventDefault()}
      style={{
        position: 'fixed',
        left: `${selectionState.x}px`,
        top: `${selectionState.y}px`,
        transform: 'translate(-50%, -100%)',
      }}
      className="z-[80] flex items-center gap-1 rounded-lg border border-stone-700 bg-stone-900 px-2 py-1 text-[11px] font-medium text-white shadow-sm animate-fade-content"
    >
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(selectionState.text).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1200);
          });
        }}
        className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-white/15"
      >
        {copied ? <Check size={12} /> : <Copy size={12} />}
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
      {supportsFormatting && (
        <>
          <button
            type="button"
            aria-label="Bold selection"
            onClick={() => wrapSelection('*')}
            className="rounded-md p-1.5 hover:bg-white/15"
          >
            <Bold size={12} />
          </button>
          <button
            type="button"
            aria-label="Italic selection"
            onClick={() => wrapSelection('_')}
            className="rounded-md p-1.5 hover:bg-white/15"
          >
            <Italic size={12} />
          </button>
        </>
      )}
      {extraChips.map((chip) => (
        <button
          key={chip.label}
          type="button"
          onClick={() => replaceSelection(chip.insertText)}
          className="rounded-md bg-white/15 px-2 py-1 text-[10px] hover:bg-white/25"
        >
          {chip.label}
        </button>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 09. Particle Feedback (Decorative · Fades in 360ms)                        */
/* -------------------------------------------------------------------------- */

interface BurstInstance {
  id: number;
  x: number;
  y: number;
  color: string;
}

const PARTICLE_VECTORS = [
  { dx: 0, dy: -22, rot: 45 },
  { dx: 16, dy: -16, rot: 90 },
  { dx: 22, dy: -2, rot: 140 },
  { dx: 15, dy: 14, rot: 190 },
  { dx: -2, dy: 20, rot: 220 },
  { dx: -17, dy: 14, rot: 270 },
  { dx: -22, dy: -3, rot: 310 },
  { dx: -15, dy: -17, rot: 350 },
];

export function useParticleBurst() {
  const [bursts, setBursts] = useState<BurstInstance[]>([]);
  const nextId = useRef(1);

  const triggerBurst = useCallback(
    (anchor?: HTMLElement | { x: number; y: number } | null, color = '#10b981') => {
      if (prefersReducedMotion() || typeof window === 'undefined') return;
      let x = window.innerWidth / 2;
      let y = window.innerHeight / 2;
      if (anchor && 'getBoundingClientRect' in anchor) {
        const rect = anchor.getBoundingClientRect();
        x = rect.left + rect.width / 2;
        y = rect.top + rect.height / 2;
      } else if (anchor && 'x' in anchor) {
        x = anchor.x;
        y = anchor.y;
      }
      const id = nextId.current++;
      setBursts((prev) => [...prev, { id, x, y, color }]);
      window.setTimeout(() => {
        setBursts((prev) => prev.filter((item) => item.id !== id));
      }, 390);
    },
    [],
  );

  return { bursts, triggerBurst };
}

export function ParticleBurstLayer({ bursts }: { bursts: BurstInstance[] }) {
  if (bursts.length === 0) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-[90] overflow-hidden">
      {bursts.map((burst) => (
        <div
          key={burst.id}
          style={{ left: `${burst.x}px`, top: `${burst.y}px` }}
          className="absolute"
        >
          {PARTICLE_VECTORS.map((vec, idx) => (
            <span
              key={idx}
              className="zahya-particle-dot absolute -left-1 -top-1 h-2 w-2 rounded-full"
              style={
                {
                  backgroundColor: idx % 2 === 0 ? burst.color : '#f59e0b',
                  '--dx': `${vec.dx}px`,
                  '--dy': `${vec.dy}px`,
                  '--rot': `${vec.rot}deg`,
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 10. Multi-Selection Stacking (Tactile Card Stack + Count Badge)            */
/* -------------------------------------------------------------------------- */

export interface StackCardItem {
  id: string;
  title: string;
  imageUrl?: string;
}

export function SelectedItemsStack({
  items,
  accentColor,
  onClick,
}: {
  items: StackCardItem[];
  accentColor?: string;
  onClick?: () => void;
}) {
  const preview = items.slice(-3);

  return (
    <button
      key={items.length}
      type="button"
      onClick={onClick}
      aria-label={`${items.length} selected items`}
      className="relative flex h-12 w-12 shrink-0 items-center justify-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
    >
      {preview.map((item, idx) => {
        const depth = preview.length - 1 - idx;
        const rotate = depth === 0 ? 0 : depth === 1 ? -7 : 7;
        const translateY = depth * 2;
        const translateX = depth === 0 ? 0 : depth === 1 ? -3 : 3;
        const scale = 1 - depth * 0.06;
        return (
          <span
            key={item.id}
            style={{
              transform: `translate3d(${translateX}px, ${translateY}px, 0) rotate(${rotate}deg) scale(${scale})`,
              zIndex: idx + 1,
              backgroundColor: accentColor || '#8b5e68',
            }}
            className="absolute inset-0 overflow-hidden rounded-lg border-2 border-white shadow-sm transition-transform duration-200"
          >
            {item.imageUrl ? (
              <img src={item.imageUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="grid h-full w-full place-items-center text-xs font-medium text-white">
                {item.title.trim().charAt(0).toUpperCase()}
              </span>
            )}
          </span>
        );
      })}
      <span className="absolute -right-1.5 -top-1.5 z-20 grid h-5 min-w-5 place-items-center rounded-md bg-ink px-1 text-[10px] font-medium tabular-nums text-white ring-2 ring-white">
        {items.length}
      </span>
    </button>
  );
}

/* -------------------------------------------------------------------------- */
/* 11. Empty-State Transition (Collapse 200ms -> Rise 220ms)                  */
/* -------------------------------------------------------------------------- */

export function EmptyStateTransition({
  isEmpty,
  emptyContent,
  children,
}: {
  isEmpty: boolean;
  emptyContent: ReactNode;
  children: ReactNode;
}) {
  return (
    <div>
      {isEmpty ? (
        <div className="animate-empty-rise">{emptyContent}</div>
      ) : (
        <div className="animate-fade-content">{children}</div>
      )}
    </div>
  );
}

export function CollapsingItem({
  collapsed,
  children,
  className = '',
}: {
  collapsed: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateRows: collapsed ? '0fr' : '1fr',
        opacity: collapsed ? 0 : 1,
        transition: 'grid-template-rows 200ms ease-out, opacity 180ms ease-out',
      }}
      className={className}
    >
      <div className="overflow-hidden">{children}</div>
    </div>
  );
}
