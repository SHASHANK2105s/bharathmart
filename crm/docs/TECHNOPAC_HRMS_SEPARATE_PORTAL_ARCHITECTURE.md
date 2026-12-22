# Technopac Platform — Separate HRMS Portal Architecture Specification

## 1. Executive Summary & Core Principle

The Technopac CRM platform has been evolved to deliver a **dedicated enterprise HRMS portal experience** with its own distinct URL (`https://hrms.technopac.in`), while strictly adhering to the **Unified Platform Principle**:

```
                    TECHNOPAC PLATFORM
                           │
             ┌─────────────┴─────────────┐
             │                           │
        CRM PORTAL                  HRMS PORTAL
     crm.technopac.in           hrms.technopac.in
     (Port 5000 /)              (Port 5000 /hrms)
             │                           │
             └─────────────┬─────────────┘
                           │
                    SHARED BACKEND
                 (Express.js / Node.js)
                           │
                    SHARED DATABASE
                  (SQLite / PostgreSQL)
                           │
                    SHARED IDENTITY
                 (users, roles, tiers)
                           │
                    SHARED RBAC
             (Branch & Access Scopes)
                           │
             ┌─────────────┴─────────────┐
             │                           │
          CRM DATA                    HR DATA
     Leads, Quotes, Orders,     Attendance, Leaves,
      AMC & Service Desks       Quotas, Train, 100-Pt
```

### Absolute Architectural Guarantees:
1. **ONE Database:** All CRM and HRMS entities reside in the identical database schema (`crm.db`). Zero duplicate tables, zero synchronization lags, zero replication divergence.
2. **ONE Identity System:** Users have a single account, single email, single password hash, and single role tier. Authenticating into CRM authenticates the user into HRMS and vice-versa.
3. **ONE 100-Point Performance Engine:** Real-time CRM transactional milestones (calls, quotations, order closures, service resolutions) automatically feed monthly HRMS performance scorecards.
4. **PORTAL SEPARATION ONLY:** Navigation, application chrome, layout, headers, views, and URL namespaces are completely segregated.

---

## 2. High-Level Architecture & Request Flow

```mermaid
graph TD
    Client[Browser / Mobile Client] -->|Request Host Header| Ingress[Host & Path Dispatcher (server.js)]
    
    subgraph Routing Layer
        Ingress -->|Host: crm.technopac.in OR /| CrmRoute[CRM Portal Handler]
        Ingress -->|Host: hrms.technopac.in OR /hrms| HrmsRoute[HRMS Portal Handler]
        Ingress -->|Path: /api/*| ApiRouter[Shared REST API Engine]
    end

    subgraph Presentation Layer
        CrmRoute --> CrmApp[public/index.html & js/app.js]
        HrmsRoute --> HrmsApp[public/hrms.html & js/hrms-app.js]
    end

    subgraph Authentication & SSO
        ApiRouter --> AuthCtrl[routes/auth.js]
        AuthCtrl --> JwtCookie[Cookie: tp_token (Domain: .technopac.in)]
    end

    subgraph Shared Services & Business Logic
        ApiRouter --> PerfEngine[services/performance-engine.js]
        ApiRouter --> HrmsRoutes[routes/hrms.js]
        ApiRouter --> CrmRoutes[routes/leads.js, quotations.js, orders.js, etc.]
    end

    subgraph Persistent Storage
        PerfEngine --> SharedDB[(Shared SQLite Database)]
        HrmsRoutes --> SharedDB
        CrmRoutes --> SharedDB
        AuthCtrl --> SharedDB
    end
```

---

## 3. Hostname-Based Portal Dispatching

### Express Dispatch Logic (`server.js`)
Instead of deploying duplicate server processes or maintaining complex micro-frontends, the backend provides intelligent **Host & Path Dispatching**:

```javascript
// Helper to inspect incoming host and path
function isHrmsRequest(req) {
  const host = (req.hostname || req.headers.host || '').toLowerCase();
  if (host.startsWith('hrms.') || host.includes('hrms.technopac.in')) return true;
  if (req.path === '/hrms' || req.path.startsWith('/hrms/')) return true;
  if (req.query && req.query.portal === 'hrms') return true;
  return false;
}

// Early root dispatcher prevents express.static from defaulting to index.html on HRMS domains
app.get('/', (req, res, next) => {
  if (isHrmsRequest(req)) {
    return res.sendFile(path.join(__dirname, 'public', 'hrms.html'));
  }
  next();
});

// Dedicated path routes for development and sub-paths
app.get('/hrms', (req, res) => res.sendFile(path.join(__dirname, 'public', 'hrms.html')));
app.get('/hrms/*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'hrms.html')));

// Host-based SPA fallback
app.get('*', (req, res) => {
  if (isHrmsRequest(req)) {
    return res.sendFile(path.join(__dirname, 'public', 'hrms.html'));
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});
```

### URL Resolution Matrix

| Ingress URL | Resolved Host / Path | Portal Served | Controller |
| :--- | :--- | :--- | :--- |
| `https://crm.technopac.in` | `crm.technopac.in` | **Technopac CRM** | `public/index.html` + `app.js` |
| `https://hrms.technopac.in` | `hrms.technopac.in` | **Technopac HRMS** | `public/hrms.html` + `hrms-app.js` |
| `http://crm.localhost:5000` | `crm.localhost` | **Technopac CRM** | `public/index.html` + `app.js` |
| `http://hrms.localhost:5000` | `hrms.localhost` | **Technopac HRMS** | `public/hrms.html` + `hrms-app.js` |
| `http://localhost:5000/` | `localhost:5000` | **Technopac CRM** | `public/index.html` + `app.js` |
| `http://localhost:5000/hrms`| `localhost:5000` | **Technopac HRMS** | `public/hrms.html` + `hrms-app.js` |

---

## 4. Single Sign-On (SSO) & Cookie Security

### Cross-Subdomain Cookie Configuration
In `routes/auth.js`, the authentication token cookie (`tp_token`) is configured to dynamically support `COOKIE_DOMAIN`:

```javascript
const COOKIE_DOMAIN = process.env.COOKIE_DOMAIN || undefined;

const COOKIE_OPTS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  domain: COOKIE_DOMAIN, // In production: '.technopac.in'
  path: '/',
  maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
};
```

### SSO Security Guarantees:
1. **HTTP-Only:** Inaccessible to client JavaScript; immune to XSS token theft.
2. **Domain Scoping:** In production, setting `COOKIE_DOMAIN=.technopac.in` grants the cookie to both `crm.technopac.in` and `hrms.technopac.in` automatically. A user logging in on either portal is instantly recognized by the other.
3. **Local Dev Neutrality:** When `COOKIE_DOMAIN` is not set (e.g. `localhost`), `domain` is omitted, and the browser binds the cookie to `localhost`, enabling seamless SSO across `/` and `/hrms`.
4. **Secure Flag:** Enforced in production to ensure tokens are only transmitted over TLS/HTTPS.
5. **SameSite=Lax:** Prevents CSRF attacks while allowing top-level navigation between the two subdomains.

---

## 5. Dual Application Shell & Navigation Design

### CRM Portal (`public/index.html`)
- Retains full commercial operations navigation: Tower, Overview, Sales, Quotes, Orders, AMC, Workforce, Service, Analytics, Admin, Users.
- Features the **Technopac Application Switcher** in the top header adjacent to the brand logo:
  - Active: **Technopac CRM**
  - Switcher Option: **Technopac HRMS** (points to `https://hrms.technopac.in` in production, `/hrms` locally).

### Dedicated HRMS Portal (`public/hrms.html`)
- Features a clean, enterprise-grade HR shell built exclusively for Human Resources and Performance management.
- **Dedicated 8-Module Sidebar Navigation:**
  1. **Dashboard:** Staff roster summary, attendance counters, distribution curves, top performers.
  2. **Employees:** Master directory, designations, departments, employee codes.
  3. **Attendance:** Daily punch logs, GPS status, late check-in penalties, working hours.
  4. **Leave:** Leave requests, balance tracking, manager approvals/rejections.
  5. **Targets:** Monthly quotas (Won Deals, Revenue, Calls, Service SLA, Collections).
  6. **Performance:** 100-point monthly scorecard engine, 8 weighted categories, transparent formulas.
  7. **Training & Certifications:** Verified technical courses, industry credentials, innovation points.
  8. **Reports & Analytics:** Department performance comparisons and state branch matrices.
- **Application Switcher in HRMS Header:**
  - Displays "HRMS Portal" (Active) with 1-click jump back to "Technopac CRM".
- **Zero CRM clutter:** Leads, quotations, sales pipelines, and dispatch pipelines are not rendered in HRMS, providing an unobstructed employee and HR operations workspace.

---

## 6. Shared 100-Point Performance Engine Integration

The 100-Point Monthly Performance Engine (`services/performance-engine.js`) operates uniformly across both portals:

$$\text{Total Score} = \sum_{i=1}^8 W_i \cdot S_i \in [0, 100]$$

| Pillar | Category Name | Weight | Primary Data Source | Live Integration |
| :---: | :--- | :---: | :--- | :--- |
| **1** | Attendance & Punctuality | 10 pts | `attendance` table | Daily biometric / GPS punches & late check-ins |
| **2** | Target Achievement | 30 pts | `user_targets`, `orders`, `leads` | Role-based quotas vs. closed-won CRM deals |
| **3** | Quality of Work | 15 pts | `quotations`, `service_complaints` | Quotation revisions, discount discipline & SLA |
| **4** | Productivity / Output | 15 pts | `leads`, `activity_logs` | Customer calls, meetings, follow-ups & closures |
| **5** | Teamwork & Communication | 10 pts | `user_targets`, peer feedback | Inter-departmental handoffs & manager review |
| **6** | Customer Handling | 10 pts | `leads`, `feedback` | Call response times & customer satisfaction CSAT |
| **7** | Discipline & Governance | 5 pts | `attendance`, compliance logs | Roster compliance & SOP adherence |
| **8** | Initiative & Learning | 5 pts | `employee_trainings` table | Verified technical trainings & certifications |

Because both portals communicate with the exact same Express API (`/api/hrms/*`), an action taken in CRM (e.g., closing an order in `orders.js`) immediately recalculates and updates the employee's scorecard in the HRMS portal without manual intervention.

---

## 7. Role-Based Access Scoping (RBAC)

| Role Tier | HRMS Scope | Authorized HRMS Capabilities |
| :--- | :--- | :--- |
| **Super Admin** | All-India (Global) | Full access: all employees, all branches, assign quotas, adjust subjective scores, freeze monthly snapshots, reopen months, approve leaves. |
| **State / Branch Head** | Territory / Branch | Scoped to branch staff: view branch scorecards, monitor attendance, recommend adjustments, approve branch leaves. |
| **Sales Engineer** | Self-Service | View own attendance, own monthly scorecards, own quota targets, own leaves, submit leave requests. Cannot view peers or edit scores. |
| **Service Engineer** | Self-Service | View own attendance, own monthly scorecards, service SLA achievement, apply for leaves. Cannot view peers or edit scores. |
| **Accounts / Finance** | Self-Service / Department | View own attendance, commercial collection target scores, own leave balances. |

All authorization rules are enforced at the API route layer in `routes/hrms.js` using `requireAuth` and tier checks (`checkTier`), guaranteeing that portal separation does not introduce IDOR or data leakage vulnerabilities.
