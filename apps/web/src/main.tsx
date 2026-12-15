import { createRoot } from "react-dom/client";

import { preloadHome } from "./lib/api";
import { startTheme } from "./lib/appearance";
import "./styles.css";

startTheme();

async function route() {
  switch (location.pathname.replace(/\/+$/, "")) {
    case "/login":
      return (await import("./components/LoginScreen")).LoginScreen;
    case "/connect":
      return (await import("./components/OAuthConsent")).OAuthConsent;
    default:
      preloadHome();
      return (await import("./components/ZachciankaApp")).ZachciankaApp;
  }
}

window.addEventListener(
  "keydown",
  (event) => {
    if (event.isComposing || (event.key.length === 1 && event.key !== " "))
      return;
    if (
      event.key !== "Tab" &&
      event.key !== "Escape" &&
      event.target instanceof Element &&
      event.target.matches(
        "textarea, input:not([type=checkbox],[type=radio],[type=range]), [contenteditable=true]",
      )
    )
      return;
    delete document.documentElement.dataset.pointer;
    document.documentElement.dataset.keyboard = "true";
  },
  true,
);
window.addEventListener(
  "pointerdown",
  () => {
    delete document.documentElement.dataset.keyboard;
    document.documentElement.dataset.pointer = "true";
  },
  true,
);

const root = createRoot(document.getElementById("root")!);
function unavailable() {
  const polish = navigator.language.startsWith("pl");
  document.documentElement.lang = polish ? "pl" : "en";
  root.render(
    <main className="loading-screen">
      <p role="alert">
        {polish ? "Nie udało się połączyć." : "Couldn’t connect."}
      </p>
      <button type="button" onClick={() => location.reload()}>
        {polish ? "Spróbuj ponownie" : "Try again"}
      </button>
    </main>,
  );
  window.addEventListener("online", () => location.reload(), { once: true });
}

if (navigator.onLine)
  void route()
    .then((Screen) => root.render(<Screen />))
    .catch(unavailable);
else unavailable();

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker
    .register("/sw.js", { updateViaCache: "none" })
    .catch(console.error);
}
