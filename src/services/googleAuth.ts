import { getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
] as const;

export const firebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);

// Базовий провайдер входу: лише ідентифікація Google-акаунта для Firestore (без запиту доступу до Таблиць/Drive)
const basicProvider = new GoogleAuthProvider();

// Окремий провайдер із правами Google Таблиць та Drive — лише при явному підключенні таблиць
const workspaceProvider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => workspaceProvider.addScope(scope));

// Strictly in-memory token cache — never stored in localStorage or sessionStorage.
let cachedWorkspaceToken: string | null = null;

function mapFirebaseAuthError(err: unknown): Error {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/unauthorized-domain') {
    if (window.location.protocol === 'file:') {
      return new Error(
        'Запуск із локального файлу (file://) заборонений Firebase Auth. Перезберіть ПК-версію з оновленого інсталятора (запуск через http://localhost).'
      );
    }
    const host = window.location.hostname;
    return new Error(
      `Домен «${host}» не додано до дозволених у Firebase Auth (проєкт ${firebaseConfig.projectId}). Відкрийте https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings → Authorized domains → Add domain → «${host}».`
    );
  }
  if (code === 'auth/popup-blocked') {
    return new Error('Вікно входу Google було заблоковане. Дозвольте спливаючі вікна і спробуйте знову.');
  }
  if (code === 'auth/popup-closed-by-user') {
    return new Error('Вікно входу Google було закрито до завершення авторизації.');
  }
  return err instanceof Error ? err : new Error(String(err));
}

export const initAuth = (
  onUserSignedIn?: (user: User, workspaceToken: string | null) => void,
  onUserSignedOut?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      onUserSignedIn?.(user, cachedWorkspaceToken);
    } else {
      cachedWorkspaceToken = null;
      onUserSignedOut?.();
    }
  });
};

export const googleSignInPopupRaw = async (
  includeWorkspaceScopes = false
): Promise<{
  accessToken: string | null;
  idToken: string | null;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  uid: string;
}> => {
  try {
    const selectedProvider = includeWorkspaceScopes ? workspaceProvider : basicProvider;
    const result = await signInWithPopup(auth, selectedProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || null;
    const idToken = credential?.idToken || null;

    if (includeWorkspaceScopes && !accessToken) {
      throw new Error('Не вдалося отримати токен доступу до Google Таблиць.');
    }
    if (!idToken && !accessToken) {
      throw new Error('Не вдалося отримати підтвердження входу Google.');
    }

    return {
      accessToken,
      idToken,
      email: result.user.email,
      displayName: result.user.displayName,
      photoURL: result.user.photoURL,
      uid: result.user.uid,
    };
  } catch (err) {
    throw mapFirebaseAuthError(err);
  }
};

export const googleSignIn = async (): Promise<{ user: User }> => {
  try {
    // In Electron desktop app, Google blocks embedded WebView sign-in ("browser may not be secure").
    // Use RFC 8252 system browser handoff to localhost callback instead (without Workspace Sheets scopes).
    if (window.desktopAPI?.isDesktop && window.desktopAPI.signInWithSystemBrowser) {
      const external = await window.desktopAPI.signInWithSystemBrowser({
        includeWorkspaceScopes: false,
      });
      if (!external?.idToken && !external?.accessToken) {
        throw new Error('Не вдалося отримати підтвердження входу Google із браузера.');
      }
      try {
        const cred = GoogleAuthProvider.credential(
          external.idToken || null,
          external.accessToken || null
        );
        const signed = await signInWithCredential(auth, cred);
        return { user: signed.user };
      } catch (credErr) {
        if (external.idToken) {
          throw credErr;
        }
        const fallbackUser = {
          uid: external.uid || 'google-desktop-user',
          email: external.email || null,
          displayName: external.displayName || null,
          photoURL: external.photoURL || null,
        } as User;
        return { user: fallbackUser };
      }
    }

    const result = await signInWithPopup(auth, basicProvider);
    return { user: result.user };
  } catch (err) {
    throw mapFirebaseAuthError(err);
  }
};

export const connectGoogleWorkspace = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  try {
    if (window.desktopAPI?.isDesktop && window.desktopAPI.signInWithSystemBrowser) {
      const external = await window.desktopAPI.signInWithSystemBrowser({
        includeWorkspaceScopes: true,
      });
      if (!external?.accessToken) {
        throw new Error('Не вдалося отримати токен доступу Google Workspace із браузера.');
      }
      cachedWorkspaceToken = external.accessToken;
      try {
        const cred = GoogleAuthProvider.credential(
          external.idToken || null,
          external.accessToken
        );
        const signed = await signInWithCredential(auth, cred);
        return { user: signed.user, accessToken: cachedWorkspaceToken };
      } catch (credErr) {
        if (external.idToken) {
          throw credErr;
        }
        const fallbackUser = {
          uid: external.uid || 'google-desktop-user',
          email: external.email || null,
          displayName: external.displayName || null,
          photoURL: external.photoURL || null,
        } as User;
        return { user: fallbackUser, accessToken: cachedWorkspaceToken };
      }
    }

    const result = await signInWithPopup(auth, workspaceProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Не вдалося отримати токен доступу до Google Таблиць.');
    }
    cachedWorkspaceToken = credential.accessToken;
    return { user: result.user, accessToken: cachedWorkspaceToken };
  } catch (err) {
    throw mapFirebaseAuthError(err);
  }
};

export const getAccessToken = (): string | null => {
  return cachedWorkspaceToken;
};

export const clearAccessToken = () => {
  cachedWorkspaceToken = null;
};

export const logoutGoogle = async (): Promise<void> => {
  await auth.signOut().catch(() => {});
  cachedWorkspaceToken = null;
};
