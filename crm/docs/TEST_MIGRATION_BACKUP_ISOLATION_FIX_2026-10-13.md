# Migration Test Backup Isolation Fix — 2026-10-13

## Summary

Migration tests and test-mode application startup now require a fresh, marked temporary root with an explicit database path, backup directory, and session identifier. Backups use a session-specific filename prefix, and rotation only considers that session's files. Unsafe or incomplete test configuration fails closed before SQLite opens or migration DDL runs. Production backup location and retention naming remain unchanged.

No existing changes were staged, committed, reset, reverted, or cleaned. Authentication, MFA, feedback, and server route files were not modified for this task.

## Incident investigation

The earlier test database file was placed under the operating-system temporary directory, but migration backup paths were computed as `path.dirname(dbFilePath)/backups`. That resolved to the shared `C:\Users\91944\AppData\Local\Temp\backups` directory. Stage 3–5 also used a repository backup fallback when the database path was absent, rotated broad `technopac_backup_*.db` matches, and did not wait for backup completion before applying DDL. This allowed a test to rotate backups that belonged to other sessions.

The previous run's log identified these five files as removed by rotation:

- `technopac_backup_2026-10-13T11-34-53-092Z.db`
- `technopac_backup_2026-10-13T11-34-54-474Z.db`
- `technopac_backup_stage3_2026-10-13T11-34-54-516Z.db`
- `technopac_backup_stage4_2026-10-13T11-34-54-523Z.db`
- `technopac_backup_stage5_2026-10-13T11-34-54-545Z.db`

Their contents and prior ownership cannot be established from the available logs. No recovery, inspection, or additional operation was attempted on the affected directory or those files. The prior `EPERM` process-spawn error was a separate execution-permission issue; it did not make the shared backup path safe.

## Safeguards added

- `db/migration-backups.js` centralizes backup path resolution, validates a real test root and its session marker, checks database and backup paths are contained in that root, rejects missing database paths, creates session-specific backup names, and limits test rotation to matching session files. Test backup failures and test rotation failures reject instead of allowing migrations to continue.
- `db/index.js` validates test isolation before creating/opening SQLite or applying the schema.
- Stages 1–5 use the shared helper and await backup completion before DDL. Stages 1 and 2 no longer skip backup validation when running in test mode without a database path.
- `test/_bootstrap.js` creates a fresh marked root for each suite, forwards and validates explicit child-process isolation settings, and only cleans a root whose location and marker match the current process.
- `test/migration-backup-isolation.test.js` covers path rejection, child environment forwarding, missing configuration, distinct roots, rotation confinement, cleanup ownership, concurrent sessions, and backup failure without fallback.
- `test/migration-backup-stages.test.js` runs Stages 1–5 twice against a disposable SQLite fixture and verifies first-run backups are session-scoped, foreign keys remain valid, and repeat runs do not create more backups.

## Verification results

**Static syntax — passed.** `node --check` passed for `db/migration-backups.js`, `db/index.js`, `db/stage1-migration.js` through `db/stage5-migration.js`, `test/_bootstrap.js`, `test/migration-backup-isolation.test.js`, and `test/migration-backup-stages.test.js`.

**Stage B isolation tests — passed.** `node --test test/migration-backup-isolation.test.js`: 9 tests passed, 0 failed. Child Node processes were permitted for this run. The tests inspected root contents and sentinels before their test-owned cleanup.

**Stage C isolated migration tests — passed.** `node --test test/migration-backup-stages.test.js`: 1 test passed, 0 failed. Stages 1–5 each applied once, produced five backups under the unique test root with the current session prefix, passed `PRAGMA foreign_key_check`, then ran again as idempotent no-ops without creating additional backups. The test-owned temporary root was removed by the bootstrap cleanup after assertions completed.

**Diff check — one pre-existing whitespace warning remains.** `git diff --check` reports `db/index.js:1180: new blank line at EOF` in the existing broader diff. That unrelated end-of-file content was left intact. Git also emitted line-ending conversion warnings for changed files; no bulk line-ending normalization was performed.

All test database, backup, artifact, and fixture paths in the two suites were generated beneath fresh unique temporary roots. No files in the previous shared-temp backup directory were read, written, or deleted during these checks.

## Files changed for this task

- `db/migration-backups.js` — shared path validation, backup, and rotation policy.
- `db/index.js` — pre-open isolation validation.
- `db/stage1-migration.js` through `db/stage5-migration.js` — await the common backup helper before migration DDL.
- `test/_bootstrap.js` — per-suite unique root creation, child environment validation, and guarded cleanup.
- `test/migration-backup-isolation.test.js` — Stage B isolation coverage.
- `test/migration-backup-stages.test.js` — Stage C disposable migration coverage.
- `docs/TEST_MIGRATION_BACKUP_ISOLATION_FIX_2026-10-13.md` — this incident and verification record.

## Remaining checks and limitations

- No live, staging, or pre-existing development database was opened or migrated. A separately backed-up staging migration check remains an operational deployment check.
- Existing direct migration verifier scripts outside the new suites were not run; callers that omit the database path now fail closed instead of using a fallback directory.
- The repository contains extensive pre-existing staged, unstaged, and untracked work. Only the files listed above were edited for this task; no files were staged or committed.
- No browser UI was involved in this database-path safety fix.
