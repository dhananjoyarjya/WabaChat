import { initializeApp, getApps } from 'firebase/app';
import { getAnalytics, isSupported as isAnalyticsSupported } from 'firebase/analytics';
import { getMessaging, getToken, isSupported as isMessagingSupported, onMessage } from 'firebase/messaging';
import { FIREBASE_CONFIG } from './constants';
import { apiPost } from './api';

/* STRICTLY PUSH NOTIFICATIONS / FCM ONLY (and optional analytics).
   Database, Auth, and Storage are handled exclusively by Supabase. */

function getFirebaseApp() {
  if (getApps().length > 0) return getApps()[0];
  return initializeApp(FIREBASE_CONFIG);
}

export async function initOptionalAnalytics() {
  try {
    if (await isAnalyticsSupported()) {
      getAnalytics(getFirebaseApp());
    }
  } catch {
    // Analytics optional
  }
}

export async function enablePushNotifications(): Promise<{ ok: boolean; token?: string; error?: string }> {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return { ok: false, error: 'Browser notifications are not supported on this device.' };
    }

    const supported = await isMessagingSupported();
    if (!supported) {
      return { ok: false, error: 'Firebase Cloud Messaging is not supported in this browser context.' };
    }

    const permission = await Notification.requestPermission();
    if (permission !== 'granted') {
      return { ok: false, error: 'Notification permission was denied.' };
    }

    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    const messaging = getMessaging(getFirebaseApp());

    const vapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY || undefined;
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });

    if (!token) {
      return { ok: false, error: 'Could not retrieve FCM registration token. Configure VITE_FIREBASE_VAPID_KEY if required.' };
    }

    await apiPost('/api/notifications/register-token', {
      token,
      device_label: navigator.userAgent.slice(0, 60),
    });

    return { ok: true, token };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to enable push notifications.',
    };
  }
}

export async function subscribeForegroundPush(onNotify: (title: string, body: string) => void) {
  try {
    const supported = await isMessagingSupported();
    if (!supported) return () => {};
    const messaging = getMessaging(getFirebaseApp());
    return onMessage(messaging, (payload) => {
      const title = payload.notification?.title || 'WabaChat';
      const body = payload.notification?.body || '';
      onNotify(title, body);
    });
  } catch {
    return () => {};
  }
}
