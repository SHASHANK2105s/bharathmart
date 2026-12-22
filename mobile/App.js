import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from './src/context/AuthContext';
import { CartProvider } from './src/context/CartContext';
import { ThemeProvider } from './src/context/ThemeContext';
import { BusinessGstProvider } from './src/context/BusinessGstContext';
import AppNavigator from './src/navigation/AppNavigator';

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <BusinessGstProvider>
          <AuthProvider>
            <CartProvider>
              <StatusBar style="light" backgroundColor="#0F172A" />
              <AppNavigator />
            </CartProvider>
          </AuthProvider>
        </BusinessGstProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
