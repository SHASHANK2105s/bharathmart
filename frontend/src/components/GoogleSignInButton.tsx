import { useEffect, useRef } from "react";

// Loads Google Identity Services once and renders Google's own "Sign in
// with Google" button into this component. Keeping the actual button
// markup/styling controlled by Google is intentional — it's required by
// their branding guidelines and it's what keeps the credential flow secure
// (we never see/touch the user's Google password, only the signed token).
declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential: string }) => void;
          }) => void;
          renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
        };
      };
    };
  }
}

const SCRIPT_ID = "google-identity-services";

function loadGoogleScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const existing = document.getElementById(SCRIPT_ID);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Failed to load Google script")));
      return;
    }
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Google script"));
    document.head.appendChild(script);
  });
}

export default function GoogleSignInButton({
  onCredential,
  disabledReason,
  layout = "full",
}: {
  onCredential: (credential: string) => void;
  /** If set (e.g. "Google sign-up isn't available for Service Agents yet"), the button is hidden and this note shown instead. */
  disabledReason?: string;
  /**
   * "full" (default): standalone, own "or" divider above it — used on Signup.
   * "compact": sits side-by-side with another provider button (e.g. Facebook
   * on Login) — no divider of its own, and sized to fill its half of the row.
   */
  layout?: "full" | "compact";
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLDivElement>(null);
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;

  useEffect(() => {
    if (disabledReason || !clientId || !buttonRef.current) return;
    let cancelled = false;

    loadGoogleScript()
      .then(() => {
        if (cancelled || !window.google || !buttonRef.current) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => onCredential(response.credential),
        });
        buttonRef.current.innerHTML = "";
        // Compact mode: match the width Google gives us to render into
        // (its own half of a side-by-side row) rather than a fixed 320px.
        const width = layout === "compact" ? Math.round(containerRef.current?.offsetWidth || 150) : 320;
        window.google.accounts.id.renderButton(buttonRef.current, {
          theme: "outline",
          size: "large",
          width,
          shape: "pill",
          text: layout === "compact" ? "signin_with" : "continue_with",
        });
      })
      .catch(() => {
        // Silently no-op — the rest of the form (email/password, OTP) still works.
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId, disabledReason, layout]);

  if (disabledReason) {
    return <p className="text-xs text-gray-400 text-center">{disabledReason}</p>;
  }

  if (!clientId) {
    // Dev/deploy hasn't set VITE_GOOGLE_CLIENT_ID yet — hide the button
    // entirely rather than show a broken one.
    return null;
  }

  if (layout === "compact") {
    return (
      <div ref={containerRef} className="flex-1 flex justify-center">
        <div ref={buttonRef} />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex items-center gap-3 w-full">
        <span className="h-px flex-1 bg-gray-200 dark:bg-dark-surface2" />
        <span className="text-xs text-gray-400">or</span>
        <span className="h-px flex-1 bg-gray-200 dark:bg-dark-surface2" />
      </div>
      <div ref={buttonRef} />
    </div>
  );
}
