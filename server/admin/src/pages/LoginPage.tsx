import { useState, type FormEvent } from "react";
import { ArrowRight, KeyRound, ShieldCheck, UserRound } from "lucide-react";
import { adminLogin } from "../api";
import { BrandLockup, SproutMark } from "../components/Logo";
import { InlineLoader } from "../components/UI";

export function LoginPage({ onSuccess }: { onSuccess: () => void }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await adminLogin(username.trim(), password);
      onSuccess();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "登录失败，请稍后重试。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="login-shell">
      <div className="login-atmosphere" aria-hidden="true">
        <span className="login-orbit login-orbit--one" />
        <span className="login-orbit login-orbit--two" />
        <span className="login-orbit login-orbit--three" />
        <span className="login-seed">
          <SproutMark size={130} />
        </span>
      </div>

      <section className="login-story">
        <BrandLockup />
        <div className="login-story__copy">
          <div className="eyebrow">SERVER ADMINISTRATION / 根系管理</div>
          <h1>
            让世界
            <br />
            <em>继续生长。</em>
          </h1>
          <p>
            管理初芽的账号、公告、连接与启动器配置。
            <br />
            每一条根系，都从这里延伸到玩家的世界。
          </p>
        </div>
        <div className="login-story__meta">
          <span>CHUYA ROOT SYSTEM</span>
          <span>MINECRAFT 1.21.1 / NEOFORGE</span>
        </div>
      </section>

      <section className="login-panel">
        <div className="login-card">
          <div className="login-card__badge">
            <ShieldCheck size={18} />
            管理员通道
          </div>
          <h2>回到根系</h2>
          <p className="login-card__intro">使用服务器管理员凭据验证身份。</p>

          <form onSubmit={submit} className="login-form">
            <label className="field">
              <span className="field__label">管理员账号</span>
              <span className="input-shell">
                <UserRound size={17} />
                <input
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  placeholder="输入管理员账号"
                  required
                  autoFocus
                />
              </span>
            </label>
            <label className="field">
              <span className="field__label">密码</span>
              <span className="input-shell">
                <KeyRound size={17} />
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  placeholder="输入管理员密码"
                  required
                />
              </span>
            </label>

            {error && <div className="form-error">{error}</div>}

            <button type="submit" className="button button--primary button--large" disabled={busy}>
              {busy ? (
                <InlineLoader label="正在验证" />
              ) : (
                <>
                  进入控制台
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>

          <p className="login-card__security">
            管理凭据由服务端环境变量控制，不存入浏览器。
            <br />
            请通过 HTTPS 访问生产管理台。
          </p>
        </div>
      </section>
    </main>
  );
}
