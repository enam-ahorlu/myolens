/**
 * Sign-in. Email/password against Firebase Auth (ADR-004) -- MyoLens has no self-serve signup:
 * clinician accounts are provisioned out of band, so this screen only ever signs an existing
 * account in, never creates one.
 */

import { type FormEvent, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { DemoPicture } from "../components/DemoPicture";
import { useAuth } from "../lib/auth";
import { usePageTitle } from "../lib/pageTitle";

export function LoginPage() {
  usePageTitle("Sign in");
  const { user, signIn, configured, timedOut, resetPassword } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  if (user) {
    const redirectTo = (location.state as { from?: string } | null)?.from ?? "/";
    return <Navigate to={redirectTo} replace />;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      // The redirect above takes over once the user is known.
      await signIn(email, password);
    } catch {
      // Firebase's own error messages are written for developers ("auth/wrong-password"), not
      // clinicians -- one deliberately vague message here rather than exposing which of email
      // or password was wrong, which would let a caller enumerate valid accounts.
      setError("Sign-in failed. Check your email and password and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReset() {
    setError(null);
    setResetSent(false);
    if (!email.trim()) {
      setError("Enter your email above first, then choose this again.");
      return;
    }
    setSubmitting(true);
    try {
      await resetPassword(email.trim());
      setResetSent(true);
    } catch (err) {
      // An unknown address gets the same answer as a known one, for the reason given above.
      const code = (err as { code?: string }).code;
      if (code === "auth/user-not-found") setResetSent(true);
      else if (code === "auth/invalid-email") setError("That does not look like an email address.");
      else setError("The reset email could not be sent. Please try again in a few minutes.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login">
      <section className="login__words" aria-label="What MyoLens does">
        <p className="login__headline">Every muscle, <span>in every movement.</span></p>
        <p className="login__lead">
          MyoLens finds the walking, stairs and sit to stand in a surface EMG recording. You check
          its work, then it measures each muscle in each movement.
        </p>
      </section>
      <section className="login__panel">
        <h1 className="page__title">Sign in</h1>
        <p className="muted">Accounts are created by your administrator.</p>
        {timedOut && (
          <p role="status">
            You were signed out after 30 minutes without activity. Saved changes are kept.
          </p>
        )}
        {!configured && (
          <p className="muted">
            Firebase is not configured for this build -- see <code>.env.example</code>.
          </p>
        )}
        <form onSubmit={handleSubmit}>
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={!configured}
          />
          <label htmlFor="password">Password</label>
          <span className="login__password">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={!configured}
            />
            <button
              type="button"
              className="link-button"
              aria-controls="password"
              aria-pressed={showPassword}
              onClick={() => setShowPassword((shown) => !shown)}
            >
              Show
            </button>
          </span>
          {error && (
            <p role="alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={!configured || submitting}>
            {submitting ? "One moment…" : "Sign in"}
          </button>
          <button
            type="button"
            className="link-button login__reset"
            disabled={!configured || submitting}
            onClick={() => void handleReset()}
          >
            Forgot your password?
          </button>
          {resetSent && (
            <p role="status">
              If {email.trim()} has an account, an email with a link to choose a new password is on
              its way. Check the spam folder too.
            </p>
          )}
        </form>
      </section>
      <DemoPicture />
    </div>
  );
}
