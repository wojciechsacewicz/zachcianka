import { type ReactNode, useEffect, useRef, useState } from "react";

import { api, ApiError, patch } from "@/lib/api";
import { type Language, translate } from "@/lib/i18n";
import type { Dashboard, ProfileStats, Viewer } from "@/lib/models";

import { EmojiPicker, type EmojiPickerMode } from "./EmojiPicker";
import { DialogShell } from "./Sheet";
import "./account.css";
import "./profile.css";

const metrics = [
  ["total", "totalWishes"],
  ["addedThisMonth", "monthlyWishes"],
  ["completed", "fulfilledWishes"],
  ["pending", "pendingWishes"],
] as const;

type Props = {
  viewer: Viewer;
  language: Language;
  refreshVersion: Dashboard;
  actions: ReactNode;
  onUpdated: (user: Viewer) => void;
  onConnections: () => void;
};

export function ProfileView({
  viewer,
  language,
  refreshVersion,
  actions,
  onUpdated,
  onConnections,
}: Props) {
  const t = translate(language);
  const [editing, setEditing] = useState(false);
  return (
    <section className="content-view profile-view">
      <div className="section-heading">
        <h1>{t("profile")}</h1>
        <div className="heading-actions">{actions}</div>
      </div>
      <Identity profile={viewer} />
      <div className="profile-actions">
        <button className="secondary" onClick={() => setEditing(true)}>
          {language === "pl" ? "Edytuj profil" : "Edit profile"}
        </button>
        <button className="secondary" onClick={onConnections}>
          {language === "pl" ? "Znajomi" : "Friends"}
        </button>
      </div>
      {editing && (
        <ProfileEditor
          key={`edit-${viewer.id}`}
          viewer={viewer}
          language={language}
          onUpdated={onUpdated}
          onClose={() => setEditing(false)}
        />
      )}
      <PrivateStats
        key={viewer.id}
        language={language}
        refreshVersion={refreshVersion}
      />
    </section>
  );
}

function PrivateStats({
  language,
  refreshVersion,
}: Pick<Props, "language" | "refreshVersion">) {
  const t = translate(language);
  const [stats, setStats] = useState<ProfileStats>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const now = new Date();
    const monthStart = (offset: number) =>
      new Date(now.getFullYear(), now.getMonth() + offset, 1).toISOString();
    const range = new URLSearchParams({
      from: monthStart(0),
      until: monthStart(1),
    });
    void api<ProfileStats>("/api/profile?" + range, {
      signal: controller.signal,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setStats(data);
        setFailed(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [refreshVersion, attempt]);

  return failed ? (
    <div role="alert" className="account-status">
      <p>{t("profileFailed")}</p>
      <button
        className="secondary"
        onClick={() => {
          setFailed(false);
          setAttempt(attempt + 1);
        }}
      >
        {t("retry")}
      </button>
    </div>
  ) : !stats ? (
    <p role="status" className="account-status">
      {t("loading")}…
    </p>
  ) : (
    <>
      <h3 className="account-caption">{t("ownWishes")}</h3>
      <dl className="account-group">
        {metrics.map(([key, label]) => (
          <div key={key} className="account-row">
            <dt>{t(label)}</dt>
            <dd data-stat={key}>{stats[key]}</dd>
          </div>
        ))}
      </dl>
      <p className="account-foot">
        {t("registeredSince")}{" "}
        <time dateTime={stats.registeredAt}>
          {new Date(stats.registeredAt).toLocaleDateString(
            language === "pl" ? "pl-PL" : "en-GB",
            { dateStyle: "long" },
          )}
        </time>
      </p>
    </>
  );
}

type Profile = Pick<
  Viewer,
  "id" | "displayName" | "username" | "avatar" | "bio"
>;

function Identity({ profile }: { profile: Profile }) {
  return (
    <header className="account-person">
      <span className="account-avatar" aria-hidden>
        {profile.avatar ?? Array.from(profile.displayName)[0]?.toUpperCase()}
      </span>
      <h2 dir="auto">{profile.displayName}</h2>
      <span>@{profile.username}</span>
      {profile.bio && (
        <p className="profile-bio" dir="auto">
          {profile.bio}
        </p>
      )}
    </header>
  );
}

function ProfileEditor({
  viewer,
  language,
  onUpdated,
  onClose,
}: Pick<Props, "viewer" | "language" | "onUpdated"> & { onClose: () => void }) {
  const t = translate(language);
  const pl = language === "pl";
  const dismissRef = useRef<(() => void) | null>(null);
  const [avatar, setAvatar] = useState(viewer.avatar);
  const [mode, setMode] = useState<EmojiPickerMode>({ kind: "closed" });
  const [username, setUsername] = useState(viewer.username);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const login = username.trim().toLowerCase();
  const rename = login !== viewer.username;
  const valid = /^[a-z0-9_-]{3,24}$/.test(login);
  const errors: Record<string, string> = {
    invalid_password: pl ? "Nieprawidłowe hasło." : "Incorrect password.",
    username_taken: pl ? "Ten login jest zajęty." : "That username is taken.",
    rate_limited: pl
      ? "Spróbuj ponownie za 15 minut."
      : "Try again in 15 minutes.",
    validation_error: pl
      ? "Sprawdź dane profilu."
      : "Check your profile details.",
  };
  return (
    <DialogShell
      dismissRef={dismissRef}
      title={pl ? "Edytuj profil" : "Edit profile"}
      language={language}
      onClose={onClose}
      dismissible={!busy}
      onEscape={() => setMode({ kind: "closed" })}
    >
      <form
        className="sheet-form profile-editor"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || mode.kind !== "closed" || !valid) return;
          const fields = new FormData(event.currentTarget);
          setBusy(true);
          setError("");
          try {
            const { user } = await patch<{ user: Viewer }>("/api/profile", {
              displayName: fields.get("displayName"),
              bio: fields.get("bio"),
              avatar,
              ...(rename
                ? {
                    username: login,
                    currentPassword: fields.get("currentPassword"),
                  }
                : {}),
            });
            onUpdated(user);
            dismissRef.current?.();
          } catch (reason) {
            setError(reason instanceof ApiError ? reason.code : "failed");
            setBusy(false);
          }
        }}
      >
        <fieldset className="sheet-form" disabled={busy}>
          <EmojiPicker
            language={language}
            mode={mode}
            onModeChange={setMode}
            value={
              avatar ?? Array.from(viewer.displayName)[0]?.toUpperCase() ?? ""
            }
            onChange={setAvatar}
          >
            <label className="field">
              {t("displayName")}
              <input
                name="displayName"
                autoComplete="nickname"
                defaultValue={viewer.displayName}
                maxLength={50}
                required
                pattern=".*\S.*"
              />
            </label>
          </EmojiPicker>
          {avatar && (
            <button
              className="account-link"
              type="button"
              onClick={() => setAvatar(null)}
            >
              {pl ? "Usuń emoji" : "Remove emoji"}
            </button>
          )}
          <label className="field">
            {pl ? "O mnie" : "About me"}
            <textarea
              name="bio"
              defaultValue={viewer.bio}
              maxLength={160}
              rows={3}
            />
          </label>
          <label className="field">
            {t("username")}
            <input
              name="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={!valid}
            />
            {!valid && (
              <span className="error">
                {pl
                  ? "3–24 znaki: a–z, 0–9, _ lub -"
                  : "3–24 characters: a–z, 0–9, _ or -"}
              </span>
            )}
          </label>
          {rename && (
            <label className="field">
              {pl ? "Obecne hasło" : "Current password"}
              <input
                type="password"
                autoComplete="current-password"
                name="currentPassword"
                maxLength={256}
                required
              />
              <span className="profile-hint">
                {pl
                  ? "Po zmianie zalogujesz się nowym loginem."
                  : "Use your new username next time you sign in."}
              </span>
            </label>
          )}
          {error && (
            <p className="error" role="alert">
              {errors[error] ??
                (pl
                  ? "Nie udało się zapisać profilu."
                  : "Could not save your profile.")}
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => dismissRef.current?.()}
            >
              {t("cancel")}
            </button>
            <button className="primary" type="submit" disabled={!valid}>
              {busy ? t("saving") : t("save")}
            </button>
          </div>
        </fieldset>
      </form>
    </DialogShell>
  );
}

type ContactProps = Pick<Props, "language" | "actions"> & {
  id: string;
  onMessage: (username: string) => void;
  onShare: (username: string, displayName: string) => void;
};

export function ContactProfile({ language, actions, ...props }: ContactProps) {
  return (
    <section className="content-view profile-view">
      <div className="section-heading">
        <h1>{translate(language)("profile")}</h1>
        <div className="heading-actions">{actions}</div>
      </div>
      <ContactCard key={props.id} language={language} {...props} />
    </section>
  );
}

function ContactCard({
  language,
  id,
  onMessage,
  onShare,
}: Omit<ContactProps, "actions">) {
  const t = translate(language);
  const [profile, setProfile] = useState<Profile>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void api<{ profile: Profile }>("/api/profiles/" + encodeURIComponent(id), {
      signal: controller.signal,
    })
      .then(({ profile }) => {
        if (!controller.signal.aborted) setProfile(profile);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [id, attempt]);
  if (failed)
    return (
      <div role="alert" className="account-status">
        <p>{t("profileFailed")}</p>
        <button
          className="secondary"
          onClick={() => {
            setFailed(false);
            setAttempt(attempt + 1);
          }}
        >
          {t("retry")}
        </button>
      </div>
    );
  if (!profile)
    return (
      <p role="status" className="account-status">
        {t("loading")}…
      </p>
    );
  return (
    <>
      <Identity profile={profile} />
      <div className="profile-actions">
        <button
          className="secondary"
          onClick={() => onMessage(profile.username)}
        >
          {language === "pl" ? "Napisz" : "Message"}
        </button>
        <button
          className="secondary"
          onClick={() => onShare(profile.username, profile.displayName)}
        >
          {language === "pl" ? "Udostępnij listę" : "Share list"}
        </button>
      </div>
    </>
  );
}
