# Technopac Platform — HRMS Separate Portal Deployment & DNS Guide

## 1. Overview & Strategy

The Technopac CRM & HRMS portal separation is engineered for **Single-Service Multi-Domain Deployment**. 

Instead of provisioning a second application server, database, or build pipeline, both `crm.technopac.in` and `hrms.technopac.in` point to the **same running backend service**. Express dynamically routes users to the proper portal shell based on the incoming HTTP `Host` header.

```
                      INTERNET / CLIENTS
                               │
            ┌──────────────────┴──────────────────┐
            ▼                                     ▼
https://crm.technopac.in              https://hrms.technopac.in
      (DNS CNAME)                           (DNS CNAME)
            │                                     │
            └──────────────────┬──────────────────┘
                               ▼
                    Railway / Cloudflare Edge
                 (TLS Termination & HTTP Routing)
                               │
                               ▼
               Technopac Express App Container
              (Host Dispatcher in server.js)
```

---

## 2. DNS Configuration Requirements

To make both portals accessible, configure two DNS CNAME records at your DNS registrar / DNS manager (e.g., Cloudflare, Route53, GoDaddy, Hostinger):

| Record Type | Hostname / Subdomain | Target / Value | TTL | Proxy Status |
| :---: | :--- | :--- | :---: | :---: |
| **CNAME** | `crm` (`crm.technopac.in`) | `<railway-service-domain>.up.railway.app` | Auto / 300s | Proxied (or DNS only) |
| **CNAME** | `hrms` (`hrms.technopac.in`)| `<railway-service-domain>.up.railway.app` | Auto / 300s | Proxied (or DNS only) |

> [!IMPORTANT]
> **Do not invent or point DNS records before the Railway service is mapped.**
> Follow the sequence below to ensure SSL/TLS certificates generate seamlessly.

---

## 3. Railway Configuration Steps

If deploying via Railway (current platform host):

### Step 1: Add Custom Domains in Railway Dashboard
1. Log in to the [Railway Dashboard](https://railway.app).
2. Select the **Technopac CRM** project and click the application service.
3. Go to **Settings** → **Networking** → **Custom Domains**.
4. Click **+ Custom Domain** and enter:
   ```
   crm.technopac.in
   ```
   Railway will generate a DNS verification target (e.g., `crm.technopac.in.railway.app`).
5. Click **+ Custom Domain** again and enter:
   ```
   hrms.technopac.in
   ```
   Railway will generate a second verification target (or share the service target).

### Step 2: Update DNS at Registrar
1. Navigate to your DNS control panel for `technopac.in`.
2. Add the two CNAME records matching the targets provided by Railway.
3. Wait 2–5 minutes for DNS propagation and Railway automated Let's Encrypt SSL certificate issuance.

---

## 4. Production Environment Variables

Update the service environment variables in Railway / `.env`:

```env
# Production Node Environment
NODE_ENV=production

# Server Port (Railway injects PORT automatically)
PORT=5000

# Cross-Subdomain SSO Cookie Domain (CRITICAL FOR CROSS-PORTAL AUTH)
COOKIE_DOMAIN=.technopac.in

# Allowed CORS Origins (Strict whitelist)
ALLOWED_ORIGINS=https://crm.technopac.in,https://hrms.technopac.in

# Base URLs for Internal Links
CRM_BASE_URL=https://crm.technopac.in
HRMS_BASE_URL=https://hrms.technopac.in
```

### Why `COOKIE_DOMAIN=.technopac.in` Matters:
- When a user logs in at `https://crm.technopac.in`, the `tp_token` JWT cookie is marked with `domain=.technopac.in`.
- When that user subsequently clicks the Application Switcher to open `https://hrms.technopac.in`, the browser automatically transmits the `tp_token` cookie.
- The user is immediately authenticated on the HRMS portal with **zero extra login prompts**.

---

## 5. Local Development Testing

To develop and test both portals locally on your machine without modifying DNS:

### Method A: Path-Based Testing (Standard)
- **CRM Portal:** Open `http://localhost:5000/`
- **HRMS Portal:** Open `http://localhost:5000/hrms`
- Application switchers and APIs function 100% identically.

### Method B: Subdomain Testing via `*.localhost` (Chromium Native)
Modern Chromium browsers (Google Chrome, Edge) treat all `*.localhost` subdomains as loopback addresses without requiring `/etc/hosts` changes:
- **CRM Portal:** Open `http://crm.localhost:5000`
- **HRMS Portal:** Open `http://hrms.localhost:5000`
- The `server.js` host detector (`isHrmsRequest`) will identify `hrms.localhost` and serve `hrms.html`.

### Method C: Local `hosts` Mapping (Optional)
If you wish to test with production domains locally:
1. Open Windows PowerShell as Administrator.
2. Add to `C:\Windows\System32\drivers\etc\hosts`:
   ```
   127.0.0.1  crm.technopac.in
   127.0.0.1  hrms.technopac.in
   ```
3. Test locally in your browser. (Remember to remove after testing).

---

## 6. Rollback Plan

If at any point during domain cutover an issue arises:
1. **Zero Database Changes to Revert:** Because both portals utilize the identical existing database and schema, there are no database migrations to rollback.
2. **Instant Reversion via Switcher:** Users can continue accessing HRMS directly from the CRM navigation rail (`#navHrms`) inside `crm.technopac.in`.
3. **DNS Fallback:** Remove or re-point the `hrms.technopac.in` CNAME record at your DNS provider without interrupting CRM operations.
