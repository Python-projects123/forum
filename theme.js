// Light and dark mode. The <head> of each page already picked the theme before drawing
// (saved choice, else the device setting); this adds the switch to the top bar.

const forumTheme = (() => {
  const KEY = "forum_theme";
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: light)");
  const SUN = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" stroke-width="1.5"/><path stroke="currentColor" stroke-width="1.5" stroke-linecap="round" d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1"/></svg>';
  const MOON = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" d="M13.5 9.5A5.5 5.5 0 0 1 6.5 2.5a5.5 5.5 0 1 0 7 7Z"/></svg>';

  const current = () => (root.dataset.theme === "light" ? "light" : "dark");
  const giscusTheme = (theme) => new URL(theme === "light" ? "giscus-theme-light.css" : "giscus-theme.css", location.href).href;

  let button = null;
  function paint() {
    const theme = current();
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#fafafa" : "#191919");
    if (button) {
      const next = theme === "light" ? "dark" : "light";
      button.innerHTML = theme === "light" ? MOON : SUN;
      button.setAttribute("aria-label", `Switch to ${next} mode`);
      button.title = `Switch to ${next} mode`;
    }
    // The comment box is a separate page; giscus accepts a new theme by message.
    document.querySelector("iframe.giscus-frame")?.contentWindow?.postMessage(
      { giscus: { setConfig: { theme: giscusTheme(theme) } } }, "https://giscus.app");
  }

  function set(theme, remember) {
    root.dataset.theme = theme;
    if (remember) localStorage.setItem(KEY, theme);
    paint();
  }

  // Follow the device setting live, until someone picks a theme themselves.
  system.addEventListener("change", () => {
    if (!localStorage.getItem(KEY)) set(system.matches ? "light" : "dark", false);
  });

  const head = document.querySelector(".site-head");
  if (head) {
    button = document.createElement("button");
    button.type = "button";
    button.className = "theme-toggle";
    button.addEventListener("click", () => set(current() === "light" ? "dark" : "light", true));
    // Sits just left of the Login button.
    const right = document.createElement("div");
    right.className = "site-right";
    const account = document.getElementById("account");
    if (account) {
      account.replaceWith(right);
      right.append(button, account);
    } else {
      right.append(button);
      head.append(right);
    }
  }
  paint();
  return { current, giscusTheme };
})();
