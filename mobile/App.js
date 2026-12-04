import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from './src/context/AuthContext';
import { CartProvider } from './src/context/CartContext';
import { ThemeProvider } from './src/context/ThemeContext';
import AppNavigator from './src/navigation/AppNavigator';

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <CartProvider>
          {/* "light" here means light TEXT on the status bar (for a dark
              background), not the app's light theme — correct in both
              of the app's own themes since the header bar is always the
              brand-blue/dark surface, never a light one. */}
          <StatusBar style="light" />
          <AppNavigator />
        </CartProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}
