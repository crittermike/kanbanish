export const CUSTOM_TIMER_MIN_MINUTES = 0.5;
export const CUSTOM_TIMER_MAX_MINUTES = 60;

/**
 * Converts a custom-minutes input value to a timer duration in seconds.
 * Returns null when the value would not start a valid timer: empty, not a
 * number, or outside CUSTOM_TIMER_MIN_MINUTES..CUSTOM_TIMER_MAX_MINUTES.
 */
export const parseCustomTimerSeconds = (value) => {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (String(value).trim() === '') return null;
  const mins = Number(value);
  if (!Number.isFinite(mins)) return null;
  if (mins < CUSTOM_TIMER_MIN_MINUTES || mins > CUSTOM_TIMER_MAX_MINUTES) return null;
  const seconds = Math.round(mins * 60);
  return seconds > 0 ? seconds : null;
};
