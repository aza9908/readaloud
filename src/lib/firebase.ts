import { initializeApp } from "firebase/app";
import {
  getAuth, GoogleAuthProvider, indexedDBLocalPersistence, initializeAuth, type Auth,
} from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { isNativeApp } from "./platform";

export const app = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
});

/**
 * В iOS-приложении getAuth() не годится: он подключает вход через всплывающие
 * окна, которому нужен iframe с домена авторизации, а во встроенном WebView
 * (схема capacitor://) тот не загружается — известная проблема Firebase в
 * Capacitor. В приложении вход только гостевой, поэтому хватает сессии в
 * IndexedDB без механизма всплывающих окон.
 */
export const auth: Auth = isNativeApp
  ? initializeAuth(app, { persistence: indexedDBLocalPersistence })
  : getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();
