// Top bar: the site name and the Login button (or who you're signed in as).
// Sign-in is the same one the comment tools use; the token stays in this browser.

const forumAuth = (() => {
  const TOKEN = "forum_token";
  const USER = "forum_user"; // { login, avatar }, cached so the bar doesn't flicker on each page
  const GITHUB_MARK = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>';

  // The comment box (giscus) has its own GitHub sign-in, kept in this site's storage
  // under "giscus-session". Login signs in to both, one after the other.
  const GISCUS_SESSION = "giscus-session";
  const cleanUrl = () => {
    const url = new URL(location.href);
    url.searchParams.delete("giscus");
    url.hash = "";
    return url.toString();
  };

  // Back from giscus's sign-in: ?giscus=<session>. Board pages' giscus script would
  // also save this, but other pages don't load it, so save it here.
  const giscusSession = new URL(location.href).searchParams.get("giscus");
  if (giscusSession) {
    localStorage.setItem(GISCUS_SESSION, JSON.stringify(giscusSession));
    history.replaceState(null, "", cleanUrl());
  }

  // Back from the forum's sign-in: #forum_token=<token>.
  const match = location.hash.match(/forum_token=([^&]+)/);
  if (match) {
    localStorage.setItem(TOKEN, match[1]);
    localStorage.removeItem(USER);
    history.replaceState(null, "", cleanUrl());
  }

  // Keep the two sign-ins together. GitHub remembers both apps, so each hop is a quick
  // redirect. Only tried once per tab, so a cancelled sign-in can't loop.
  if (giscusSession && !localStorage.getItem(TOKEN)) {
    // Just signed in through the comment box: sign in to the site as well.
    location.replace(`${AUTH_URL}/login?return=${encodeURIComponent(cleanUrl())}`);
  } else if (localStorage.getItem(TOKEN) && !localStorage.getItem(GISCUS_SESSION) && !sessionStorage.getItem("forum_linking")) {
    // Signed in to the site, not the comment box: sign in to the comment box.
    sessionStorage.setItem("forum_linking", "1");
    location.replace(`https://giscus.app/api/oauth/authorize?redirect_uri=${encodeURIComponent(cleanUrl())}`);
  }

  const slot = document.getElementById("account");
  const readUser = () => { try { return JSON.parse(localStorage.getItem(USER)); } catch { return null; } };

  function signIn() {
    sessionStorage.removeItem("forum_linking"); // a fresh Login always signs in to comments too
    location.href = `${AUTH_URL}/login?return=${encodeURIComponent(location.href.split("#")[0])}`;
  }

  function signOut() {
    localStorage.removeItem(TOKEN);
    localStorage.removeItem(USER);
    localStorage.removeItem(GISCUS_SESSION); // sign out of the comment box too
    sessionStorage.removeItem("forum_linking");
    location.reload();
  }

  function render() {
    if (!slot) return;
    const token = localStorage.getItem(TOKEN);
    const user = readUser();
    if (!token) {
      const login = document.createElement("button");
      login.type = "button";
      login.className = "login";
      login.innerHTML = `${GITHUB_MARK}<span>Login</span>`;
      login.addEventListener("click", signIn);
      slot.replaceChildren(login);
      return;
    }
    const who = document.createElement("span");
    who.className = "who";
    if (user?.avatar) {
      const img = document.createElement("img");
      img.src = `${user.avatar}${user.avatar.includes("?") ? "&" : "?"}s=40`;
      img.alt = "";
      img.width = img.height = 20;
      img.addEventListener("error", () => img.remove());
      who.append(img);
    }
    const name = document.createElement("span");
    name.textContent = user?.login || "Signed in";
    who.append(name);
    const out = document.createElement("button");
    out.type = "button";
    out.className = "quiet";
    out.textContent = "Sign out";
    out.addEventListener("click", signOut);
    slot.replaceChildren(who, out);
  }

  // Check the sign-in is still good and get the name and avatar.
  async function refresh() {
    const token = localStorage.getItem(TOKEN);
    if (!token) return;
    try {
      const response = await fetch(`${AUTH_URL}/me`, { headers: { Authorization: `bearer ${token}` } });
      if (response.status === 401) {
        localStorage.removeItem(TOKEN);
        localStorage.removeItem(USER);
      } else if (response.ok) {
        localStorage.setItem(USER, JSON.stringify(await response.json()));
      }
    } catch {}
    render();
  }

  render();
  refresh();
  return { signIn, signOut, render };
})();
