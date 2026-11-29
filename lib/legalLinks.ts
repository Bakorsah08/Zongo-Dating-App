/**
 * Public URLs for legal and support pages. Set these in the hosting environment once the
 * pages are published (both stores require a privacy policy URL).
 */
export const LEGAL_LINKS = {
  terms: (import.meta.env.VITE_TERMS_URL as string | undefined)?.trim() || '',
  privacy: (import.meta.env.VITE_PRIVACY_URL as string | undefined)?.trim() || '',
  guidelines: (import.meta.env.VITE_GUIDELINES_URL as string | undefined)?.trim() || '',
  supportEmail: (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined)?.trim() || '',
};
