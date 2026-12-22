# BHARATHMART — AI AND UNIFIED SEARCH REPORT

- **Unified Cross-Entity Intent Search (`GET /api/commerce/search/unified`):**
  - **Intent Classification:** Distinguishes `SERVICE` (`install|commissioning|repair|service|amc|technician|calibration|maintenance|consultancy|fabrication|inspection|rental|erection|overhaul`), `HYBRID` (machinery + service words), `SUPPLIER` (`bulk|wholesale|supplier|manufacturer|factory|distributor|quote|rfq`), `SPARE_PART` (`spare|part|jaw|sensor|belt|gasket|replacement|accessory|kit|bundle`), and `PRODUCT`.
  - **Discovery Features:** Queries active `Product`s (by name/description/brand/`modelNumber`), active `ServiceListing`s (with area filtering + `isSponsoredDisplay` / `disclosureLabel` disclosure), and verified/approved `SellerProfile` suppliers.
  - **Typo Tolerance & Synonyms:** Expands terms via active `SearchSynonym` rows and provides Levenshtein-distance `didYouMean` correction when exact search matches return empty.
- **AI Safety & Deterministic Fallback Guarantees:**
  - Zero fabricated product specifications or service qualifications (`aiSafetyNote` included explicitly; all attributes come directly from PostgreSQL `Product`, `CategoryAttribute`, and `ServiceProviderProfile`).
  - Safe TypeScript fallbacks operate cleanly when external Python AI sidecars (`8001/8100/8200/8300`) are offline (`master_commercial_journeys.test.ts` verified `detectedIntent: "SERVICE"` with zero AI sidecar dependencies).
