import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { palette } from '../theme/colors';

const STORAGE_KEY = 'bharathmart-theme';
const LEGACY_STORAGE_KEY = 'technomart-theme';

const ThemeContext = createContext(undefined);

// Enterprise light surface is the clean default across BharathMart;
// users can switch to dark mode anytime and AsyncStorage preserves it.
export function ThemeProvider({ children }) {
  const [mode, setMode] = useState('light');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    Promise.all([
      AsyncStorage.getItem(STORAGE_KEY),
      AsyncStorage.getItem(LEGACY_STORAGE_KEY),
    ])
      .then(([stored, legacy]) => {
        const val = stored || legacy;
        if (val === 'light' || val === 'dark') setMode(val);
      })
      .finally(() => setReady(true));
  }, []);

  function setTheme(next) {
    setMode(next);
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {});
  }

  function toggleTheme() {
    setTheme(mode === 'dark' ? 'light' : 'dark');
  }

  // Render nothing until AsyncStorage has been checked, same reasoning as
  // the web app's inline pre-mount script — avoids a flash of the wrong
  // theme for someone who already chose light.
  if (!ready) return null;

  return (
    <ThemeContext.Provider value={{ mode, theme: palette(mode), setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within a ThemeProvider');
  return ctx;
}
