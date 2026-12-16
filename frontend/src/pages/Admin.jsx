import React, { useEffect, useState } from "react";
import HeroArt from "../components/HeroArt";
import { Link, useLocation } from "react-router-dom";
import { useWardrobe } from "../context/WardrobeContext";
import { useToast } from "../context/ToastContext";
import { CATEGORY_META, SEASONS } from "../data/wardrobeData";
import { api, resolveAssetUrl, setAuthToken } from "../services/api";

const PANELS = [
  { id: "overview", label: "Overview" },
  { id: "inventory", label: "Inventory" },
  { id: "settings", label: "Settings" },
];

export default function Admin() {
  const {
    account, isDemo, items, looks, reminders, colourProfile, activeSeason, isOffline, dbBackend,
    deleteItem, setActiveSeason, refreshWorkspace, openAuth, signOut,
  } = useWardrobe();
  const { showToast } = useToast();
  const location = useLocation();
  const [panel, setPanel] = useState(() => {
    const h = location.hash.replace("#", "");
    return PANELS.some((p) => p.id === h) ? h : "overview";
  });
  const [threshold, setThreshold] = useState(account?.threshold_days || 30);
  const [confirmId, setConfirmId] = useState(null);
  const [confirmAccount, setConfirmAccount] = useState(false);
  const [filter, setFilter] = useState("");

  useEffect(() => {
    document.title = "Account · Covelle Digital Wardrobe";
  }, []);
  useEffect(() => {
    if (account?.threshold_days) setThreshold(account.threshold_days);
  }, [account?.threshold_days]);
  useEffect(() => {
    const h = location.hash.replace("#", "");
    if (PANELS.some((p) => p.id === h)) setPanel(h);
  }, [location.hash]);

  const go = (id) => {
    setPanel(id);
    window.history.replaceState(null, "", `#${id}`);
  };

  const saveThreshold = async (e) => {
    e.preventDefault();
    try {
      const res = await api.updateThreshold(Number(threshold));
      await refreshWorkspace();
      showToast("Saved", `We'll flag pieces unworn for ${res.threshold_days} days`);
    } catch (err) {
      showToast("Couldn't save", err.message, "error");
    }
  };

  const removeItem = async (it) => {
    try {
      await deleteItem(it.id);
      setConfirmId(null);
      showToast("Removed", it.name);
    } catch (err) {
      showToast("Couldn't remove", err.message, "error");
    }
  };

  const deleteAccount = async () => {
    try {
      await api.deleteAccount();
      setAuthToken("");
      await signOut();
      showToast("Account deleted", "All your data has been removed");
    } catch (err) {
      showToast("Couldn't delete account", err.message, "error");
    }
  };

  const byCat = items.reduce((a, i) => ({ ...a, [i.category]: (a[i.category] || 0) + 1 }), {});
  const shown = items.filter((i) => !filter || i.name.toLowerCase().includes(filter.toLowerCase()));

  return (
    <>
      <section className="page-hero with-art">
        <HeroArt page="account" />
        <div className="container">
          <div className="row">
            <div>
              <h1>Hello, <em>{account?.display_name || "there"}</em></h1>
              <p className="lede">{isDemo ? "You're using the demo wardrobe. Create an account to start your own." : account?.login}</p>
            </div>
            {isDemo ? (
              <button className="btn btn-primary" onClick={openAuth}>Sign in or register</button>
            ) : (
              <button className="btn btn-outline" onClick={async () => { await signOut(); showToast("Signed out", "Back to the demo wardrobe"); }}>
                Sign out
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="container sec-tight">
        <div className="acct">
          <nav className="acct-nav">
            {PANELS.map((p) => (
              <button key={p.id} className={panel === p.id ? "active" : ""} onClick={() => go(p.id)}>
                {p.label}
                {p.id === "inventory" && <span>{items.length}</span>}
              </button>
            ))}
          </nav>

          <div>
            {panel === "overview" && (
              <div className="stack">
                <div className="kpis">
                  <div className="kpi"><small>Pieces</small><b>{items.length}</b></div>
                  <div className="kpi"><small>Ready</small><b>{items.filter((i) => i.state === "Ready").length}</b></div>
                  <div className="kpi"><small>Saved looks</small><b>{looks.length}</b></div>
                  <div className="kpi"><small>Reminders</small><b>{reminders.length}</b></div>
                </div>
                <div className="form-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20 }}>
                  <div className="panel">
                    <h4>Profile</h4>
                    <div style={{ marginTop: 12 }}>
                      <div className="kv"><span>Name</span><b>{account?.display_name}</b></div>
                      <div className="kv"><span>Email</span><b>{account?.login}</b></div>
                      <div className="kv"><span>Colour profile</span><b style={{ textTransform: "capitalize" }}>{colourProfile?.enabled ? colourProfile.profile : <Link className="link" to="/stylist?tab=profile">Set up</Link>}</b></div>
                      <div className="kv"><span>Reminder window</span><b>{account?.threshold_days || 30} days</b></div>
                    </div>
                  </div>
                  <div className="panel">
                    <h4>Wardrobe mix</h4>
                    <div style={{ marginTop: 12 }}>
                      {Object.entries(CATEGORY_META).map(([k, m]) => (
                        <div key={k} className="bar-row" style={{ gridTemplateColumns: "100px 1fr 30px" }}>
                          <span className="lbl">{m.label}</span>
                          <span className="bar"><i style={{ background: "var(--ink)", width: `${items.length ? ((byCat[k] || 0) / items.length) * 100 : 0}%` }} /></span>
                          <span className="pct">{byCat[k] || 0}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {panel === "inventory" && (
              <div className="panel" style={{ padding: 0 }}>
                <div style={{ padding: 20, display: "flex", gap: 12, justifyContent: "space-between", flexWrap: "wrap", alignItems: "center" }}>
                  <input className="input round" style={{ maxWidth: 320 }} placeholder="Filter by name…" value={filter} onChange={(e) => setFilter(e.target.value)} />
                  <Link to="/closet?add=1" className="btn btn-primary btn-sm">Add a piece</Link>
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table className="table">
                    <thead>
                      <tr><th /><th>Piece</th><th>Category</th><th>Season</th><th>Worn</th><th>Status</th><th /></tr>
                    </thead>
                    <tbody>
                      {shown.map((it) => (
                        <tr key={it.id}>
                          <td style={{ width: 60 }}><img src={resolveAssetUrl(it.image)} alt="" /></td>
                          <td>
                            <b style={{ fontWeight: 500 }}>{it.name}</b>
                            <div className="tiny muted" style={{ display: "flex", gap: 6, alignItems: "center" }}><i className="dot" style={{ background: it.hex }} />{it.color} · {it.occasion}</div>
                          </td>
                          <td>{CATEGORY_META[it.category]?.label}</td>
                          <td>{it.season}</td>
                          <td>{it.wear_count}×</td>
                          <td><span className={`chip ${it.state === "Ready" ? "ok" : "accent"}`}>{it.state}</span></td>
                          <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                            {isOffline ? null : confirmId === it.id ? (
                              <>
                                <button className="btn btn-xs btn-primary" style={{ background: "var(--danger)", borderColor: "var(--danger)" }} onClick={() => removeItem(it)}>Remove</button>
                                <button className="btn btn-xs btn-ghost" onClick={() => setConfirmId(null)}>Cancel</button>
                              </>
                            ) : (
                              <button className="btn btn-xs btn-ghost text-danger" onClick={() => setConfirmId(it.id)}>Remove</button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {shown.length === 0 && <p className="small muted" style={{ padding: 20 }}>No pieces match.</p>}
              </div>
            )}

            {panel === "settings" && (
              <div className="stack">
                <div className="panel">
                  <h4>Styling season</h4>
                  <p className="sub">Used to score outfits and highlight in-season pieces.</p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {SEASONS.map((s) => (
                      <button key={s} className={`pill-filter ${activeSeason === s ? "active" : ""}`} onClick={() => { setActiveSeason(s); showToast("Season changed", s); }}>
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
                {!isOffline && (
                  <form className="panel" onSubmit={saveThreshold}>
                    <h4>Forgotten-piece reminders</h4>
                    <p className="sub">Remind me about pieces I haven't worn in…</p>
                    <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                      <input className="input" type="number" min={1} max={365} value={threshold} onChange={(e) => setThreshold(e.target.value)} style={{ width: 120 }} />
                      <span className="muted">days</span>
                      <button className="btn btn-primary btn-sm">Save</button>
                    </div>
                  </form>
                )}
                <div className="panel">
                  <h4>System</h4>
                  <div style={{ marginTop: 10 }}>
                    <div className="kv"><span>Server</span><b>{isOffline ? "Offline" : "Connected"}</b></div>
                    <div className="kv"><span>Database</span><b>{dbBackend === "postgresql" ? "PostgreSQL" : dbBackend === "sqlite-relational-fallback" ? "SQLite (local)" : dbBackend}</b></div>
                  </div>
                </div>
                {!isDemo && !isOffline && (
                  <div className="panel" style={{ borderColor: "rgba(155,47,47,.3)" }}>
                    <h4 className="text-danger">Delete account</h4>
                    <p className="sub">Permanently removes your account, pieces, photos and looks.</p>
                    {confirmAccount ? (
                      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                        <button className="btn btn-sm btn-primary" style={{ background: "var(--danger)", borderColor: "var(--danger)" }} onClick={deleteAccount}>Yes, delete everything</button>
                        <button className="btn btn-sm btn-ghost" onClick={() => setConfirmAccount(false)}>Cancel</button>
                      </div>
                    ) : (
                      <button className="btn btn-sm btn-outline" onClick={() => setConfirmAccount(true)}>Delete my account</button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
