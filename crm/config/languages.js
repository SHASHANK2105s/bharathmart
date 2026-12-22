'use strict';

// Languages a customer may ask for and a salesman may speak (30 Nov 2026, owner: "language barrier" call outcome).
// The Super Admin ticks each salesman's languages in Team & users; a customer who cannot talk in the salesman's
// language is handed to a salesman who speaks theirs (routes/leads.js POST /:id/language-handover).
const LANGUAGES = ['English', 'Hindi', 'Kannada', 'Tamil', 'Telugu', 'Malayalam', 'Marathi', 'Gujarati', 'Bengali',
  'Punjabi', 'Odia', 'Urdu', 'Assamese', 'Konkani', 'Tulu'];

const BY_LOWER = new Map(LANGUAGES.map((l) => [l.toLowerCase(), l]));

// "kannada, Tamil ,xyz" or ['Tamil'] -> ['Kannada', 'Tamil'] (known names only, list order, no repeats).
function normalizeLanguages(input) {
  const parts = Array.isArray(input) ? input : String(input || '').split(',');
  const set = new Set(parts.map((p) => BY_LOWER.get(String(p || '').trim().toLowerCase())).filter(Boolean));
  return LANGUAGES.filter((l) => set.has(l));
}
const canonicalLanguage = (name) => BY_LOWER.get(String(name || '').trim().toLowerCase()) || null;
const speaks = (user, language) => normalizeLanguages(user && user.languages).includes(language);

module.exports = { LANGUAGES, normalizeLanguages, canonicalLanguage, speaks };
