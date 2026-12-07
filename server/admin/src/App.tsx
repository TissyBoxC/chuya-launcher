import { useCallback, useEffect, useState } from "react";
import { get, getAuthToken, post, setAuthToken } from "./api";
import { SproutMark } from "./components/Logo";
import { Shell } from "./components/Shell";
import { LoginPage } from "./pages/LoginPage";
import type { AdminIdentity } from "./types";

export default function App() {
  const [checking, setChecking] = useState(Boolean(getAuthToken()));
  const [admin, setAdmin] = useState<AdminIdentity | null>(null);

  const logout = useCallback(async () => {
    try {
      if (getAuthToken()) {
        await post("/admin/logout");
      }
    } catch {
      // The local credential must be cleared even if the session already expired.
    } finally {
      setAuthToken("");
      setAdmin(null);
      setChecking(false);
    }
  }, []);

  const validate = useCallback(async () => {
    if (!getAuthToken()) {
      setChecking(false);
      return;
    }
    try {
      const data = await get<{ admin: AdminIdentity }>("/admin/session");
      setAdmin(data.admin);
    } catch {
      setAuthToken("");
      setAdmin(null);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void validate();
  }, [validate]);

  useEffect(() => {
    const unauthorized = () => {
      void logout();
    };
    window.addEventListener("chuya:unauthorized", unauthorized);
    return () => window.removeEventListener("chuya:unauthorized", unauthorized);
  }, [logout]);

  if (checking) {
    return (
      <div className="boot-screen">
        <div className="boot-mark">
          <SproutMark size={82} />
          <span className="boot-ring" />
        </div>
        <div className="eyebrow">CHUYA ROOT SYSTEM</div>
        <p>正在验证管理会话…</p>
      </div>
    );
  }

  if (!admin) {
    return (
      <LoginPage
        onSuccess={() => {
          setChecking(true);
          void validate();
        }}
      />
    );
  }

  return <Shell admin={admin} onLogout={logout} />;
}
