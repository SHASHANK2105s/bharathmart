"""
Technopac CRM — Sales Engineer Manual Part 5
Sections 25 through 28
"""

from docx.shared import Inches, Pt
from se_manual_helpers import (
    add_h1, add_h2, add_h3, add_p, add_bullet, add_callout, add_table_data
)

def build_part5(doc):
    # =========================================================================
    # SECTION 25: COMPLETED PHASE SUMMARY & MILESTONE ACHIEVEMENTS
    # =========================================================================
    add_h1(doc, "25. Completed Phase Summary & Milestone Achievements")

    add_p(doc, "The development, verification, and hardening of the Technopac CRM Sales Engineer workspace was executed across five sequential implementation phases. Each phase addressed a distinct structural or operational priority identified in the Master Frontline Audit.", bold_prefix="Implementation Journey:")

    headers_25 = ["Phase Milestone", "Implementation Date", "Core Architectural Deliverables", "Regression Suite", "Sign-Off Status"]
    rows_25 = [
        ["Phase 1 — Workspace & Navigation", "October 2, 2026", "Suppressed 16 departmental views; 7 core navigation items; Cockpit with 6 KPIs and 'What Should You Do Next?' banner.", "355 Tests Passed (0 Regressions)", "VERIFIED & SIGNED OFF"],
        ["Phase 2 — Lead → Technical Data → Quote", "October 3, 2026", "SE-GAP-01 resolution; 100% TIDS data inheritance into quotation modal; 4-card modal layout; anti-tampering RBAC.", "393 Tests Passed (0 Regressions)", "VERIFIED & SIGNED OFF"],
        ["Phase 3 — Calling & Follow-Up Consolidation", "October 3, 2026", "CTI click-to-dial in My Day; active call timer; wrap-up modal; dual-store tasks/lead callback sync; deduplication.", "420 Tests Passed (0 Regressions)", "VERIFIED & SIGNED OFF"],
        ["Phase 4 — Order → Technical Handoff", "October 3, 2026", "Quote-to-order technical inheritance; Copy-on-Write (CoW) protection; missing technical parameter chips; Stage 6A pre-population.", "483 Tests Passed (0 Regressions)", "VERIFIED & SIGNED OFF"],
        ["Phase 5 — Mobile & Responsive Frontline UX", "October 3, 2026", "56px fixed bottom nav bar; touch lead cards; 7-viewport responsive audit (360px–1440px+); softphone non-collision.", "509 Tests Passed (0 Regressions)", "VERIFIED & SIGNED OFF"]
    ]
    add_table_data(doc, [Inches(1.8), Inches(1.1), Inches(2.2), Inches(1.4), Inches(1.5)], headers_25, rows_25)

    add_callout(doc, "100% REGRESSION-FREE MILESTONE DELIVERIES", 
                "Across all five phases, the implementation maintained a strict zero-regression policy. No existing database schemas were broken, no foreign keys altered, and no cross-functional workflows degraded. Every milestone expanded frontline operational velocity while maintaining complete architectural integrity.", 
                kind="success")

    # =========================================================================
    # SECTION 26: CURRENT IMPLEMENTATION STATUS & BASELINE FREEZE
    # =========================================================================
    add_h1(doc, "26. Current Implementation Status & Baseline Freeze")

    add_p(doc, "As of October 3, 2026, the Technopac CRM Sales Engineer workspace is formally frozen at Version 1.0. The code baseline, API contracts, schema structures, and user interface workflows have been thoroughly verified and locked for production deployment.", bold_prefix="Baseline Declaration:")

    add_bullet(doc, "Code Baseline Freeze:", "All source files governing the Sales Engineer panel—including public/js/app.js, public/css/style.css, public/index.html, routes/leads.js, routes/quotations.js, routes/orders.js, routes/tasks.js, and routes/telephony.js—are locked against unapproved modifications.")
    add_bullet(doc, "Zero Open Defects:", "All known usability, navigation, technical inheritance, telephony synchronization, and responsive layout defects identified during the initial audits have been fully resolved and verified.")
    add_bullet(doc, "Production Handover Authority:", "This manual, alongside the companion Technopac_CRM_Sales_Engineer_Panel_Complete_User_Guide_2026-10-03.docx and TECHNOPAC_CRM_SALES_ENGINEER_COMPLETE_DOCUMENTATION.md documents, serves as the definitive operational and technical reference for executive management, engineering leads, QA teams, and frontline users.")

    # =========================================================================
    # SECTION 27: FUTURE ENHANCEMENT ROADMAP
    # =========================================================================
    add_h1(doc, "27. Future Enhancement Roadmap")

    add_p(doc, "To maintain total fidelity to the source of truth, the current system documentation strictly reflects the verified production baseline. The items outlined below represent potential future architectural enhancements planned for subsequent major releases (Version 2.0+). They are explicitly documented here for strategic planning and are not part of the frozen baseline.", bold_prefix="Strategic Horizon:")

    headers_27 = ["Enhancement Initiative", "Target Release", "Proposed Architectural Capability", "Business Justification"]
    rows_27 = [
        ["Tiered Discount Matrix Engine", "Version 2.2 (Q2 2027)", "Configurable corporate discount threshold engine with automated self-approval limits and multi-tier management escalation (>5% Branch Head, >15% Board).", "Standardizes margin protection policies across branches as an automated corporate governance control."],
        ["Offline PWA Local Storage Sync", "Version 2.1 (Q1 2027)", "ServiceWorker background sync with local IndexedDB storage for offline lead capture in remote factory plants.", "Enables seamless lead qualification in rural manufacturing clusters lacking cellular reception."],
        ["Camera Pouch Vision AI", "Version 2.2 (Q2 2027)", "Computer vision model utilizing phone camera to automatically measure pouch dimensions and detect seal profiles.", "Accelerates TIDS parameter capture during on-site customer factory visits."],
        ["Multi-Currency & Export Quotes", "Version 2.3 (Q3 2027)", "Automated multi-currency conversion (USD, EUR, AED) with Incoterms 2020 definitions and export freight calculators.", "Empowers international sales engineers targeting African and Middle Eastern packaging markets."],
        ["Field Travel Route Optimization", "Version 2.4 (Q4 2027)", "Integration with Google Maps Directions API to sequence customer plant visits and minimize transit hours.", "Increases frontline sales engineer daily customer touchpoint capacity by an estimated 25%."],
        ["Predictive Machinery Selector AI", "Version 3.0 (2028)", "Natural language LLM mapping bulk powder chemical properties to optimal auger tooling and screw pitch specifications.", "Reduces technical specification errors to near zero for non-standard custom packaging formulations."]
    ]
    add_table_data(doc, [Inches(1.8), Inches(1.2), Inches(2.3), Inches(2.2)], headers_27, rows_27)

    # =========================================================================
    # SECTION 28: ENTERPRISE GLOSSARY
    # =========================================================================
    add_h1(doc, "28. Enterprise Glossary")

    add_p(doc, "This glossary provides precise, enterprise definitions for key technical, commercial, and architectural terms utilized throughout the Technopac CRM platform:", bold_prefix="Domain Terminology:")

    headers_28 = ["Enterprise Term", "Domain Category", "Formal Definition & Operational Context"]
    rows_28 = [
        ["BANT Qualification", "Sales Methodology", "Framework evaluating Budget, Authority, Need, and Timeline to determine commercial viability of an industrial enquiry."],
        ["BPM / PPM", "Machinery Metric", "Bags Per Minute / Packs Per Minute. The primary metric quantifying packaging machinery production speed."],
        ["Commercial Approval Lock", "Commercial Governance", "Server-enforced restriction (HTTP 409) preventing quotations with pending approval status from being marked as sent or dispatched."],
        ["Copy-on-Write (CoW)", "Software Engineering", "Architectural pattern where data modifications spawn a new record version rather than mutating historical records, preserving quotation immutability."],
        ["CTI (Computer Telephony)", "Telephony Architecture", "Integration connecting computer CRM software with telecommunication networks to enable click-to-dial, call recording, and duration logging."],
        ["Disposition", "Frontline Operations", "The formal categorical outcome assigned to a customer phone call (e.g., 'Connected — Interested', 'Busy / No Answer')."],
        ["Dual-Store Sync", "System Architecture", "Automated mechanism ensuring mutual consistency between operational tasks and lead entity callback timestamps."],
        ["Engagement State Engine", "Heuristic Intelligence", "Algorithmic model (getLeadEngagementState) evaluating interaction timestamps and task states to display real-time deal health badges."],
        ["Exotel PSTN Bridge", "Cloud Infrastructure", "Two-legged telephony bridging service connecting the sales engineer's mobile device with the customer's phone line via standard telecom networks."],
        ["Forming Collar / Former", "Machinery Engineering", "Custom precision-machined conical collar that folds flat packaging laminate film into a continuous vertical cylinder during VFFS packaging."],
        ["IDOR Protection", "Application Security", "Insecure Direct Object Reference prevention ensuring users cannot access or tamper with records outside their authorized role scope."],
        ["Incoterms 2020", "Commercial Trade", "International Commercial Terms published by the ICC defining responsibilities for freight, insurance, and customs (e.g., Ex-Works, FOB, CIF)."],
        ["MAP (Modified Atmosphere)", "Packaging Technology", "Modified Atmosphere Packaging; flushing inert Nitrogen (N2) gas into pouches prior to sealing to displace oxygen and extend shelf life."],
        ["My Day Queue", "Frontline Workspace", "Consolidated daily operational execution console organizing phone calls, follow-ups, and customer tasks in chronological order."],
        ["Pouch Laminate", "Material Science", "Multi-layer barrier packaging film combining polymer substrates (e.g., BOPP, MET PET, Polyethylene) designed for moisture, light, and gas barrier protection."],
        ["Purchase Order (PO)", "Commercial Law", "Legally binding commercial document issued by a buyer committing to purchase packaging machinery at agreed prices and terms."],
        ["Quotation Commercial Approval", "Management Governance", "Formal authorization workflow (POST /:id/submit-approval & PATCH /:id/approval) allowing management tiers to review and sanction non-standard pricing."],
        ["RBAC", "Information Security", "Role-Based Access Control; security mechanism restricting system access based on verified organizational roles."],
        ["self_leads_only", "Security Access Scope", "Authorization boundary restricting frontline sales engineers strictly to data records where they are the assigned record owner."],
        ["Softphone", "Frontline Telephony", "Browser-based software application enabling voice telephone calls over internet and telecommunication protocols."],
        ["Stage 5A (TIDS)", "Sales Engineering", "Technical Input Data Sheet; standardized engineering document capturing customer product, pouch, speed, and plant utility requirements."],
        ["Stage 6A (Tech Handoff)", "Manufacturing Execution", "Formal technical handover stage where sales engineering specifications are frozen and transferred to factory production teams."],
        ["Touch Target (≥44px)", "Mobile UX Standard", "User experience requirement ensuring interactive mobile touchscreen elements possess hit areas of at least 44 × 44 physical pixels."],
        ["VFFS Machine", "Industrial Machinery", "Vertical Form Fill Seal packaging machine; automated system that forms pouches from flat film, fills product, and seals vertically and horizontally."],
        ["Viewport Adaptation", "Responsive Design", "Responsive web layout design ensuring web interfaces dynamically restyle to match device display dimensions without horizontal clipping."]
    ]
    add_table_data(doc, [Inches(1.8), Inches(1.5), Inches(3.7)], headers_28, rows_28)

    print("Part 5 (Sections 25-28) assembled successfully.")
