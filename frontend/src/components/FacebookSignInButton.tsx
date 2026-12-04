import { useEffect, useRef, useState } from "react";

// "Continue with Facebook" — loads Facebook's JS SDK once, then opens
// Facebook's own login popup on click. We only ever get back a signed
// access token (never the user's Facebook password), which the backend
// verifies directly with Facebook before trusting it (see
// backend/src/utils/facebookAuth.ts). Same trust model as Google sign-in.
declare global {
  interface Window {
    FB?: {
      init: (config: { appId: string; cookie?: boolean; xfbml?: boolean; version: string }) => void;
      login: (
        callback: (response: { authResponse?: { accessToken: string } | null; status?: string }) => void,
        options: { scope: string }
      ) => void;
    };
    fbAsyncInit?: () => void;
  }
}

const SCRIPT_ID = "facebook-jssdk";

function loadFacebookScript(appId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.FB) return resolve();
    window.fbAsyncInit = () => {
      window.FB!.init({ appId, cookie: true, xfbml: false, version: "v20.0" });
      resolve();
    };
    if (document.getElementById(SCRIPT_ID)) return; // fbAsyncInit above will still fire
    const script = document.createElement("script");
    script.id = SCRIPT_ID;
    script.src = "https://connect.facebook.net/en_US/sdk.js";
    script.async = true;
    script.defer = true;
    script.onerror = () => reject(new Error("Failed to load Facebook script"));
    document.head.appendChild(script);
  });
}

export default function FacebookSignInButton({
  onToken,
  disabledReason,
}: {
  onToken: (accessToken: string) => void;
  /** If set, the button is hidden and this note shown instead. */
  disabledReason?: string;
}) {
  const [ready, setReady] = useState(false);
  const appId = import.meta.env.VITE_FACEBOOK_APP_ID as string | undefined;
  const loadingRef = useRef(false);

  useEffect(() => {
    if (disabledReason || !appId || loadingRef.current) return;
    loadingRef.current = true;
    loadFacebookScript(appId)
      .then(() => setReady(true))
      .catch(() => {
        // Silently no-op — Google + email/OTP still work.
      });
  }, [appId, disabledReason]);

  function handleClick() {
    if (!ready || !window.FB) return;
    window.FB.login(
      (response) => {
        if (response.authResponse?.accessToken) {
          onToken(response.authResponse.accessToken);
        }
      },
      { scope: "email" }
    );
  }

  if (disabledReason) {
    return <p className="text-xs text-gray-400 text-center">{disabledReason}</p>;
  }

  if (!appId) {
    // Dev/deploy hasn't set VITE_FACEBOOK_APP_ID yet — hide the button
    // entirely rather than show a broken one.
    return null;
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={!ready}
      className="flex-1 flex items-center justify-center gap-2 h-10 rounded-full bg-[#1877F2] text-white font-medium text-sm hover:bg-[#1567d4] transition-colors disabled:opacity-60"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="white" />
        <path
          d="M15.5 12.5h-2v6h-2.5v-6H9.5v-2.2h1.5V9.1c0-1.5.9-2.6 2.6-2.6h1.9v2.2h-1.2c-.5 0-.8.3-.8.8v1.3h2l-.3 2.2z"
          fill="#1877F2"
        />
      </svg>
      Facebook
    </button>
  );
}
