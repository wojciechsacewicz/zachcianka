import { Check } from "lucide-react";
import { useEffect, useState } from "react";

import { api, ApiError } from "@/lib/api";
import { localeFrom, translate } from "@/lib/i18n";
import type { Viewer } from "@/lib/models";
import "./account.css";

const fields = [
  "response_type",
  "client_id",
  "redirect_uri",
  "code_challenge",
  "code_challenge_method",
  "scope",
  "state",
  "resource",
];
const permissions = [
  [
    "lists:read",
    "Przeglądanie list, zachcianek i notatek",
    "Read lists, wishes and notes",
  ],
  [
    "lists:write",
    "Dodawanie i edytowanie zawartości list",
    "Add and edit list contents",
  ],
  [
    "notifications:read",
    "Odczyt prywatnej skrzynki powiadomień",
    "Read your private notification inbox",
  ],
  [
    "notifications:send",
    "Wysyłanie wiadomości do osób ze wspólnych list",
    "Send messages to people on shared lists",
  ],
  [
    "offline_access",
    "Dostęp także po zamknięciu aplikacji",
    "Keep access when you close the app",
  ],
] as const;

type ClientCheck = {
  clientName: string;
  redirectHost: string;
  verified: boolean;
  local: boolean;
};

export function OAuthConsent() {
  const [params] = useState(() => new URLSearchParams(location.search));
  const [request, setRequest] = useState<{
    viewer: Viewer;
    client: ClientCheck;
  }>();
  const [failed, setFailed] = useState(false);
  const language = localeFrom(request?.viewer.locale ?? "system");
  const pl = language === "pl";
  const t = translate(language);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const { user } = await api<{ user: Viewer }>("/api/auth/me", { signal });
      const query = new URLSearchParams({
        client_id: params.get("client_id") ?? "",
        redirect_uri: params.get("redirect_uri") ?? "",
      });
      const client = await api<ClientCheck>("/oauth/client?" + query, {
        signal,
      });
      setRequest({ viewer: user, client });
    }
    void load().catch((error) => {
      if (signal.aborted) return;
      if (error instanceof ApiError && error.status === 401) {
        location.replace(
          "/login?" +
            new URLSearchParams({ next: "/oauth/authorize?" + params }),
        );
      } else setFailed(true);
    });
    return () => controller.abort();
  }, [params]);

  if (failed)
    return (
      <main className="account-gate">
        <p role="alert">
          {pl
            ? "Nie udało się wczytać prośby o dostęp."
            : "Couldn’t load the access request."}
        </p>
        <button className="secondary" onClick={() => location.reload()}>
          {t("retry")}
        </button>
      </main>
    );
  if (!request)
    return (
      <main className="loading-screen" role="status">
        {t("loading")}…
      </main>
    );

  const scopes = new Set(
    (
      params.get("scope")?.trim() || "lists:read lists:write offline_access"
    ).split(/\s+/),
  );
  return (
    <main className="account-gate">
      <div className="account-panel">
        <img src="/icon.svg" width="64" height="64" alt="Zachcianka" />
        <h1>{pl ? "Połącz aplikację" : "Connect application"}</h1>
        <p>
          <strong>
            <bdi>{request.client.clientName}</bdi>
          </strong>{" "}
          {pl ? "prosi o dostęp do konta" : "requests access to"}{" "}
          <strong>@{request.viewer.username}</strong>
        </p>
        <p className="consent-destination">
          {request.client.local
            ? pl
              ? "Aplikacja na tym urządzeniu"
              : "An app on this device"
            : pl
              ? "Po zgodzie wrócisz do "
              : "After you allow it, you return to "}
          {!request.client.local && (
            <strong>
              <bdi>{request.client.redirectHost}</bdi>
            </strong>
          )}
        </p>
        {!request.client.verified && !request.client.local && (
          <p className="consent-warning" role="note">
            {pl
              ? "Zachcianka nie wie, kto stworzył tę aplikację. Zgódź się tylko wtedy, gdy to Ty zaczynasz to połączenie."
              : "Zachcianka can’t confirm who made this app. Only allow it if you started this connection yourself."}
          </p>
        )}
        <ul className="account-group">
          {permissions.map(
            ([key, polish, english]) =>
              scopes.has(key) && (
                <li className="account-row" key={key}>
                  <Check size={18} aria-hidden />
                  {pl ? polish : english}
                </li>
              ),
          )}
        </ul>
        <form method="post" action="/oauth/authorize">
          {fields.map(
            (name) =>
              params.has(name) && (
                <input
                  key={name}
                  type="hidden"
                  name={name}
                  value={params.get(name) ?? ""}
                />
              ),
          )}
          <button className="primary" name="decision" value="approve">
            {t("allow")}
          </button>
          <button className="account-link" name="decision" value="deny">
            {t("notNow")}
          </button>
        </form>
      </div>
    </main>
  );
}
