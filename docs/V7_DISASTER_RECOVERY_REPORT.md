# BharathMart V7 — Business Continuity & Disaster Recovery (BCDR) Report

## 1. Existing Modules Extended
- `backend/src/services/backup.service.ts`
- `backend/src/routes/devopsV6.routes.ts`
- `backend/src/jobs/v3AutomationScheduler.ts`
- `frontend/src/components/admin/BackupsExportsCostTab.tsx`

## 2. Database & Service Capabilities Added
- **Extended `BackupSnapshot` (`backend/prisma/schema.prisma`)**: Tracks backup type (`FULL_DB`, `UPLOADS_ARCHIVE`), optional AES-256-GCM encryption indicator, checksums, byte size, retention expiry, and restore verification status.
- **AES-256-GCM Optional Backup Encryption (`backup.service.ts`)**: Encrypts database dump artifacts at rest when encryption key configuration is supplied.
- **Uploads Media Manifest Backup (`UPLOADS_ARCHIVE`)**: Snapshots file inventory, sizes, and SHA-256 hashes of user/product uploads alongside database state.
- **Isolated Scratch Restore Verification**: Restores `FULL_DB` snapshots into an isolated temporary scratch PostgreSQL database and validates non-zero table row counts without touching live tables.
- **Automated BCDR Schedules (`v3AutomationScheduler.ts`)**:
  - 15-minute synthetic monitoring & provider health probe schedule
  - Daily automated backup, backup retention pruning, and DPDP data retention evaluation schedules.
- **Outage Runbooks & Recovery Drill Logs**:
  - Added `RecoveryDrillLog` model and extended `RecoveryRunbook` with 6 concrete incident recovery runbooks (`DB Corruption/Point-in-Time`, `Railway App Crash/Bad Release`, `Payment Webhook Outage`, `Redis Outage/Degraded Mode`, `Suspected Key Compromise`, `Media Storage Failure`).
  - Exposed `POST /api/admin/v6/devops/runbooks/:id/drill` and UI controls in `BackupsExportsCostTab.tsx` to record recovery drill execution times (RTO/RPO verification).

## 3. External BCDR Gaps Remaining
- Off-site cloud object storage replication (S3/R2/GCS bucket credentials) and Railway automated volume snapshots are external infrastructure dependencies requiring live cloud credentials.
