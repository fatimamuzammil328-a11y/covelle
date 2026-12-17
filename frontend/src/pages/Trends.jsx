import React, { useEffect, useMemo, useState } from "react";
import HeroArt from "../components/HeroArt";
import { Link, useNavigate } from "react-router-dom";
import { useWardrobe } from "../context/WardrobeContext";
import { useToast } from "../context/ToastContext";
import ScoreRing from "../components/ScoreRing";
import { ZONE_ORDER, imageFromKey } from "../data/wardrobeData";
import { api, resolveAssetUrl } from "../services/api";

export default function Trends() {
  const { items, looks, reminders, setReminders, setEntireOutfit, activeSeason, isOffline, refreshWorkspace } = useWardrobe();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [animated, setAnimated] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    document.title = "Insights · Covelle Digital Wardrobe";
  }, []);

  useEffect(() => {
    if (isOffline) return undefined;
    let alive = true;
    api
      .getTrends(activeSeason)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setTimeout(() => alive && setAnimated(true), 80);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [items, activeSeason, isOffline]);

  const mostWorn = useMemo(() => [...items].filter((i) => i.wear_count > 0).sort((a, b) => b.wear_count - a.wear_count).slice(0, 5), [items]);
  const forgotten = useMemo(() => [...items].filter((i) => i.state === "Ready").sort((a, b) => b.worn_days_ago - a.worn_days_ago).slice(0, 5), [items]);

  const runCheck = async () => {
    setChecking(true);
    try {
      const fresh = await api.checkReminders();
      setReminders(fresh);
      showToast("Check complete", `${fresh.length} piece(s) waiting to be worn again`);
      if ("Notification" in window && Notification.permission === "granted" && fresh.length) {
        new Notification("Covelle Digital Wardrobe", { body: `You have ${fresh.length} forgotten piece(s) ready to style.` });
      }
    } catch (err) {
      showToast("Check failed", err.message, "error");
    } finally {
      setChecking(false);
    }
  };

  const schedule = async (rem) => {
    try {
      const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
      await api.scheduleReminder(rem.id, tomorrow);
      setReminders((p) => p.filter((r) => r.id !== rem.id));
      await refreshWorkspace();
      showToast("Planned for tomorrow", "Find it under saved looks in the builder");
    } catch (err) {
      showToast("Couldn't schedule", err.message, "error");
    }
  };

  const dismiss = async (id) => {
    try {
      await api.dismissReminder(id);
      setReminders((p) => p.filter((r) => r.id !== id));
      showToast("Dismissed", "We'll remind you again later");
    } catch (err) {
      showToast("Couldn't dismiss", err.message, "error");
    }
  };

  const kpis = [
    { v: items.length, l: "Pieces", n: `${items.filter((i) => i.category === "jewellery" || i.season === activeSeason).length} ready for ${activeSeason.toLowerCase()}` },
    { v: items.filter((i) => i.state === "Ready").length, l: "Ready to wear", n: "Tagged and in rotation" },
    { v: items.filter((i) => i.state === "Review").length, l: "Need a tag check", n: "Confirm colour or type in Digital Closet" },
    { v: data?.confirmed_wear_events ?? "–", l: "Times worn", n: "Only confirmed wears count" },
    { v: looks.length, l: "Saved looks", n: `${looks.filter((l) => l.scheduled_for).length} planned ahead` },
    { v: reminders.length, l: "Forgotten pieces", n: "Unworn past your reminder window" },
  ];

  return (
    <>
      <section className="page-hero with-art">
        <HeroArt page="insights" />
        <div className="container">
          <div className="row">
            <div>
              <h1>Wear <em>insights</em></h1>
              <p className="lede">What you love, what you forget, and how balanced your wardrobe is this {activeSeason.toLowerCase()}.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="container sec-tight">
        <div className="kpis">
          {kpis.map((k) => (
            <div key={k.l} className="kpi">
              <small>{k.l}</small>
              <b style={{ marginTop: 10 }}>{k.v}</b>
              <div className="note">{k.n}</div>
            </div>
          ))}
        </div>

        {!data && !isOffline ? (
          <div className="dash">
            {[8, 4, 6, 6].map((c, i) => <div key={i} className={`c${c} skeleton`} style={{ height: 300 }} />)}
          </div>
        ) : data ? (
          <div className="dash">
            <div className="panel c8">
              <h4>Category usage</h4>
              <p className="sub">How much each part of your wardrobe gets worn</p>
              <div className="gauges">
                {data.gauges.map((g) => (
                  <div key={g.label} className="gauge">
                    <ScoreRing value={animated ? g.val : 0} size={100} stroke={7} label="" color={g.color} fontSize={26} />
                    <span>{g.label} · {g.confirmed_wears} wears</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="panel c4">
              <h4>Colour story</h4>
              <p className="sub">Your most worn shades</p>
              {data.colors.map((c) => (
                <div key={c.name} className="bar-row">
                  <span className="lbl"><i className="dot" style={{ background: c.dot }} />{c.name}</span>
                  <span className="bar"><i style={{ background: c.dot, width: animated ? `${c.w}%` : 0 }} /></span>
                  <span className="pct">{c.pct}</span>
                </div>
              ))}
            </div>
            <div className="panel c6">
              <h4>Season readiness</h4>
              <p className="sub">How prepared your closet is for each season</p>
              {data.seasons.map((s) => (
                <div key={s.season} className="bar-row">
                  <span className="lbl">{s.season}{s.season === activeSeason ? " ●" : ""}</span>
                  <span className="bar"><i style={{ background: s.grad, width: animated ? `${s.w}%` : 0 }} /></span>
                  <span className="pct">{s.pct}</span>
                </div>
              ))}
            </div>
            <div className="panel c6">
              <h4>Occasion coverage</h4>
              <p className="sub">Readiness score per occasion (out of 100)</p>
              <div className="occ-grid">
                {data.occasions.map((o) => (
                  <div key={o.label} className="occ">
                    <b>{o.count}</b>
                    <small>{o.label}</small>
                  </div>
                ))}
              </div>
            </div>
            <div className="panel c6">
              <h4>Most loved</h4>
              <p className="sub">Your most worn pieces</p>
              {mostWorn.length === 0 ? <p className="small muted">Log a look as worn to see this.</p> : mostWorn.map((it) => (
                <div key={it.id} style={{ display: "grid", gridTemplateColumns: "44px 1fr auto", gap: 14, alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                  <img src={resolveAssetUrl(it.image)} alt="" style={{ width: 44, height: 56, objectFit: "cover", background: "var(--stone)" }} />
                  <span className="small">{it.name}</span>
                  <span className="chip">{it.wear_count}×</span>
                </div>
              ))}
            </div>
            <div className="panel c6">
              <h4>Waiting in the back</h4>
              <p className="sub">Pieces you haven't worn in the longest time</p>
              {forgotten.map((it) => (
                <div key={it.id} style={{ display: "grid", gridTemplateColumns: "44px 1fr auto", gap: 14, alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                  <img src={resolveAssetUrl(it.image)} alt="" style={{ width: 44, height: 56, objectFit: "cover", background: "var(--stone)" }} />
                  <span className="small">{it.name}</span>
                  <span className="chip accent">{it.worn_days_ago}d</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <section className="container sec-tight" id="reminders" style={{ scrollMarginTop: 100 }}>
        <div className="sec-head">
          <div>
            <span className="eyebrow">Rediscover</span>
            <h2>Pieces that miss <em>you</em></h2>
            <p className="lede">Each forgotten piece comes with a ready-made look from your closet. Plan it for tomorrow in one tap.</p>
          </div>
          {!isOffline && (
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {"Notification" in window && Notification.permission === "default" && (
                <button className="btn btn-outline btn-sm" onClick={() => Notification.requestPermission()}>
                  Turn on alerts
                </button>
              )}
              <button className="btn btn-primary btn-sm" disabled={checking} onClick={runCheck}>
                {checking ? "Checking…" : "Check my closet"}
              </button>
            </div>
          )}
        </div>
        {reminders.length === 0 ? (
          <div className="empty"><b>All caught up</b>Nothing has been left unworn for too long.</div>
        ) : (
          <div className="rem-grid">
            {reminders.map((rem, i) => {
              const s = rem.suggested_look || {};
              const ps = [...(s.pieces || [])].sort((a, b) => ZONE_ORDER.indexOf(a.zone) - ZONE_ORDER.indexOf(b.zone));
              const anchor = ps.find((p) => p.id === rem.item_id);
              const ordered = anchor ? [anchor, ...ps.filter((p) => p.id !== anchor.id)] : ps;
              return (
                <div key={rem.id} className="rem-card" style={{ animationDelay: `${Math.min(i, 8) * 0.06}s` }}>
                  <div className="imgs">
                    {ordered.slice(0, 5).map((p) => (
                      <img key={p.id} src={resolveAssetUrl(imageFromKey(p.image_key))} alt={p.name} />
                    ))}
                  </div>
                  <div className="bd">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
                      <span className="chip accent">Unworn {s.days_inactive || 30} days</span>
                      <span className="tiny muted">{Math.round(s.score || 0)} match</span>
                    </div>
                    <h4>{s.anchor_name}</h4>
                    <p className="tiny muted">
                      Style it with {ordered.filter((p) => p.id !== rem.item_id).map((p) => p.name.toLowerCase()).slice(0, 3).join(", ")}.
                    </p>
                  </div>
                  <div className="acts">
                    {!isOffline && <button className="btn btn-primary btn-sm" style={{ flex: 1 }} onClick={() => schedule(rem)}>Plan for tomorrow</button>}
                    <button className="btn btn-outline btn-sm" onClick={() => { if (s.zones) setEntireOutfit(s.zones); navigate("/planner"); }}>
                      Open
                    </button>
                    {!isOffline && <button className="btn btn-ghost btn-sm" onClick={() => dismiss(rem.id)}>Dismiss</button>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}
