/**
 * The signed-in clinician, as React context.
 *
 * A thin wrapper over `onAuthStateChanged` (ADR-004): every screen that needs to know who is
 * signed in reads it from here rather than touching the Firebase SDK directly, so the SDK is
 * only ever initialised in one place (`lib/firebase.ts`) and mocked in one place in tests.
 */

import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { firebaseConfigured, getFirebaseAuth } from "./firebase";
import { useIdleTimeout } from "./idleTimeout";

interface AuthState {
  user: User | null;
  /** True until the first `onAuthStateChanged` callback fires -- distinguishes "still checking"
   * from "checked, and nobody is signed in", which a route guard must not confuse. */
  loading: boolean;
  configured: boolean;
  /** Read from the sign-in token. Decides what is shown, never what is allowed. */
  isAdmin: boolean;
  /** The last sign-out was the idle timeout's doing, so the sign-in page can say so. */
  timedOut: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Emails a link for choosing a new password. */
  resetPassword: (email: string) => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const configured = firebaseConfigured();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(configured);
  const [isAdmin, setIsAdmin] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (!configured) return;
    const auth = getFirebaseAuth();
    return onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setLoading(false);
    });
  }, [configured]);

  useEffect(() => {
    setIsAdmin(false);
    if (!user) return;
    let cancelled = false;
    user
      .getIdTokenResult()
      .then((token) => {
        if (!cancelled) setIsAdmin(token.claims.role === "admin");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user]);

  // A5: sign out after 30 minutes with no mouse/keyboard/touch activity while someone is
  // signed in. Never armed for a signed-out visitor -- there is nothing to time out.
  const secondsLeft = useIdleTimeout(!!user, () => {
    setTimedOut(true);
    void firebaseSignOut(getFirebaseAuth());
  });

  const value: AuthState = {
    user,
    loading,
    configured,
    isAdmin,
    timedOut,
    signIn: async (email, password) => {
      await signInWithEmailAndPassword(getFirebaseAuth(), email, password);
      setTimedOut(false);
    },
    signOut: async () => {
      await firebaseSignOut(getFirebaseAuth());
    },
    resetPassword: async (email) => {
      await sendPasswordResetEmail(getFirebaseAuth(), email);
    },
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
      {secondsLeft != null && (
        // Any movement already counts as staying, so the button only has to be there to press.
        <ConfirmDialog
          title="Are you still there?"
          confirmLabel="Stay signed in"
          onConfirm={() => undefined}
          onCancel={() => undefined}
        >
          <p>
            You will be signed out in {Math.floor(secondsLeft / 60)}:
            {String(secondsLeft % 60).padStart(2, "0")}, because there has been no activity.
          </p>
        </ConfirmDialog>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth() must be called within an AuthProvider.");
  }
  return context;
}
