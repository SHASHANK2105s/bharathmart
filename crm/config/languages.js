'use strict';

// Languages a customer may ask for and a salesman may speak (30 Nov 2026, owner: "language barrier" call outcome).
// The Super Admin ticks each salesman's languages in Team & users; a customer who cannot talk in the salesman's
// language is handed to a salesman who speaks theirs (routes/leads.js POST /:id/language-handover).
const LANGUAGES = ['English', 'Hindi', 'Kannada', 'Tamil', 'Telugu', 'Malayalam', 'Marathi', 'Gujarati', 'Bengali',
  'Punjabi', 'Odia', 'Urdu', 'Assamese', 'Konkani', 'Tulu'];

// 17 Dec 2026: the IT Administrator / Super Admin can add languages in Dropdown lists (services/dropdown-lists.js).
// Every language ever listed (also switched-off ones) is still recognised, so an employee keeps the languages saved.
function allLanguages() {
  try { const v = require('../services/dropdown-lists').allValues('languages'); if (v.length) return [...new Set([...v, ...LANGUAGES])]; } catch (_) { /* db not ready */ }
  return LANGUAGES;
}
function activeLanguages() {
  try { const v = require('../services/dropdown-lists').activeValues('languages'); if (v.length) return v; } catch (_) { /* db not ready */ }
  return LANGUAGES;
}
const byLower = () => new Map(allLanguages().map((l) => [l.toLowerCase(), l]));

// "kannada, Tamil ,xyz" or ['Tamil'] -> ['Kannada', 'Tamil'] (known names only, list order, no repeats).
function normalizeLanguages(input) {
  const parts = Array.isArray(input) ? input : String(input || '').split(',');
  const map = byLower();
  const set = new Set(parts.map((p) => map.get(String(p || '').trim().toLowerCase())).filter(Boolean));
  return allLanguages().filter((l) => set.has(l));
}
const canonicalLanguage = (name) => byLower().get(String(name || '').trim().toLowerCase()) || null;
const speaks = (user, language) => normalizeLanguages(user && user.languages).includes(language);

module.exports = { LANGUAGES, allLanguages, activeLanguages, normalizeLanguages, canonicalLanguage, speaks };
