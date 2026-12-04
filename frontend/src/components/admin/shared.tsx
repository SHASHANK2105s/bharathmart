// Re-exported from the truly-shared location now that the seller console
// (SellerDashboard.tsx) uses this same Pill/TextAction/StatusBadge/RowIcon
// vocabulary too — kept as a re-export (not deleted) so every admin tab's
// existing `from "./shared"` import keeps working unchanged.
export * from "../shared/ListRow";
