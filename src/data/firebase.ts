import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  EmailAuthProvider,
  getAuth,
  GoogleAuthProvider,
  signInAnonymously,
  signInWithPopup,
  linkWithPopup,
  linkWithCredential,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.appId &&
    !firebaseConfig.apiKey.includes('your_')
);

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

export function getFirebaseServices(): {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
} | null {
  if (!isFirebaseConfigured) return null;

  if (!cachedApp) {
    cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
    cachedAuth = getAuth(cachedApp);
    try {
      cachedDb = initializeFirestore(cachedApp, {
        ignoreUndefinedProperties: true,
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      });
    } catch {
      cachedDb = getFirestore(cachedApp);
    }
  }

  return {
    app: cachedApp,
    auth: cachedAuth!,
    db: cachedDb!,
  };
}

let pendingAnonAuth: Promise<User | null> | null = null;

export async function ensureAnonymousAuth(): Promise<User | null> {
  const services = getFirebaseServices();
  if (!services) return null;
  if (typeof services.auth.authStateReady === 'function') {
    await services.auth.authStateReady();
  }
  if (services.auth.currentUser) return services.auth.currentUser;
  if (!pendingAnonAuth) {
    pendingAnonAuth = signInAnonymously(services.auth)
      .then((cred) => cred.user)
      .finally(() => {
        pendingAnonAuth = null;
      });
  }
  return pendingAnonAuth;
}

export function formatFirebaseError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  const msg = (err as { message?: string })?.message || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please check and try again.';
    case 'auth/email-already-in-use':
      return 'This email is already registered. Switch to Sign In instead.';
    case 'auth/weak-password':
      return 'Password is too weak (use at least 8 characters with letters and numbers).';
    case 'auth/popup-closed-by-user':
      return 'Google Sign-In popup was closed before completing sign-in.';
    case 'auth/popup-blocked':
      return 'Popup was blocked by your browser. Please allow popups for this site.';
    case 'auth/cancelled-popup-request':
      return 'Sign-in popup was superseded by another request. Please try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Authentication → Settings → Authorized domains.';
    case 'auth/web-storage-unsupported':
      return 'Browser storage/third-party cookies are blocked here. Enable storage or try a standard browser tab.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled yet in Firebase Authentication.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error while reaching Firebase. Check your connection.';
    case 'permission-denied':
      return 'Permission denied: only the Trip Admin can perform this action, or the trip is closed.';
    default:
      return msg ? msg.replace(/^Firebase:\s*/i, '') : 'Operation failed.';
  }
}

export async function signInOrLinkWithGoogle(): Promise<User | null> {
  const services = getFirebaseServices();
  if (!services) return null;
  const provider = new GoogleAuthProvider();
  const current = services.auth.currentUser;
  if (current && current.isAnonymous) {
    try {
      const linked = await linkWithPopup(current, provider);
      return linked.user;
    } catch (err: any) {
      if (
        err?.code === 'auth/credential-already-in-use' ||
        err?.code === 'auth/email-already-in-use'
      ) {
        const signed = await signInWithPopup(services.auth, provider);
        return signed.user;
      }
      throw err;
    }
  }
  const signed = await signInWithPopup(services.auth, provider);
  return signed.user;
}

export async function signInWithEmail(email: string, password: string): Promise<User | null> {
  const services = getFirebaseServices();
  if (!services) return null;
  const res = await signInWithEmailAndPassword(services.auth, email, password);
  return res.user;
}

export async function registerWithEmail(
  email: string,
  password: string,
  displayName?: string
): Promise<User | null> {
  const services = getFirebaseServices();
  if (!services) return null;
  const current = services.auth.currentUser;
  let user: User;
  if (current && current.isAnonymous) {
    try {
      const cred = EmailAuthProvider.credential(email, password);
      const linked = await linkWithCredential(current, cred);
      user = linked.user;
    } catch (err: any) {
      if (
        err?.code === 'auth/credential-already-in-use' ||
        err?.code === 'auth/email-already-in-use' ||
        err?.code === 'auth/provider-already-linked'
      ) {
        throw err;
      }
      if (
        err?.code === 'auth/weak-password' ||
        err?.code === 'auth/invalid-email' ||
        err?.code === 'auth/too-many-requests' ||
        err?.code === 'auth/network-request-failed'
      ) {
        throw err;
      }
      const created = await createUserWithEmailAndPassword(services.auth, email, password);
      user = created.user;
    }
  } else {
    const created = await createUserWithEmailAndPassword(services.auth, email, password);
    user = created.user;
  }
  if (displayName?.trim() && user) {
    try {
      await updateProfile(user, { displayName: displayName.trim() });
    } catch {
      // Non-fatal profile update error
    }
  }
  return user;
}

export async function signOutFirebase(): Promise<void> {
  const services = getFirebaseServices();
  if (!services) return;
  await signOut(services.auth);
}

export function subscribeAuthState(cb: (user: User | null) => void): () => void {
  const services = getFirebaseServices();
  if (!services) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(services.auth, cb);
}
