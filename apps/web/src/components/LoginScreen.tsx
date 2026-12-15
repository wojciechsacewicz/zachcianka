import { Eye, EyeOff } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";

import { post } from "@/lib/api";
import { localeFrom, translate } from "@/lib/i18n";
import "./account.css";

function destination() {
  const next = new URLSearchParams(location.search).get("next");
  if (!next?.startsWith("/") || next.startsWith("//") || next.includes("\\"))
    return "/";
  try {
    const url = new URL(next, location.origin);
    return url.origin === location.origin ? url.href : "/";
  } catch {
    return "/";
  }
}

export function LoginScreen() {
  const language = localeFrom("system");
  const t = translate(language);
  const [signup, setSignup] = useState(false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const title = t(signup ? "authRegister" : "authLogin");

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await post(signup ? "/api/auth/register" : "/api/auth/login", {
        username: data.get("username"),
        password: data.get("password"),
        remember: data.has("remember"),
        ...(signup && { displayName: data.get("displayName") }),
      });
      location.assign(destination());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("failed"));
      setBusy(false);
    }
  }

  return (
    <main className="account-gate">
      <div className="account-panel">
        <img src="/icon.svg" width="76" height="76" alt="Zachcianka" />
        <h1>{title}</h1>
        <form onSubmit={submit} aria-busy={busy}>
          <div className="account-group">
            {signup && (
              <label className="account-input">
                <span>{t("displayName")}</span>
                <input
                  name="displayName"
                  autoComplete="nickname"
                  maxLength={50}
                  required
                />
              </label>
            )}
            <label className="account-input">
              <span>{t("username")}</span>
              <input
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                minLength={3}
                maxLength={24}
                pattern={"[a-zA-Z0-9_\\-]+"}
                required
              />
            </label>
            <div className="account-input">
              <label htmlFor="password">{t("authPassword")}</label>
              <input
                id="password"
                name="password"
                type={visible ? "text" : "password"}
                autoComplete={signup ? "new-password" : "current-password"}
                minLength={10}
                maxLength={256}
                required
              />
              <button
                type="button"
                className="account-eye"
                aria-label={t(visible ? "hidePassword" : "showPassword")}
                onClick={() => setVisible(!visible)}
              >
                {visible ? <EyeOff size={20} /> : <Eye size={20} />}
              </button>
            </div>
            <label className="account-row">
              {t("authRemember")}
              <input
                className="switch"
                type="checkbox"
                name="remember"
                defaultChecked
              />
            </label>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <button className="primary" type="submit" disabled={busy}>
            {busy ? "…" : title}
          </button>
        </form>
        <button
          className="account-link"
          disabled={busy}
          onClick={() => {
            setSignup(!signup);
            setError("");
            setVisible(false);
          }}
        >
          {t(signup ? "authSwitchLogin" : "authSwitchSignup")}
        </button>
      </div>
    </main>
  );
}
