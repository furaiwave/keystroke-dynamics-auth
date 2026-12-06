import type { AuthStage, ContinuousAuthSession, VerificationDecision } from '@keystroke-auth/shared';
import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatTime(ms: number): string {
  if (ms < 1000) return `${ms.toFixed(0)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
}

export function formatScore(score: number): string {
  return new Intl.NumberFormat('uk-UA', { style: 'percent', maximumFractionDigits: 1 }).format(score);
}

export function getScoreColor(score: number): string {
  if (score >= 0.8) return 'text-green-600 dark:text-green-400';
  if (score >= 0.6) return 'text-yellow-600 dark:text-yellow-400';
  return 'text-red-600 dark:text-red-400';
}

export function getDecisionColor(decision: string): string {
  switch (decision) {
    case 'accept':
      return 'text-green-600 dark:text-green-400 bg-green-100 dark:bg-green-900/30';
    case 'challenge':
      return 'text-yellow-600 dark:text-yellow-400 bg-yellow-100 dark:bg-yellow-900/30';
    case 'reject':
      return 'text-red-600 dark:text-red-400 bg-red-100 dark:bg-red-900/30';
    case 'require_reenrollment':
      return 'text-orange-600 dark:text-orange-400 bg-orange-100 dark:bg-orange-900/30';
    default:
      return 'text-gray-600 dark:text-gray-400 bg-gray-100 dark:bg-gray-900/30';
  }
}

export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

export function debounce<T extends (...args: unknown[]) => unknown>(
  fn: T,
  delay: number
): (...args: Parameters<T>) => void {
  let timeoutId: ReturnType<typeof setTimeout>;
  return (...args: Parameters<T>) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}

export function throttle<T extends (...args: unknown[]) => unknown>(
  fn: T,
  limit: number
): (...args: Parameters<T>) => void {
  let inThrottle = false;
  return (...args: Parameters<T>) => {
    if (!inThrottle) {
      fn(...args);
      inThrottle = true;
      setTimeout(() => (inThrottle = false), limit);
    }
  };
}
export const decisionLabels: Record<VerificationDecision, string> = {
  accept: 'Підтверджено',
  reject: 'Відхилено',
  challenge: 'Потрібна додаткова перевірка',
  require_reenrollment: 'Потрібна повторна реєстрація',
};

export const stageLabels: Record<AuthStage, string> = {
  enrollment: 'Реєстрація профілю',
  verification: 'Перевірка',
  continuous: 'Безперервна перевірка',
  're-enrollment': 'Повторна реєстрація',
};

export const sessionStatusLabels: Record<ContinuousAuthSession['status'], string> = {
  active: 'Активний',
  suspended: 'Призупинений',
  terminated: 'Завершений',
  expired: 'Час сеансу вичерпано',
  challenged: 'Потрібна додаткова перевірка',
};
