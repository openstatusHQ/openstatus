// days-left at which the sidebar banner and switcher turn warning
export const TRIAL_BANNER_DAYS = 3;

const HOUR_MS = 3_600_000;

// `trialDaysLeft` rounds up, so on the last day it reads "1 day" with minutes left.
export function formatTrialTimeLeft(trialEndsAt: Date, now = Date.now()) {
  const msLeft = trialEndsAt.getTime() - now;
  if (msLeft >= 24 * HOUR_MS) {
    const days = Math.ceil(msLeft / (24 * HOUR_MS));
    return days === 1 ? "1 day" : `${days} days`;
  }
  const hours = Math.max(1, Math.ceil(msLeft / HOUR_MS));
  return hours === 1 ? "1 hour" : `${hours} hours`;
}

export function formatCard(card: { brand: string; last4: string | null }) {
  const brand = card.brand.charAt(0).toUpperCase() + card.brand.slice(1);
  return card.last4 ? `${brand} ending in ${card.last4}` : brand;
}
