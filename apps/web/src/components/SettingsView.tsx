import { ChevronRight, Copy, Send } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { ApiError, api, patch, post } from "@/lib/api";
import { type Language, translate } from "@/lib/i18n";
import type { Viewer } from "@/lib/models";

import { ColorPicker } from "./ui/ColorPicker";
import { useConfirmation } from "./ui/Confirmation";
import { Segments } from "./ui/Controls";
import "./account.css";

type Props = {
  viewer: Viewer;
  language: Language;
  onTheme: (theme: Viewer["theme"]) => void;
  onUpdated: (viewer: Viewer) => void;
  onSignOut: () => void;
  onProfile: () => void;
  toast: (message: string) => void;
  actions: ReactNode;
};

type ConnectedApp = {
  id: string;
  name: string;
  host: string;
  verified: boolean;
};

function ConnectedApps({ language, toast }: Pick<Props, "language" | "toast">) {
  const pl = language === "pl";
  const [apps, setApps] = useState<ConnectedApp[]>([]);
  const { ask, prompt } = useConfirmation(language);
  useEffect(() => {
    const controller = new AbortController();
    api<{ apps: ConnectedApp[] }>("/api/account/apps", {
      signal: controller.signal,
    })
      .then((result) => setApps(result.apps))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  async function disconnect(app: ConnectedApp) {
    try {
      await api(`/api/account/apps/${encodeURIComponent(app.id)}`, {
        method: "DELETE",
      });
      setApps((current) => current.filter((entry) => entry.id !== app.id));
    } catch {
      toast(pl ? "Nie udało się odłączyć." : "Couldn’t disconnect.");
    }
  }
  return (
    <>
      {apps.map((app) => (
        <div className="account-row account-app" key={app.id}>
          <span>
            {app.name}
            <small>
              {app.host}
              {!app.verified && (pl ? " · niezweryfikowana" : " · unverified")}
            </small>
          </span>
          <button
            className="account-link account-danger"
            onClick={() =>
              ask({
                title: pl
                  ? `Odłączyć ${app.name}? Aplikacja straci dostęp do Twoich list.`
                  : `Disconnect ${app.name}? It will lose access to your lists.`,
                label: pl ? "Odłącz" : "Disconnect",
                danger: true,
                run: () => void disconnect(app),
              })
            }
          >
            {pl ? "Odłącz" : "Disconnect"}
          </button>
        </div>
      ))}
      {prompt}
    </>
  );
}

function AccountSecurity({ language, toast }: Pick<Props, "language" | "toast">) {
  const pl = language === "pl";
  const [open, setOpen] = useState<"password" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { ask, prompt } = useConfirmation(language);
  const failed = pl ? "Nie udało się. Spróbuj ponownie." : "That didn’t work. Try again.";
  function toggle(panel: "password" | "delete") {
    setOpen(open === panel ? null : panel);
    setError("");
  }
  function explain(reason: unknown) {
    setError(
      reason instanceof ApiError && reason.code === "invalid_password"
        ? pl
          ? "Nieprawidłowe hasło."
          : "Wrong password."
        : reason instanceof ApiError && reason.code === "rate_limited"
          ? pl
            ? "Za dużo prób. Spróbuj za 15 minut."
            : "Too many attempts. Try again in 15 minutes."
          : failed,
    );
  }
  async function signOutEverywhere() {
    setBusy(true);
    try {
      await post("/api/account/sign-out-everywhere");
      location.replace("/login");
    } catch {
      setBusy(false);
      setError(failed);
    }
  }
  const errorMessage = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );
  return (
    <section>
      <h2 className="account-caption">{pl ? "Konto" : "Account"}</h2>
      <div className="account-group" aria-busy={busy}>
        <button
          className="account-row"
          aria-expanded={open === "password"}
          disabled={busy}
          onClick={() => toggle("password")}
        >
          {pl ? "Zmień hasło" : "Change password"}
        </button>
        {open === "password" && (
          <form
            className="account-form"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = event.currentTarget,
                data = new FormData(form);
              setBusy(true);
              setError("");
              try {
                await post("/api/account/password", {
                  current: data.get("current"),
                  next: data.get("next"),
                });
                form.reset();
                setOpen(null);
                toast(
                  pl
                    ? "Hasło zmienione. Inne urządzenia zostały wylogowane."
                    : "Password changed. Other devices were signed out.",
                );
              } catch (reason) {
                explain(reason);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="account-input">
              {pl ? "Obecne hasło" : "Current password"}
              <input
                type="password"
                name="current"
                autoComplete="current-password"
                maxLength={256}
                required
              />
            </label>
            <label className="account-input">
              {pl ? "Nowe hasło, min. 10 znaków" : "New password, at least 10 characters"}
              <input
                type="password"
                name="next"
                autoComplete="new-password"
                minLength={10}
                maxLength={256}
                required
              />
            </label>
            {errorMessage}
            <button className="account-form-action" disabled={busy}>
              {pl ? "Zmień hasło" : "Change password"}
            </button>
          </form>
        )}
        <button
          className="account-row"
          disabled={busy}
          onClick={() =>
            ask({
              title: pl
                ? "Wylogować ze wszystkich urządzeń i odłączyć połączone aplikacje?"
                : "Sign out on every device and disconnect connected apps?",
              label: pl ? "Wyloguj wszędzie" : "Sign out everywhere",
              danger: true,
              run: () => void signOutEverywhere(),
            })
          }
        >
          {pl ? "Wyloguj na wszystkich urządzeniach" : "Sign out on all devices"}
        </button>
        <button
          className="account-row account-danger"
          aria-expanded={open === "delete"}
          disabled={busy}
          onClick={() => toggle("delete")}
        >
          {pl ? "Usuń konto" : "Delete account"}
        </button>
        {open === "delete" && (
          <form
            className="account-form"
            onSubmit={async (event) => {
              event.preventDefault();
              const password = new FormData(event.currentTarget).get("password");
              setBusy(true);
              setError("");
              try {
                await post("/api/account/delete", { password });
                location.replace("/login");
              } catch (reason) {
                setBusy(false);
                explain(reason);
              }
            }}
          >
            <p>
              {pl
                ? "Usuniemy Twoje konto, listy, których jesteś właścicielem, notatki i zdjęcia. Tego nie da się cofnąć."
                : "This deletes your account, the lists you own, your notes and photos. It can’t be undone."}
            </p>
            <label className="account-input">
              {pl ? "Hasło" : "Password"}
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                maxLength={256}
                required
              />
            </label>
            {errorMessage}
            <button className="account-form-action account-danger-action" disabled={busy}>
              {pl ? "Usuń konto na zawsze" : "Delete my account"}
            </button>
          </form>
        )}
        {open === null && errorMessage}
      </div>
      {prompt}
    </section>
  );
}

type PushState =
  | "enabled"
  | "disabled"
  | "pending"
  | "pushInstall"
  | "pushUnsupported"
  | "pushDenied"
  | "pushDisabledServer";

async function subscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return registration?.pushManager.getSubscription();
}

function PushSettings({ language, toast }: Pick<Props, "language" | "toast">) {
  const t = translate(language);
  const [state, setState] = useState<PushState>("pending");
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState("");
  const enabled = state === "enabled";

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function check(): Promise<PushState> {
      if (!(
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window
      )) {
        return "standalone" in navigator &&
          !navigator.standalone &&
          !matchMedia("(display-mode: standalone)").matches
          ? "pushInstall"
          : "pushUnsupported";
      }
      const config = await api<{ enabled: boolean; publicKey: string }>(
        "/api/push/config",
        { signal },
      );
      if (!config.enabled) return "pushDisabledServer";
      if (Notification.permission === "denied") return "pushDenied";
      setKey(config.publicKey);
      const current = await subscription();
      if (!current) return "disabled";
      if (!signal.aborted) await post("/api/push/subscribe", current.toJSON());
      return "enabled";
    }
    void check()
      .then((result) => {
        if (!signal.aborted) setState(result);
      })
      .catch(() => {
        if (!signal.aborted) setState("pushDisabledServer");
      });
    return () => controller.abort();
  }, []);

  async function change(action: "toggle" | "test") {
    setBusy(true);
    try {
      if (action === "test") {
        const { sent } = await post<{ sent: number }>("/api/push/test");
        toast(
          sent
            ? t("pushSent")
            : language === "pl"
              ? "Brak aktywnego urządzenia do powiadomienia."
              : "No subscribed device available.",
        );
      } else if (enabled) {
        const current = await subscription();
        if (current) {
          await post("/api/push/unsubscribe", { endpoint: current.endpoint });
          await current.unsubscribe();
        }
        setState("disabled");
      } else {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setState(permission === "denied" ? "pushDenied" : "disabled");
          return;
        }
        await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        const registration = await navigator.serviceWorker.ready;
        const binary = atob(key.replace(/-/g, "+").replace(/_/g, "/"));
        const current = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: Uint8Array.from(binary, (char) =>
            char.charCodeAt(0),
          ),
        });
        await post("/api/push/subscribe", current.toJSON());
        setState("enabled");
      }
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : t("failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2 className="account-caption">{t("push")}</h2>
      <div className="account-group" aria-busy={busy || state === "pending"}>
        <label className="account-row">
          {t("pushEnable")}
          <input
            type="checkbox"
            className="switch"
            checked={enabled}
            disabled={busy || (!enabled && state !== "disabled")}
            onChange={() => void change("toggle")}
          />
        </label>
        {enabled && (
          <button
            className="account-row"
            disabled={busy}
            onClick={() => void change("test")}
          >
            {t("pushTest")}
            <Send size={17} aria-hidden />
          </button>
        )}
      </div>
      {state !== "pending" && state !== "disabled" && state !== "enabled" && (
        <p className="account-foot">{t(state)}</p>
      )}
    </section>
  );
}

export function SettingsView({
  viewer,
  language,
  onUpdated,
  onTheme,
  onSignOut,
  onProfile,
  toast,
  actions,
}: Props) {
  const t = translate(language);
  const [saving, setSaving] = useState(false);
  async function save(
    input: Partial<Pick<Viewer, "locale" | "accent">>,
  ) {
    setSaving(true);
    try {
      const { user } = await patch<{ user: Viewer }>("/api/settings", input);
      onUpdated(user);
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : t("failed"));
    } finally {
      setSaving(false);
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(location.origin + "/mcp");
      toast(t("saved"));
    } catch {
      toast(
        language === "pl"
          ? "Nie udało się skopiować linku."
          : "Couldn’t copy the link.",
      );
    }
  }

  return (
    <div className="settings-view">
      <div className="section-heading">
        <h1>{t("settings")}</h1>
        <div className="heading-actions">{actions}</div>
      </div>
      <section>
        <h2 className="account-caption">{t("profile")}</h2>
        <div className="account-group">
          <button
            className="account-row account-identity"
            disabled={saving}
            aria-label={t("profile")}
            onClick={onProfile}
          >
            <span className="account-avatar" aria-hidden>
              {viewer.avatar ??
                Array.from(viewer.displayName)[0]?.toUpperCase()}
            </span>
            <span>
              <strong>{viewer.displayName}</strong>
              <small>@{viewer.username}</small>
            </span>
            <ChevronRight size={17} aria-hidden />
          </button>
        </div>
      </section>
      <section>
        <h2 className="account-caption">{t("appearance")}</h2>
        <fieldset className="account-group" disabled={saving}>
          <div className="account-options">
            <span>{t("theme")}</span>
            <Segments<Viewer["theme"]>
              label={t("theme")}
              value={viewer.theme}
              choices={(["system", "light", "dark"] as const).map((value) => ({
                value,
                label: t(value),
              }))}
              onChange={onTheme}
            />
          </div>
          <div className="account-options">
            <span>{t("language")}</span>
            <Segments<Viewer["locale"]>
              label={t("language")}
              value={viewer.locale}
              choices={[
                { value: "system", label: t("system") },
                { value: "pl", label: "Polski" },
                { value: "en", label: "English" },
              ]}
              onChange={(locale) => void save({ locale })}
            />
          </div>
          <div className="account-row account-color">
            <span>{t("accent")}</span>
            <button
              className="account-link"
              aria-label={t("reset")}
              onClick={() => void save({ accent: "#007aff" })}
            >
              {language === "pl" ? "Domyślny" : "Default"}
            </button>
            <ColorPicker
              language={language}
              value={viewer.accent}
              label={t("accent")}
              onChange={(accent) => void save({ accent })}
            />
          </div>
        </fieldset>
      </section>
      <PushSettings key={viewer.id} language={language} toast={toast} />
      <section>
        <h2 className="account-caption">{t("linkMcp")}</h2>
        <div className="account-group">
          <button className="account-row" onClick={copy}>
            <code>/mcp</code>
            <Copy size={17} aria-hidden />
          </button>
          <ConnectedApps language={language} toast={toast} />
        </div>
      </section>
      <AccountSecurity language={language} toast={toast} />
      <button className="account-logout" onClick={onSignOut}>
        {t("signOut")}
      </button>
    </div>
  );
}
