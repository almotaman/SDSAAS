export type UiTheme = 'light' | 'dark';

export const UI_THEME_STORAGE_KEY = 'zahya_ui_theme';
export const HOLD_CONFIRM_DURATION_MS = 1200;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function readSavedTheme(): UiTheme {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved = window.localStorage.getItem(UI_THEME_STORAGE_KEY);
    return saved === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function applyUiTheme(theme: UiTheme): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  try {
    window.localStorage.setItem(UI_THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota errors in restricted privacy contexts.
  }
}

export function computeRevealRadius(
  originX: number,
  originY: number,
  viewportWidth: number,
  viewportHeight: number,
): number {
  const maxX = Math.max(originX, viewportWidth - originX);
  const maxY = Math.max(originY, viewportHeight - originY);
  return Math.ceil(Math.hypot(maxX, maxY));
}

export async function toggleThemeWithOrigin(
  originElement: HTMLElement | null,
  nextTheme: UiTheme,
  onApplied?: (theme: UiTheme) => void,
): Promise<void> {
  const commit = () => {
    applyUiTheme(nextTheme);
    onApplied?.(nextTheme);
  };

  if (
    typeof document === 'undefined' ||
    typeof window === 'undefined' ||
    prefersReducedMotion() ||
    typeof (document as Document & { startViewTransition?: unknown }).startViewTransition !== 'function'
  ) {
    commit();
    return;
  }

  const rect = originElement?.getBoundingClientRect();
  const originX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const originY = rect ? rect.top + rect.height / 2 : 24;
  const endRadius = computeRevealRadius(originX, originY, window.innerWidth, window.innerHeight);

  type ViewTransitionDoc = Document & {
    startViewTransition: (cb: () => void) => { ready: Promise<void> };
  };

  try {
    const transition = (document as ViewTransitionDoc).startViewTransition(() => {
      commit();
    });
    await transition.ready;
    document.documentElement.animate(
      {
        clipPath: [
          `circle(0px at ${originX}px ${originY}px)`,
          `circle(${endRadius}px at ${originX}px ${originY}px)`,
        ],
      },
      {
        duration: 420,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        pseudoElement: '::view-transition-new(root)',
      },
    );
  } catch {
    commit();
  }
}

export interface PasswordStrengthFeedback {
  level: 'empty' | 'weak' | 'fair' | 'good' | 'strong';
  score: 0 | 1 | 2 | 3 | 4;
  checks: {
    minLengthMet: boolean;
    hasNumber: boolean;
    hasSymbolOrUpper: boolean;
  };
}

export function evaluatePasswordStrength(password: string, minLength = 8): PasswordStrengthFeedback {
  const minLengthMet = password.length >= minLength;
  const hasNumber = /\d/.test(password);
  const hasSymbolOrUpper = /[^A-Za-z0-9\s]/.test(password) || /[A-Z]/.test(password);

  if (!password) {
    return {
      level: 'empty',
      score: 0,
      checks: { minLengthMet: false, hasNumber: false, hasSymbolOrUpper: false },
    };
  }

  const metCount = Number(minLengthMet) + Number(hasNumber) + Number(hasSymbolOrUpper);
  if (!minLengthMet) {
    return {
      level: 'weak',
      score: 1,
      checks: { minLengthMet, hasNumber, hasSymbolOrUpper },
    };
  }
  if (metCount === 1) {
    return {
      level: 'fair',
      score: 2,
      checks: { minLengthMet, hasNumber, hasSymbolOrUpper },
    };
  }
  if (metCount === 2) {
    return {
      level: 'good',
      score: 3,
      checks: { minLengthMet, hasNumber, hasSymbolOrUpper },
    };
  }
  return {
    level: 'strong',
    score: 4,
    checks: { minLengthMet, hasNumber, hasSymbolOrUpper },
  };
}

export function evaluatePasscodeFeedback(passcode: string): {
  length: number;
  minLengthMet: boolean;
  withinMax: boolean;
  notTrivial: boolean;
  valid: boolean;
} {
  const trimmed = passcode.trim();
  const minLengthMet = trimmed.length >= 4;
  const withinMax = trimmed.length <= 12;
  const notTrivial = trimmed.length === 0 || new Set(trimmed).size > 1;
  return {
    length: trimmed.length,
    minLengthMet,
    withinMax,
    notTrivial,
    valid: minLengthMet && withinMax && notTrivial,
  };
}

export function evaluatePhoneFeedback(phone: string): {
  state: 'empty' | 'typing' | 'valid' | 'invalid';
  digitsCount: number;
} {
  const trimmed = phone.trim();
  if (!trimmed) return { state: 'empty', digitsCount: 0 };
  const hasInvalidChars = /[^\d+\s()-]/.test(trimmed);
  const digitsCount = trimmed.replace(/\D/g, '').length;
  if (hasInvalidChars) return { state: 'invalid', digitsCount };
  if (digitsCount >= 8) return { state: 'valid', digitsCount };
  return { state: 'typing', digitsCount };
}

export function clampElasticOffset(rawDelta: number, maxPull = 26): number {
  if (!Number.isFinite(rawDelta) || rawDelta === 0) return 0;
  const sign = rawDelta < 0 ? -1 : 1;
  const abs = Math.abs(rawDelta);
  return sign * maxPull * (1 - Math.exp(-abs / 95));
}

export function computeSwipeRatio(offsetX: number, maxRevealWidth = 140): number {
  if (maxRevealWidth <= 0 || !Number.isFinite(offsetX)) return 0;
  return Math.max(0, Math.min(1, Math.abs(offsetX) / maxRevealWidth));
}
