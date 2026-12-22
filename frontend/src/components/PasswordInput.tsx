import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

// Password field with a click-to-reveal eye icon, matching the Login/Register
// screenshots. Kept as one shared component so Login.tsx and Signup.tsx
// (and any future password field, e.g. Reset Password) stay in sync.
export default function PasswordInput({
  id,
  name,
  ariaLabel,
  value,
  onChange,
  onBlur,
  onFocus,
  placeholder = "Password",
  hasError = false,
  autoComplete,
  required,
}: {
  id?: string;
  name?: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  onFocus?: () => void;
  placeholder?: string;
  hasError?: boolean;
  autoComplete?: string;
  required?: boolean;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <input
        id={id}
        name={name}
        aria-label={ariaLabel || (!id ? placeholder : undefined)}
        type={visible ? "text" : "password"}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        onFocus={onFocus}
        autoComplete={autoComplete}
        required={required}
        className={`input-glass w-full pr-11 ${hasError ? "ring-1 ring-brand-red" : ""}`}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Hide password" : "Show password"}
        tabIndex={-1}
        className="absolute inset-y-0 right-0 flex items-center px-3 text-gray-400 hover:text-gray-600"
      >
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}
