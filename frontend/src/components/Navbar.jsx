import React, { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useWardrobe } from "../context/WardrobeContext";
import { useToast } from "../context/ToastContext";
import { api } from "../services/api";
import Modal from "./Modal";
import { Bell, Menu, Search } from "./Icons";
import Brand, { BRAND_FULL } from "./Brand";
import { HERO_IMAGES, imageFromKey } from "../data/wardrobeData";
import { resolveAssetUrl } from "../services/api";

const LINKS = [
  { to: "/", label: "Home", note: "Welcome", end: true },
  { to: "/closet", label: "Digital Closet", note: "All your pieces" },
  { to: "/planner", label: "Outfit Builder", note: "Mix & match" },
  { to: "/stylist", label: "AI Stylist", note: "Get styled" },
  { to: "/trends", label: "Insights", note: "Wear & reminders" },
  { to: "/contact", label: "Contact", note: "Write to us" },
];

function AuthModal() {
  const { authOpen, closeAuth, account, isDemo, signIn, registerAccount, signOut } = useWardrobe();
  const { showToast } = useToast();
  const [mode, setMode] = useState("login");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (authOpen) setMode(account && !isDemo ? "account" : "login");
  }, [authOpen, account, isDemo]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "login") {
        await signIn(login, password);
        showToast("Welcome back", "Your wardrobe is loaded");
      } else if (mode === "register") {
        await registerAccount(login, password, name);
        showToast("Account created", "Start by adding your first piece");
      } else if (mode === "reset") {
        await api.resetPassword({ login, new_password: password });
        showToast("Password updated", "You can sign in now");
        setMode("login");
        setPassword("");
        return;
      }
      setPassword("");
      closeAuth();
    } catch (err) {
      showToast("Couldn't sign in", err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={authOpen} onClose={closeAuth} wide label="Account">
      <div className="modal-split">
        <div className="side">
          <img src={HERO_IMAGES.auth} alt="" onError={(e) => (e.currentTarget.style.display = "none")} />
        </div>
        <div className="modal-body">
          <span className="eyebrow">{BRAND_FULL}</span>
          {mode === "account" ? (
            <>
              <h3 style={{ marginTop: 10 }}>Hello, {account?.display_name}</h3>
              <p className="muted small" style={{ marginTop: 8 }}>
                Signed in as <b>{account?.login}</b>
              </p>
              <div className="stack" style={{ marginTop: 28 }}>
                <Link to="/account" className="btn btn-outline btn-block" onClick={closeAuth}>
                  Account &amp; settings
                </Link>
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={async () => {
                    await signOut();
                    closeAuth();
                    showToast("Signed out", "You're now browsing the demo wardrobe");
                  }}
                >
                  Sign out
                </button>
              </div>
            </>
          ) : (
            <>
              <h3 style={{ marginTop: 10 }}>
                {mode === "register" ? "Create your wardrobe" : mode === "reset" ? "Reset password" : "Sign in"}
              </h3>
              {isDemo && (
                <p className="small muted" style={{ marginTop: 8 }}>
                  You're exploring the demo wardrobe. Create an account to keep your own pieces private.
                </p>
              )}
              <div className="auth-tabs">
                <button type="button" className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>
                  Sign in
                </button>
                <button type="button" className={mode === "register" ? "active" : ""} onClick={() => setMode("register")}>
                  Register
                </button>
              </div>
              <form onSubmit={submit} className="stack">
                {mode === "register" && (
                  <div className="field">
                    <label htmlFor="au-name">Your name</label>
                    <input id="au-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Ayesha" />
                  </div>
                )}
                <div className="field">
                  <label htmlFor="au-login">Email</label>
                  <input id="au-login" className="input" required value={login} onChange={(e) => setLogin(e.target.value)} placeholder="you@example.com" autoComplete="username" />
                </div>
                <div className="field">
                  <label htmlFor="au-pass">{mode === "reset" ? "New password" : "Password"}</label>
                  <input
                    id="au-pass"
                    className="input"
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    autoComplete={mode === "login" ? "current-password" : "new-password"}
                  />
                </div>
                <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                  {busy ? "Please wait…" : mode === "register" ? "Create account" : mode === "reset" ? "Update password" : "Sign in"}
                </button>
              </form>
              <div className="small muted" style={{ marginTop: 18, display: "flex", gap: 16, flexWrap: "wrap" }}>
                {mode !== "reset" ? (
                  <button type="button" className="link" onClick={() => setMode("reset")}>
                    Forgot password?
                  </button>
                ) : (
                  <button type="button" className="link" onClick={() => setMode("login")}>
                    Back to sign in
                  </button>
                )}
              </div>
              <p className="tiny muted" style={{ marginTop: 18 }}>
                Demo login: owner@wardrobe.os / wardrobe123
              </p>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

export default function Navbar() {
  const { account, isDemo, reminders, isOffline, wsConnected, openAuth } = useWardrobe();
  const [scrolled, setScrolled] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => setDrawerOpen(false), [location.pathname]);

  // Notifications: remember which reminders were already seen so the badge clears.
  const SEEN_KEY = "covelle_seen_reminders";
  const [seen, setSeen] = useState(() => {
    try { return JSON.parse(localStorage.getItem(SEEN_KEY) || "[]"); } catch { return []; }
  });
  const [bellOpen, setBellOpen] = useState(false);
  const bellRef = useRef(null);
  const list = reminders || [];
  const unseen = list.filter((r) => !seen.includes(r.id)).length;
  const markSeen = () => {
    const ids = list.map((r) => r.id);
    if (ids.every((id) => seen.includes(id))) return;
    setSeen(ids);
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(ids)); } catch { /* storage full or blocked */ }
  };
  useEffect(() => {
    if (location.pathname === "/trends") markSeen();
    setBellOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, list.length]);
  useEffect(() => {
    if (!bellOpen) return;
    markSeen();
    const close = (e) => { if (bellRef.current && !bellRef.current.contains(e.target)) setBellOpen(false); };
    const esc = (e) => e.key === "Escape" && setBellOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bellOpen]);

  const initial = (account?.display_name || "W").trim().charAt(0).toUpperCase();

  return (
    <>
      {isOffline && (
        <div className="offline-bar">
          Can't reach the wardrobe server, so you're seeing a read-only sample. Start the backend and refresh.
        </div>
      )}
      <header className={`header ${scrolled ? "scrolled" : ""}`}>
        <div className="container header-inner">
          <button className="icon-btn burger" aria-label="Open menu" onClick={() => setDrawerOpen(true)}>
            <Menu />
          </button>
          <Brand />
          <nav className="nav-left" aria-label="Main">
            {LINKS.map((l) => (
              <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
                {l.label}
                {l.to === "/trends" && unseen > 0 && <span className="count">{unseen}</span>}
              </NavLink>
            ))}
          </nav>
          <div className="nav-right">
            <button className="icon-btn hide-sm" aria-label="Search closet" onClick={() => navigate("/closet?focus=search")}>
              <Search />
            </button>
            <div className="bell-wrap" ref={bellRef}>
              <button
                className={`icon-btn ${bellOpen ? "on" : ""}`}
                aria-label="Notifications"
                aria-expanded={bellOpen}
                onClick={() => setBellOpen((o) => !o)}
              >
                <Bell />
                {unseen > 0 && <span className="badge-n">{unseen}</span>}
              </button>
              {bellOpen && (
                <div className="bell-panel" role="dialog" aria-label="Notifications">
                  <div className="bell-head">
                    <b>Notifications</b>
                    <small>{list.length ? `${list.length} piece(s) waiting to be worn` : "You're all caught up"}</small>
                  </div>
                  {list.length === 0 ? (
                    <p className="bell-empty">Nothing has been left unworn for too long.</p>
                  ) : (
                    <ul className="bell-list">
                      {list.slice(0, 6).map((r) => {
                        const s = r.suggested_look || {};
                        const anchor = (s.pieces || []).find((p) => p.id === r.item_id) || (s.pieces || [])[0];
                        return (
                          <li key={r.id}>
                            <Link to="/trends#reminders" onClick={() => setBellOpen(false)}>
                              {anchor && <img src={resolveAssetUrl(imageFromKey(anchor.image_key))} alt="" />}
                              <span>
                                <b>{s.anchor_name || anchor?.name || "A forgotten piece"}</b>
                                <small>Unworn {s.days_inactive || 30} days · a look is ready</small>
                              </span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <Link to="/trends#reminders" className="bell-all" onClick={() => setBellOpen(false)}>
                    See all in Insights
                  </Link>
                </div>
              )}
            </div>
            <button className="account-btn" onClick={openAuth} aria-label="Account">
              <span className="avatar">
                {initial}
                {wsConnected && <i className="live" title="Live sync on" />}
              </span>
              <span className="nm">{isOffline ? "Offline" : isDemo ? "Sign in" : account?.display_name || "Account"}</span>
            </button>
          </div>
        </div>
      </header>

      <div className={`overlay ${drawerOpen ? "open" : ""}`} onClick={() => setDrawerOpen(false)} />
      <aside className={`drawer ${drawerOpen ? "open" : ""}`} aria-label="Menu">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
          <Brand to={null} />
          <button className="btn btn-ghost btn-sm" onClick={() => setDrawerOpen(false)}>Close</button>
        </div>
        {LINKS.map((l) => (
          <Link key={l.to} className="drawer-link" to={l.to}>
            {l.label} <small>{l.note}</small>
          </Link>
        ))}
        <Link className="drawer-link" to="/stylist?tab=profile">Colour profile <small>Your shades</small></Link>
        <Link className="drawer-link" to="/account">Account <small>Settings</small></Link>
        <div style={{ marginTop: "auto", paddingTop: 24 }} className="small muted">
          {account?.login ? `Signed in as ${account.login}` : "Not signed in"}
        </div>
      </aside>

      <AuthModal />
    </>
  );
}
