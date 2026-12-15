import type { Viewer } from "./models";

const systemDark = matchMedia("(prefers-color-scheme: dark)");
let preference: Viewer["theme"] = "system";
let accent: string | undefined;

function applyTheme() {
  const dark =
    preference === "system" ? systemDark.matches : preference === "dark";
  const mode = dark ? "dark" : "light";
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.dataset.theme = mode;
  if (accent) applyAccent(accent, dark);
  for (const meta of document.querySelectorAll<HTMLMetaElement>(
    'meta[name="theme-color"]',
  ))
    meta.content = dark ? "#000000" : "#f2f2f7";
}

export function startTheme() {
  try {
    const saved = sessionStorage.getItem("theme");
    if (location.pathname.startsWith("/login")) sessionStorage.removeItem("theme");
    else if (saved === "dark" || saved === "light") preference = saved;
  } catch {}
  applyTheme();
  systemDark.addEventListener("change", () => {
    if (preference === "system") applyTheme();
  });
}

export function setAppearance(theme: Viewer["theme"], color: string) {
  preference = theme;
  accent = color;
  applyTheme();
  try {
    sessionStorage.setItem("theme", theme);
  } catch {}
}

function applyAccent(value: string, dark: boolean) {
  const rgb = [1, 3, 5].map((i) => Number.parseInt(value.slice(i, i + 2), 16));
  const luminance = (channels: number[]) =>
    channels.reduce((total, c, i) => {
      const x = c / 255;
      return (
        total +
        [0.2126, 0.7152, 0.0722][i]! *
          (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
      );
    }, 0);
  let channels = rgb;
  for (let amount = 1; amount <= 20; amount++) {
    if (dark ? luminance(channels) >= 0.29 : luminance(channels) <= 0.155)
      break;
    channels = rgb.map((c) =>
      Math.round(c + (((dark ? 255 : 0) - c) * amount) / 20),
    );
  }
  const style = document.documentElement.style;
  style.setProperty("--accent", "rgb(" + channels.join(" ") + ")");
  style.setProperty("--on-accent", dark ? "#000" : "#fff");
}
