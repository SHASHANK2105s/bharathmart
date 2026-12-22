# Sales Engineer coverage review: four engineers (11 Dec 2026)

**Purpose:** list the Sales Engineers whose verified coverage could not be set automatically when the old free-text territory fields were migrated, and what management must confirm.

**Source:** the development database (`db/technopac.db`), opened **read-only**. Tables checked: `users`, `sales_engineer_state_coverage`, `sales_engineer_product_coverage`, `sales_engineer_coverage_migrations` and `sales_engineer_coverage_migration_issues`, plus the active `branches` and the `product_price_list` categories.

**Nothing was changed:**
- no coverage was widened or invented;
- no legacy value was deleted;
- the migration issue rows are still open.

**Production check needed:** these are development records. The same check must be run on the production copy before rollout, because the production list may differ.

## Why it matters

Since Batch 5, an enquiry reaches a Sales Engineer only when all three of these hold:
- they cover the enquiry's **state and city**;
- they cover its **product family**;
- they are **checked in** today.

An engineer with no verified state coverage gets **no new enquiries** from the automatic rule, from a dealer's rep-first routing, or from manual reassignment. Their existing open enquiries stay with them.

Operating states come from the active branches: Telangana, Andhra Pradesh, Karnataka, Kerala and Tamil Nadu. The Maharashtra branch ("Maharashtra HQ") is **inactive**.

## The four engineers

| User id | Name (as stored) | Legacy state / city / products | Verified coverage now | Invalid or unmapped values | Open enquiries owned | Recommendation |
|---|---|---|---|---|---|---|
| 5 | rishitha.k.murthy | State: *(empty)*. City: *(empty)*. Products: *(empty)*, migrated as "all products". | **No state or city.** All products. | Missing state (migration issue #1) | 1 (state "Delhi NCR", not an operating state) | **Management confirmation required.** There is no state to verify from. Confirm whether this is a real Sales Engineer, and which state and cities they cover. The account looks like a test or sign-up account (personal-style username); confirm before giving it any territory. |
| 260 | Nitin Joshi | State: Maharashtra. City: *(empty)*. Products: *(empty)*, migrated as "all products". | **No state or city.** All products. | "Maharashtra" is not an operating state; the branch is inactive (migration issue #2) | 0 | **Management confirmation required.** Either the Maharashtra branch is reactivated, after which coverage can be set to Maharashtra, or the engineer is moved to an operating state. We do not choose either. |
| 266 | SE Test B | State: Maharashtra. Branch: "Mumbai Branch". City: *(empty)*. Products: *(empty)*, migrated as "all products". | **No state or city.** All products. | "Maharashtra" is not an operating state; "Mumbai Branch" is not a branch record (migration issue #3) | 7 (all Maharashtra) | **Management confirmation required.** The name suggests a test account. Confirm whether it is real. Its 7 open Maharashtra enquiries are outside every operating state, so decide who handles them. |
| 2 | Rajesh Kumar | State: Karnataka. City: "Bangalore". Products: "Auto Pouch Packing Machine, Filling Machine". | Karnataka, city **Bengaluru** only. Products: "Auto Pouch Packing Machine", "Filling Machine". | Neither product name is a product family in the current price list. The closest families are "Pouch Packaging" and "Filling Machines" (also "Powder / Granule / Liquid Filling Machines"). "Bangalore" was safely mapped to the verified city "Bengaluru". | 19 | **Management confirmation required for products.** Today he gets only enquiries whose product text is exactly one of those two names, so most Karnataka enquiries skip him. Mapping to "Pouch Packaging" + "Filling Machines" is likely but is a guess (several filling families exist), so it is **not** applied. City: no change needed. |

## What happens until management confirms

- **Engineers 5, 260 and 266:**
  - The automatic rule never picks them.
  - Inside Sales and managers cannot reassign new work to them (eligibility is checked again).
  - Their open enquiries stay where they are.
- **Engineer 2:** he is picked only for Bengaluru enquiries whose product names match his two legacy names exactly.
- **Where to fix it:** a Super Admin opens Control Centre → Inside Sales → Location & Coverage → "Sales Engineer coverage", then opens the engineer. Saving the coverage there marks the migration issue resolved.

## Decisions needed from management

1. **Engineer 5:** is this a real Sales Engineer? If yes, which state, which cities (or all cities) and which product families?
2. **Engineers 260 and 266:** is the Maharashtra branch to be reactivated? If not, which operating state do they move to? Is engineer 266 a test account to deactivate, and who takes its 7 open Maharashtra enquiries?
3. **Engineer 2:** which product families does he cover? For example "Pouch Packaging" and "Filling Machines", or also the powder, granule and liquid filling families? Is Bengaluru alone right, or all of Karnataka?
