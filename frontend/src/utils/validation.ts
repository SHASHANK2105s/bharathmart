// Mirrors the validation rules enforced server-side in
// backend/src/routes/auth.routes.ts — kept in sync manually since the two
// codebases don't share a package. If you change one, change the other.

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Indian mobile numbers: 10 digits, starting with 6, 7, 8, or 9.
export const PHONE_REGEX = /^[6-9]\d{9}$/;

export function isDummyPhoneNumber(phone: string): boolean {
  const digits = phone.replace(/\D/g, "").slice(-10);
  if (/^(\d)\1{9}$/.test(digits)) return true;
  return false;
}

export function emailError(email: string): string | null {
  if (!email.trim()) return "Email is required";
  if (!EMAIL_REGEX.test(email.trim())) return "Enter a valid email address (e.g. name@example.com)";
  return null;
}

// Accepts either a valid email address or an Indian 10-digit mobile number
export function identifierError(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return "Email or mobile number is required";
  const cleanPhone = trimmed.replace(/[\s\-\(\)]/g, "");
  const phoneMatch = cleanPhone.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  if (phoneMatch) {
    if (isDummyPhoneNumber(phoneMatch[1])) {
      return "Please enter a genuine 10-digit mobile number";
    }
    return null;
  }
  if (EMAIL_REGEX.test(trimmed)) return null;
  return "Enter a valid email address or 10-digit mobile number";
}

export function phoneError(phone: string): string | null {
  if (!phone.trim()) return "Mobile number is required";
  if (isDummyPhoneNumber(phone.trim())) return "Please enter a genuine 10-digit mobile number";
  if (!PHONE_REGEX.test(phone.trim())) return "Enter a valid 10-digit Indian mobile number starting with 6-9";
  return null;
}

// Signup's phone field is optional ("Phone number (optional)") — blank is
// fine, but anything actually typed still has to look like a real number.
export function phoneErrorOptional(phone: string): string | null {
  if (!phone.trim()) return null;
  if (!PHONE_REGEX.test(phone.trim())) return "Enter a valid 10-digit Indian mobile number starting with 6-9, or leave it blank";
  return null;
}

// Used at login: just needs to be present (we can't retroactively demand
// old accounts meet a new strength bar just to sign in).
export function loginPasswordError(password: string): string | null {
  if (!password) return "Password is required";
  return null;
}

// Used at signup: real strength requirements, checked live so the person
// can see what's missing before they hit submit.
export interface PasswordCheck {
  label: string;
  met: boolean;
}

export function passwordChecks(password: string): PasswordCheck[] {
  return [
    { label: "At least 8 characters", met: password.length >= 8 },
    { label: "One uppercase letter", met: /[A-Z]/.test(password) },
    { label: "One lowercase letter", met: /[a-z]/.test(password) },
    { label: "One number", met: /[0-9]/.test(password) },
    { label: "One special character (! @ # $ etc.)", met: /[^A-Za-z0-9]/.test(password) },
  ];
}

export function newPasswordError(password: string): string | null {
  const unmet = passwordChecks(password).find((c) => !c.met);
  return unmet ? "Password doesn't meet all requirements below" : null;
}
