import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api } from '../api/client';
import { connectSocket, disconnectSocket } from '../api/socket';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const storedToken = await AsyncStorage.getItem('token');
      const storedUser = await AsyncStorage.getItem('user');
      if (storedToken && storedUser) {
        setToken(storedToken);
        setUser(JSON.parse(storedUser));
        connectSocket(storedToken);
      }
      setLoading(false);
    })();
  }, []);

  async function requestOtp(phone) {
    await api.requestOtp(phone);
  }

  async function verifyOtp(phone, otp) {
    const { token: newToken, user: newUser } = await api.verifyOtp(phone, otp);
    setToken(newToken);
    setUser(newUser);
    await AsyncStorage.setItem('token', newToken);
    await AsyncStorage.setItem('user', JSON.stringify(newUser));
    connectSocket(newToken);
  }

  async function logout() {
    setToken(null);
    setUser(null);
    await AsyncStorage.multiRemove(['token', 'user']);
    disconnectSocket();
  }

  return (
    <AuthContext.Provider value={{ token, user, loading, requestOtp, verifyOtp, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
