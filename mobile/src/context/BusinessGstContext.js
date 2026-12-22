import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'bharathmart_mobile_gst_mode';
const BusinessGstContext = createContext({
  businessMode: false,
  toggleBusinessMode: () => {},
  setBusinessMode: () => {},
});

export function computeGstBreakdown(grossPriceInr, gstRatePercent = 18) {
  const rate = gstRatePercent != null && gstRatePercent >= 0 ? Number(gstRatePercent) : 18;
  const divisor = 1 + rate / 100;
  const exclGst = Math.round(grossPriceInr / divisor);
  const gstAmount = Math.max(0, Math.round(grossPriceInr - exclGst));
  return { exclGst, gstAmount, gstRate: rate };
}

export function BusinessGstProvider({ children }) {
  const [businessMode, setBusinessModeState] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((v) => {
        if (v === '1') setBusinessModeState(true);
      })
      .catch(() => {});
  }, []);

  function setBusinessMode(next) {
    setBusinessModeState(Boolean(next));
    AsyncStorage.setItem(STORAGE_KEY, next ? '1' : '0').catch(() => {});
  }

  function toggleBusinessMode() {
    setBusinessMode(!businessMode);
  }

  return (
    <BusinessGstContext.Provider value={{ businessMode, toggleBusinessMode, setBusinessMode }}>
      {children}
    </BusinessGstContext.Provider>
  );
}

export function useGstMode() {
  return useContext(BusinessGstContext);
}
