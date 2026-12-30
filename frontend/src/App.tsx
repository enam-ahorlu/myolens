/**
 * Application shell and routing.
 *
 * The intended-use banner sits here, once, above every route -- so it is present on every screen
 * by construction (F3) rather than by every screen remembering to include it. `RequireAuth`
 * wraps every route except `/login`, so an unauthenticated visitor never sees a page's worth of
 * failed API calls before being redirected.
 */
import { Suspense, lazy, useEffect, useRef, type ReactNode } from "react";
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, useNavigationType } from "react-router-dom";
import { Footer } from "./components/Footer";
import { Icon, Mark } from "./components/Icon";
import { IntendedUseBanner } from "./components/IntendedUseBanner";
import { Loading } from "./components/Loading";
import { PageBoundary } from "./components/PageBoundary";
import { RequireAuth } from "./components/RequireAuth";
import { AuthProvider, useAuth } from "./lib/auth";
import { checkForNewVersion, loadPage, shouldReload } from "./lib/newVersion";

// Each page loads its own code the first time it is opened.
const AdminPage = lazy(() => loadPage(() => import("./pages/AdminPage").then((m) => m.AdminPage)));
const CalibrationPage = lazy(() => loadPage(() => import("./pages/CalibrationPage").then((m) => m.CalibrationPage)));
const HelpPage = lazy(() => loadPage(() => import("./pages/HelpPage").then((m) => m.HelpPage)));
const LoginPage = lazy(() => loadPage(() => import("./pages/LoginPage").then((m) => m.LoginPage)));
const ModelCardPage = lazy(() => loadPage(() => import("./pages/ModelCardPage").then((m) => m.ModelCardPage)));
const ParticipantDetailPage = lazy(() => loadPage(() => import("./pages/ParticipantDetailPage").then((m) => m.ParticipantDetailPage)));
const ParticipantsPage = lazy(() => loadPage(() => import("./pages/ParticipantsPage").then((m) => m.ParticipantsPage)));
const SessionPage = lazy(() => loadPage(() => import("./pages/SessionPage").then((m) => m.SessionPage)));
const NotFoundPage = lazy(() => loadPage(() => import("./pages/NotFoundPage").then((m) => m.NotFoundPage)));

function TopBar() {
  const { user, isAdmin, signOut } = useAuth();
  return (
    <div className={user ? "top-bar top-bar--side" : "top-bar"}>
      <Link to="/" className="top-bar__home">
        <Mark />
        <span className="top-bar__name">MyoLens</span>
      </Link>
      {user && (
        <nav className="top-bar__nav" aria-label="Main">
          <NavLink to="/" end>
            <Icon name="people" />
            Participants
          </NavLink>
          {/* A convenience, not the lock: the backend refuses everyone else at /admin (A4). */}
          {isAdmin && (
            <NavLink to="/admin">
              <Icon name="shield" />
              Admin
            </NavLink>
          )}
          <NavLink to="/help">
            <Icon name="info" />
            Help
          </NavLink>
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

/** Takes a new release when a link is followed. A replaced address is the same page carrying on. */
function UpdateOnNavigate() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  const previous = useRef(pathname);
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === "visible") void checkForNewVersion();
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => document.removeEventListener("visibilitychange", onReturn);
  }, []);
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    if (type !== "REPLACE" && shouldReload()) window.location.reload();
    else void checkForNewVersion();
  }, [pathname, type]);
  return null;
}

function Pages({ children }: { children: ReactNode }) {
  return <PageBoundary path={useLocation().pathname}>{children}</PageBoundary>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <a className="skip-link" href="#main">
          Skip to the main content
        </a>
        <FocusOnNavigate />
        <UpdateOnNavigate />
        <header>
          <TopBar />
        </header>
        <IntendedUseBanner />
        <main id="main" tabIndex={-1}>
          <Pages>
            <Suspense
              fallback={
                <div className="page">
                  <Loading what="the page" />
                </div>
              }
            >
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
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </Pages>
        </main>
        <Footer />
      </BrowserRouter>
    </AuthProvider>
  );
}
