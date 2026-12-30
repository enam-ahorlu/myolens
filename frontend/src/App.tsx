/**
 * Application shell and routing.
 *
 * The intended-use banner sits here, once, above every route -- so it is present on every screen
 * by construction (F3) rather than by every screen remembering to include it. `RequireAuth`
 * wraps every route except `/login`, so an unauthenticated visitor never sees a page's worth of
 * failed API calls before being redirected.
 */
import { useEffect, useRef } from "react";
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { Footer } from "./components/Footer";
import { Mark } from "./components/Icon";
import { IntendedUseBanner } from "./components/IntendedUseBanner";
import { RequireAuth } from "./components/RequireAuth";
import { AuthProvider, useAuth } from "./lib/auth";
import { AdminPage } from "./pages/AdminPage";
import { CalibrationPage } from "./pages/CalibrationPage";
import { HelpPage } from "./pages/HelpPage";
import { LoginPage } from "./pages/LoginPage";
import { ModelCardPage } from "./pages/ModelCardPage";
import { ParticipantDetailPage } from "./pages/ParticipantDetailPage";
import { ParticipantsPage } from "./pages/ParticipantsPage";
import { SessionPage } from "./pages/SessionPage";

function TopBar() {
  const { user, signOut } = useAuth();
  return (
    <div className="top-bar">
      <Link to="/" className="top-bar__home">
        <Mark />
        <span className="top-bar__name">MyoLens</span>
      </Link>
      {user && (
        <nav className="top-bar__nav" aria-label="Main">
          <NavLink to="/" end>
            Participants
          </NavLink>
          {/* Always shown when signed in (A4): the backend, not this link's visibility, is the
              authorisation boundary -- a non-admin who follows it sees the same 403 the API
              returns, worded the same way. */}
          <NavLink to="/admin">Admin</NavLink>
          <NavLink to="/help">Help</NavLink>
          <span className="top-bar__email">{user.email}</span>
          <button type="button" className="link-button" onClick={() => void signOut()}>
            Sign out
          </button>
        </nav>
      )}
    </div>
  );
}

/**
 * Move the focus to the new page's heading after a link is followed. Without this, a screen reader
 * says nothing on navigation and the keyboard carries on from wherever the old page left it.
 */
function FocusOnNavigate() {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    const target = document.querySelector<HTMLElement>("main h1") ?? document.querySelector("main");
    target?.setAttribute("tabindex", "-1");
    target?.focus({ preventScroll: true });
    window.scrollTo?.(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <a className="skip-link" href="#main">
          Skip to the main content
        </a>
        <FocusOnNavigate />
        <header>
          <TopBar />
          <IntendedUseBanner />
        </header>
        <main id="main" tabIndex={-1}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/model-card" element={<ModelCardPage />} />
            <Route
              path="/"
              element={
                <RequireAuth>
                  <ParticipantsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/participants/:participantId"
              element={
                <RequireAuth>
                  <ParticipantDetailPage />
                </RequireAuth>
              }
            />
            <Route
              path="/participants/:participantId/calibration"
              element={
                <RequireAuth>
                  <CalibrationPage />
                </RequireAuth>
              }
            />
            <Route
              path="/participants/:participantId/session"
              element={
                <RequireAuth>
                  <SessionPage />
                </RequireAuth>
              }
            />
            {/* The same screen, addressed by an existing recording rather than starting a new one.
                One component, because reopening a session and having just made one are the same
                state -- GET /v1/sessions/{sid} returns exactly what POST .../segment returns. */}
            <Route
              path="/participants/:participantId/session/:sessionId"
              element={
                <RequireAuth>
                  <SessionPage />
                </RequireAuth>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireAuth>
                  <AdminPage />
                </RequireAuth>
              }
            />
          </Routes>
        </main>
        <Footer />
      </BrowserRouter>
    </AuthProvider>
  );
}
