/* Firebase Cloud Messaging Service Worker (Push Notifications ONLY) */
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyD9VgCS3kdIkeFKynHWTbrIV2CB_Qv7gHM",
  authDomain: "wabachat-ca83f.firebaseapp.com",
  projectId: "wabachat-ca83f",
  storageBucket: "wabachat-ca83f.firebasestorage.app",
  messagingSenderId: "542294759462",
  appId: "1:542294759462:web:d2436641c92223d7886ee7",
  measurementId: "G-PVJHFDMGE7"
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const title = payload.notification?.title || 'WabaChat';
  const options = {
    body: payload.notification?.body || 'New activity in your workspace.',
    data: payload.data || {},
  };
  self.registration.showNotification(title, options);
});
