-- 20260808160000_require_user_phone backfilled every NULL phone with a
-- placeholder ('unset-' || id) so a temporary NOT NULL constraint could be
-- applied. 20260810140000_password_reset_and_optional_phone later dropped
-- that constraint, making phone optional again, but never cleared the
-- placeholder values it was only ever meant to satisfy — any account
-- created before that window still carries a fake "unset-<id>" phone
-- instead of NULL, which is wrong data (it reads as a real phone number
-- everywhere the app displays or exports it) rather than the "no phone on
-- file" it should be.
UPDATE "User" SET "phone" = NULL WHERE "phone" LIKE 'unset-%';
