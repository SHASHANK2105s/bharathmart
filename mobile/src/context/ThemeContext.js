import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { palette } from '../theme/colors';

const STORAGE_KEY = 'technomart-theme';

const ThemeContext = createContext(undefined);

// Dark is the fixed default here too — mirrors
// frontend/src/context/ThemeContext.tsx's getInitialTheme(), which was
// switched from "follow the OS" to "always dark unless the person has
// explicitly chosen light" in the same pass as this file.
export function ThemeProvider({ children }) {
  const [mode, setMode] = useState('dark');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (stored === 'light' || stored === 'dark') setMode(stored);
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
