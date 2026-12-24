import { useEffect, Suspense } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { FiLoader, FiShieldOff, FiLogOut } from "react-icons/fi";

import { ThemeProvider } from "./shared/context/ThemeContext";
import { AuthProvider } from "./shared/context/AuthContext";
import { StoreProvider } from "./shared/context/StoreContext";
import { useAuth } from "./shared/hooks/useAuth";

import GlobalAudioAlerts from "./shared/components/system/GlobalAudioAlerts";
import { ToastProvider, useToast } from "./shared/components/ui/Toast";
import Button from "./shared/components/ui/Button";
import ErrorBoundary from "./shared/components/ui/ErrorBoundary";
import { lazyWithRetry } from "./shared/utils/lazyWithRetry";
import AdminLogin from "./pages/AdminLogin";

const AdminDashboard = lazyWithRetry(() => import("./pages/AdminDashboard"));
const ResetPassword = lazyWithRetry(() => import("./pages/ResetPassword"));
const MfaChallengeScreen = lazyWithRetry(
  () => import("./shared/components/auth/MfaChallengeScreen"),
);

const FullScreenLoader = () => (
  <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 text-blue-600 dark:text-blue-400 gap-3">
    <FiLoader className="animate-spin" size={34} />
    <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
      Verifying Admin Session...
    </span>
  </div>
);

function AccessDeniedScreen({ email, onLogout }) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl p-8 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
          <FiShieldOff size={28} />
        </div>
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Staff Authorization Required
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Your account (<span className="font-semibold text-slate-700 dark:text-slate-200">{email}</span>) does not have Admin or Cashier permissions.
        </p>
        <Button variant="danger" full onClick={onLogout}>
          <FiLogOut size={16} /> Sign Out
        </Button>
      </div>
    </div>
  );
}

function ProtectedPortal() {
  const {
    user,
    loading,
    isStaff,
    verifyingRole,
    needsMfaChallenge,
    refreshMfaState,
    isPasswordRecovery,
    logout,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const hasRecoveryParams =
      typeof window !== "undefined" &&
      (window.location.hash.includes("type=recovery") ||
        window.location.search.includes("type=recovery") ||
        window.location.search.includes("token_hash="));

    if (
      (isPasswordRecovery || hasRecoveryParams) &&
      location.pathname !== "/reset-password" &&
      location.pathname !== "/update-password"
    ) {
      navigate(`/reset-password${location.search || ""}${location.hash || ""}`, {
        replace: true,
      });
    }
  }, [isPasswordRecovery, location.pathname, location.search, location.hash, navigate]);

  if (loading || (Boolean(user) && !isStaff && verifyingRole && !isPasswordRecovery)) {
    return <FullScreenLoader />;
  }

  return (
    <Suspense fallback={<FullScreenLoader />}>
      <Routes>
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/update-password" element={<ResetPassword />} />
        <Route
          path="/*"
          element={
            !user ? (
              <AdminLogin />
            ) : !isStaff ? (
              <AccessDeniedScreen email={user.email} onLogout={logout} />
            ) : needsMfaChallenge ? (
              <MfaChallengeScreen
                email={user.email}
                onVerified={() => refreshMfaState(true)}
                onLogout={logout}
              />
            ) : (
              <AdminDashboard />
            )
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

function ToastBridge() {
  const { show: toast } = useToast();

  useEffect(() => {
    const handleGlobalToast = (e) => {
      const { message, type = "success" } = e.detail || {};
      if (message && typeof toast === "function") {
        toast(message, type);
      }
    };
    window.addEventListener("global-toast", handleGlobalToast);
    return () => window.removeEventListener("global-toast", handleGlobalToast);
  }, [toast]);

  return null;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <ToastBridge />
          <AuthProvider>
            <StoreProvider>
              <BrowserRouter>
                <GlobalAudioAlerts />
                <ProtectedPortal />
              </BrowserRouter>
            </StoreProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
