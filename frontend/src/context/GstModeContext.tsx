import { createContext, useContext, useEffect, useState, ReactNode } from "react";

interface GstModeContextValue {
  businessMode: boolean;
  setBusinessMode: (next: boolean) => void;
  toggleBusinessMode: () => void;
}

const GstModeContext = createContext<GstModeContextValue | undefined>(undefined);
const STORAGE_KEY = "bharathmart_gst_business_mode";

export function computeGstBreakdown(grossPriceInr: number, gstRatePercent?: number | null) {
  const rate = gstRatePercent != null && gstRatePercent >= 0 ? gstRatePercent : 18;
  const divisor = 1 + rate / 100;
  const exclGst = Number((grossPriceInr / divisor).toFixed(2));
  const gstAmount = Number((grossPriceInr - exclGst).toFixed(2));
  return { exclGst, gstAmount, gstRate: rate };
}

export function GstModeProvider({ children }: { children: ReactNode }) {
  const [businessMode, setBusinessModeState] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, businessMode ? "1" : "0");
    }
  }, [businessMode]);

  function setBusinessMode(next: boolean) {
    setBusinessModeState(next);
  }

  function toggleBusinessMode() {
    setBusinessModeState((prev) => !prev);
  }

  return (
    <GstModeContext.Provider value={{ businessMode, setBusinessMode, toggleBusinessMode }}>
      {children}
    </GstModeContext.Provider>
  );
}

export function useGstMode(): GstModeContextValue {
  const ctx = useContext(GstModeContext);
  if (!ctx) {
    return {
      businessMode: false,
      setBusinessMode: () => undefined,
      toggleBusinessMode: () => undefined,
    };
  }
  return ctx;
}
