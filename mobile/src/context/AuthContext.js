import React, { createContext, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, setOnTokenRefreshed } from '../api/client';
import { connectSocket, disconnectSocket } from '../api/socket';
import { registerForPushNotificationsAsync, unregisterPushNotifications } from '../lib/push';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  // The device's own Expo push token, kept only so logout() can tell the
  // backend to drop it — registerForPushNotificationsAsync already
  // persists the PushToken row itself via /api/push/register, this is
  // just for the symmetric /unregister call.
  const [pushToken, setPushToken] = useState(null);

  useEffect(() => {
    (async () => {
      const storedToken = await AsyncStorage.getItem('token');
      const storedUser = await AsyncStorage.getItem('user');
      if (storedToken && storedUser) {
        setToken(storedToken);
        setUser(JSON.parse(storedUser));
        connectSocket(storedToken);
        registerForPushNotificationsAsync(storedToken).then(setPushToken);
      }
      setLoading(false);
    })();

    // Fires when client.js silently renews the access token (or has to give
    // up and clear it) below the level any screen calls into directly — see
    // the comment on setOnTokenRefreshed in client.js.
    setOnTokenRefreshed((newToken, newRefreshToken) => {
      if (newToken) {
        setToken(newToken);
      } else {
        setToken(null);
        setUser(null);
        AsyncStorage.removeItem('user');
        disconnectSocket();
      }
    });
  }, []);

  async function requestOtp(email) {
    return await api.requestOtp(email);
  }

  async function identifyUser(identifier) {
    return await api.identify(identifier);
  }

  async function completeSession(res) {
    const { token: newToken, refreshToken: newRefreshToken, user: newUser } = res;
    setToken(newToken);
    setUser(newUser);
    await AsyncStorage.setItem('token', newToken);
    if (newRefreshToken) await AsyncStorage.setItem('refreshToken', newRefreshToken);
    await AsyncStorage.setItem('user', JSON.stringify(newUser));
    connectSocket(newToken);
    registerForPushNotificationsAsync(newToken).then(setPushToken);
    return res;
  }

  async function verifyOtp(email, otp, agreedToTerms = true) {
    const res = await api.verifyOtp(email, otp, agreedToTerms);
    if (res?.mfaRequired && res?.mfaToken) {
      return { mfaRequired: true, mfaToken: res.mfaToken };
    }
    return await completeSession(res);
  }

  async function verifyMfaChallenge(mfaToken, code) {
    const res = await api.verifyMfaLogin(mfaToken, code);
    return await completeSession(res);
  }

  async function switchRole(role, companyName) {
    const data = await api.switchRole(token, role, companyName || (user ? `${user.name}'s Business` : 'My Business'));
    setToken(data.token);
    setUser(data.user);
    await AsyncStorage.setItem('token', data.token);
    if (data.refreshToken) await AsyncStorage.setItem('refreshToken', data.refreshToken);
    await AsyncStorage.setItem('user', JSON.stringify(data.user));
    return data;
  }

  async function logout() {
    unregisterPushNotifications(token, pushToken);
    setToken(null);
    setUser(null);
    setPushToken(null);
    await AsyncStorage.multiRemove(['token', 'refreshToken', 'user']);
    disconnectSocket();
  }

  return (
    <AuthContext.Provider value={{ token, user, loading, requestOtp, verifyOtp, verifyMfaChallenge, identifyUser, switchRole, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
