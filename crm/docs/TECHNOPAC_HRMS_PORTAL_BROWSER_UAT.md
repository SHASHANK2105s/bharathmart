# Technopac Platform — HRMS Separate Portal Browser UAT Report

## 1. Executive Summary

An automated end-to-end browser User Acceptance Test (UAT) was executed against the **Technopac CRM & HRMS Dual Portal Architecture** via the Chrome DevTools Protocol (CDP) on headless Google Chrome.

### Key Verification Metrics:
- **Total Automated Test Assertions:** 24
- **Tests Passed:** 24 (100%)
- **Tests Failed:** 0 (0%)
- **Browser Console JavaScript Errors:** 0
- **Failed Network Requests:** 0
- **Responsive Viewport Coverage:** 7 resolutions (1440×900 down to 360×800)

---

## 2. Browser UAT Test Execution Matrix

| # | Test Case Description | Verified Target | Status | Detail / Evidence |
| :-: | :--- | :--- | :-: | :--- |
| **1** | CRM Portal Authentication | `http://localhost:5000/` | ✅ PASS | Authenticated Super Admin; `#appShell` rendered |
| **2** | CRM Header Switcher Button | `#crmAppSwitcherBtn` | ✅ PASS | Button rendered with dropdown indicator |
| **3** | CRM Application Switcher Menu | `#crmAppSwitcherDropdown` | ✅ PASS | Active CRM status shown; link points to `/hrms` |
| **4** | HRMS Portal Direct URL Load | `http://localhost:5000/hrms` | ✅ PASS | Loaded dedicated shell; Title: *Technopac HRMS* |
| **5** | Single Sign-On (SSO) Persistence | `#hrmsShell`, `#hrmsHeaderUserName` | ✅ PASS | Zero re-login prompt; recognized *Rishitha (SUPER ADMIN)* |
| **6** | HRMS Application Switcher Menu | `#appSwitcherDropdown` | ✅ PASS | Active HRMS badge; link points back to CRM |
| **7** | HRMS Tab 1: Dashboard Overview | `#hrmsPane-dashboard` | ✅ PASS | Executive KPI cards, distribution bars & performers loaded |
| **8** | HRMS Tab 2: Employee Master | `#hrmsPane-employees` | ✅ PASS | 33 employee records loaded in master directory |
| **9** | HRMS Tab 3: Attendance Roster | `#hrmsPane-attendance` | ✅ PASS | Monthly punch summaries, late check-ins & hours loaded |
| **10** | HRMS Tab 4: Leave Management | `#hrmsPane-leaves` | ✅ PASS | Leave request ledger & approval actions loaded |
| **11** | HRMS Tab 5: Monthly Targets | `#hrmsPane-targets` | ✅ PASS | Role quotas & verified actual achievements loaded |
| **12** | HRMS Tab 6: Performance Scorecards | `#hrmsPane-performance` | ✅ PASS | 100-point scorecards generated across 8 weighted pillars |
| **13** | HRMS Evidence Inspection Modal | `#modalHrmsEvidence` | ✅ PASS | 8 detailed category breakdown cards + manager adjustment UI |
| **14** | HRMS Tab 7: Training & Certs | `#hrmsPane-training` | ✅ PASS | Verified certifications & technical workshops loaded |
| **15** | HRMS Tab 8: Reports & Analytics | `#hrmsPane-reports` | ✅ PASS | Department and branch performance comparison matrices loaded |
| **16** | Viewport: 1440×900 (Widescreen) | Responsive Layout | ✅ PASS | Fluid sidebar, full-width data tables intact |
| **17** | Viewport: 1366×768 (Standard Desktop) | Responsive Layout | ✅ PASS | Zero horizontal overflow or overlapping buttons |
| **18** | Viewport: 1024×768 (Tablet Landscape) | Responsive Layout | ✅ PASS | Multi-column grids wrap appropriately |
| **19** | Viewport: 768×1024 (Tablet Portrait) | Responsive Layout | ✅ PASS | Clean sidebar adaptation, touch-friendly rows |
| **20** | Viewport: 430×932 (Mobile Pro Max) | Responsive Layout | ✅ PASS | Drawer navigation toggles, compact card stacking |
| **21** | Viewport: 390×844 (Mobile Medium) | Responsive Layout | ✅ PASS | Metric cards wrap cleanly, modal scrolls smoothly |
| **22** | Viewport: 360×800 (Mobile Standard) | Responsive Layout | ✅ PASS | Minimum supported viewport render verified |
| **23** | Browser Console Cleanliness | `Runtime.consoleAPICalled` | ✅ PASS | Exactly 0 unhandled JavaScript errors or warnings |
| **24** | Network Request Cleanliness | `Network.responseReceived` | ✅ PASS | Exactly 0 failed 4xx/5xx requests on authenticated routes |

---

## 3. Visual Verification Artifacts

The following visual evidence artifacts were captured directly from the automated CDP test run and are cataloged in the test artifacts directory:

### Core Portal Views
1. **CRM Application Switcher Menu:**  
   `screenshots/hrms_portal/01_crm_portal_application_switcher.png`
2. **HRMS Application Switcher Menu:**  
   `screenshots/hrms_portal/02_hrms_portal_application_switcher.png`
3. **HRMS Dedicated Dashboard (Pane 1):**  
   `screenshots/hrms_portal/03_hrms_pane_dashboard.png`
4. **HRMS Employee Master Directory (Pane 2):**  
   `screenshots/hrms_portal/04_hrms_pane_employees.png`
5. **HRMS Attendance & Punctuality (Pane 3):**  
   `screenshots/hrms_portal/05_hrms_pane_attendance.png`
6. **HRMS Leave Management (Pane 4):**  
   `screenshots/hrms_portal/06_hrms_pane_leaves.png`
7. **HRMS Targets & Quotas (Pane 5):**  
   `screenshots/hrms_portal/07_hrms_pane_targets.png`
8. **HRMS 100-Point Monthly Scorecards (Pane 6):**  
   `screenshots/hrms_portal/08_hrms_pane_performance.png`
9. **Scorecard Evidence & Formula Transparency Modal:**  
   `screenshots/hrms_portal/09_hrms_evidence_breakdown_modal.png`
10. **HRMS Training & Certifications (Pane 7):**  
    `screenshots/hrms_portal/10_hrms_pane_training.png`
11. **HRMS Reports & Analytics Matrix (Pane 8):**  
    `screenshots/hrms_portal/11_hrms_pane_reports.png`

### Responsive Viewports
- **Widescreen Desktop (1440×900):** `screenshots/hrms_portal/viewport_1440x900_widescreen.png`
- **Standard Desktop (1366×768):** `screenshots/hrms_portal/viewport_1366x768_desktop.png`
- **Tablet Landscape (1024×768):** `screenshots/hrms_portal/viewport_1024x768_tablet_landscape.png`
- **Tablet Portrait (768×1024):** `screenshots/hrms_portal/viewport_768x1024_tablet_portrait.png`
- **Mobile Large (430×932):** `screenshots/hrms_portal/viewport_430x932_mobile_large.png`
- **Mobile Medium (390×844):** `screenshots/hrms_portal/viewport_390x844_mobile_medium.png`
- **Mobile Standard (360×800):** `screenshots/hrms_portal/viewport_360x800_mobile_standard.png`

---

## 4. Conclusion & UAT Sign-Off

The dedicated HRMS portal interface has passed all functional, visual, cross-portal navigation, and responsive acceptance criteria. Single Sign-On functions without friction across CRM and HRMS, and zero unhandled errors were detected.
