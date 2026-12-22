// Push notification registration + tap handling (Phase 1 gap-analysis
// item). Talks to backend/src/routes/push.routes.ts via api.js.
//
// Deliberately uses Expo's own push notification service
// (getExpoPushTokenAsync), not raw Firebase Cloud Messaging — this app is
// plain Expo Go / EAS with no google-services.json or Apple push cert
// wired up, and Expo's service is what expo-notifications talks to
// without either. See backend/src/utils/pushAdapter.ts's header comment
// for the full reasoning and how to switch to raw FCM later if wanted.
//
// NOT VERIFIED IN THIS ENVIRONMENT: written against expo-notifications'
// documented API but never run against a real device or Expo Go session
// here (no device, no EAS project actually provisioned) — see the phase
// writeup for exact manual steps to test this yourself.
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { api } from '../api/client';

// Foreground behaviour: without this, Android silently drops a
// notification that arrives while the app is open. iOS shows it either
// way, but setting this explicitly keeps both platforms consistent.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Registers this device for push and returns the Expo push token, or null
// if permission was denied / this is a simulator (push tokens don't work
// on simulators — Device.isDevice guards that). Call once after login
// (see AuthContext.js) — push.routes.ts's /register upserts on the token,
// so calling this again on app relaunch is harmless.
export async function registerForPushNotificationsAsync(authToken) {
  if (!Device.isDevice) {
    console.log('[push] Skipping registration — push tokens require a physical device.');
    return null;
  }

  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') {
    console.log('[push] Permission not granted.');
    return null;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ||
    (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_EAS_PROJECT_ID);
  if (!projectId || projectId === 'REPLACE_WITH_EAS_PROJECT_ID') {
    console.log('[push] No EAS projectId configured — set EXPO_PUBLIC_EAS_PROJECT_ID or app.json extra.eas.projectId.');
    return null;
  }

  const { data: expoPushToken } = await Notifications.getExpoPushTokenAsync({ projectId });

  try {
    await api.registerPushToken(authToken, expoPushToken, Platform.OS === 'ios' ? 'IOS' : 'ANDROID');
  } catch (err) {
    console.log('[push] Failed to register token with backend:', err.message);
    return null;
  }

  return expoPushToken;
}

export async function unregisterPushNotifications(authToken, expoPushToken) {
  if (!expoPushToken) return;
  try {
    await api.unregisterPushToken(authToken, expoPushToken);
  } catch {
    // best-effort — logging out shouldn't hang on this
  }
}

// Wires a tap-on-notification handler. `navigation` is a React Navigation
// ref (see App.js) so this can jump straight to the relevant screen
// without every screen needing to know about push. MESSAGE_RECEIVED is the
// only type routed specially for now (see notify.ts's comment on why chat
// pushes don't carry a `link` — this is the mobile-side equivalent of that
// same limitation, just resolved via `type` instead of a URL). Navigates
// to the "Chats" screen (see AppNavigator.js — ChatListScreen.js is
// registered under that route name, not "ChatList").
export function addNotificationResponseListener(navigation) {
  return Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data || {};
    if (!navigation?.isReady?.()) return;
    if (data.type === 'MESSAGE_RECEIVED') {
      navigation.navigate('Chats');
    } else if (data.type === 'ORDER_STATUS') {
      navigation.navigate('Orders');
    } else if (
      data.type === 'QUOTATION_RECEIVED' ||
      data.type === 'QUOTATION_ACCEPTED' ||
      data.type === 'QUOTATION_REJECTED' ||
      data.type === 'BUY_REQUIREMENT_MATCH'
    ) {
      navigation.navigate('MyRfqs');
    }
  });
}
