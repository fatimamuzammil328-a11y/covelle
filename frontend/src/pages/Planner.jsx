import React, { useEffect, useRef, useState } from "react";
import HeroArt from "../components/HeroArt";
import { Link } from "react-router-dom";
import { useWardrobe } from "../context/WardrobeContext";
import { useToast } from "../context/ToastContext";
import ScoreRing from "../components/ScoreRing";
import { Lock, Shuffle, Unlock, Close } from "../components/Icons";
import { OCCASIONS, ZONE_LABELS, ZONE_ORDER, getLetter } from "../data/wardrobeData";
import { api, resolveAssetUrl } from "../services/api";

const ZONE_HINTS = {
  dress: "Tunic, dress, coat…",
  shoes: "Heels, flats, sandals",
  jewellery: "Earrings, necklace…",
  bag: "Tote, clutch…",
  makeup: "Lip, cheek, eyes",
};

export default function Planner() {
  const {
    items, looks, outfit, activeSeason, isOffline, undoStack, redoStack, lockedZones,
    setOutfitPiece, clearOutfitPiece, resetOutfit, setEntireOutfit, undoDraft, redoDraft,
    toggleLockZone, surpriseMeOutfit, saveDraftLook, confirmLookWorn, getItemById, deleteLook,
  } = useWardrobe();
  const { showToast } = useToast();

  const [score, setScore] = useState(0);
  const [breakdown, setBreakdown] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [delta, setDelta] = useState({ text: "Add pieces to see your score", cls: "" });
  const [over, setOver] = useState(null);
  const [shelfZone, setShelfZone] = useState("dress");
  const [lookName, setLookName] = useState("");
  const [lookOccasion, setLookOccasion] = useState("Office");
  const [lookDate, setLookDate] = useState("");
  const [lookNotes, setLookNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const prevRef = useRef(null);
  const seqRef = useRef(0);

  useEffect(() => {
    document.title = "Outfit Builder · Covelle Digital Wardrobe";
  }, []);

  // Drop pieces from the draft that no longer exist (deleted elsewhere).
  useEffect(() => {
    if (!items.length) return;
    const next = { ...outfit };
    let changed = false;
    Object.entries(outfit).forEach(([zone, id]) => {
      if (id && !getItemById(id)) {
        next[zone] = null;
        changed = true;
      }
    });
    if (changed) setEntireOutfit(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const filled = Object.values(outfit).filter(Boolean).length;

  useEffect(() => {
    const seq = ++seqRef.current;
    if (filled === 0) {
      setScore(0);
      setBreakdown([]);
      setWarnings([]);
      setDelta({ text: "Add pieces to see your score", cls: "" });
      prevRef.current = null;
      return;
    }
    if (isOffline) {
      setScore(Math.min(98, 28 + filled * 13));
      return;
    }
    api
      .scoreDraft({ zones: outfit, occasion: lookOccasion, season: activeSeason })
      .then((res) => {
        if (seq !== seqRef.current) return;
        const target = Math.round(res.score || 0);
        setBreakdown(res.breakdown || []);
        setWarnings(res.warnings || []);
        const prev = prevRef.current;
        if (prev !== null && prev !== target) {
          const diff = target - prev;
          setDelta({ text: diff > 0 ? `▲ ${diff} points better` : `▼ ${Math.abs(diff)} points lower`, cls: diff > 0 ? "up" : "down" });
        } else if (prev === null) {
          setDelta({ text: `Scored for ${lookOccasion.toLowerCase()} · ${activeSeason}`, cls: "" });
        }
        prevRef.current = target;
        setScore(target);
      })
      .catch(() => {});
  }, [outfit, lookOccasion, activeSeason, filled, isOffline]);

  const shelfItems = items.filter((it) => it.state === "Ready" && it.zone === shelfZone);

  const save = async (e) => {
    e.preventDefault();
    if (!filled) {
      showToast("Nothing to save yet", "Add at least one piece to the outfit", "error");
      return;
    }
    setSaving(true);
    try {
      const saved = await saveDraftLook({
        name: lookName.trim() || `${lookOccasion} look`,
        occasion: lookOccasion,
        scheduled_for: lookDate || null,
        notes: lookNotes,
      });
      setLookName("");
      setLookNotes("");
      setLookDate("");
      showToast("Look saved", saved.scheduled_for ? `Planned for ${saved.scheduled_for}` : saved.name);
    } catch (err) {
      showToast("Couldn't save look", err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const wear = async (look) => {
    const ids = Object.values(look.zones || {}).filter(Boolean);
    if (!ids.length) return;
    try {
      await confirmLookWorn(ids);
      showToast("Logged as worn today", `${ids.length} pieces updated`);
    } catch (err) {
      showToast("Couldn't log wear", err.message, "error");
    }
  };

  const removeLook = async (id) => {
    try {
      await deleteLook(id);
      showToast("Look deleted", "Removed from saved looks");
    } catch (err) {
      showToast("Couldn't delete", err.message, "error");
    }
  };

  const ringColor = score >= 80 ? "var(--ok)" : score >= 65 ? "var(--ink)" : "var(--accent)";

  return (
    <>
      <section className="page-hero with-art">
        <HeroArt page="planner" />
        <div className="container">
          <div className="row">
            <div>
              <h1>Build a <em>look</em></h1>
              <p className="lede">Tap or drag pieces into the five zones. The match score updates live as you style.</p>
            </div>
            <span className="chip outline" style={{ height: 34, padding: "0 16px" }}>
              Season · {activeSeason}
            </span>
          </div>
        </div>
      </section>

      <section className="container sec-tight">
        <div className="planner">
          <div>
            <div className="board">
              {ZONE_ORDER.map((zone) => {
                const item = outfit[zone] ? getItemById(outfit[zone]) : null;
                const locked = !!lockedZones[zone];
                return (
                  <div
                    key={zone}
                    className={`zone z-${zone} ${item ? "filled" : ""} ${over === zone ? "over" : ""}`}
                    onDragOver={(e) => { e.preventDefault(); setOver(zone); }}
                    onDragLeave={() => setOver(null)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setOver(null);
                      const id = e.dataTransfer.getData("text/item-id");
                      const z = e.dataTransfer.getData("text/item-zone");
                      if (id && z === zone) setOutfitPiece(zone, id);
                      else if (id) showToast("Wrong spot", `That piece goes in ${ZONE_LABELS[z]}`, "error");
                    }}
                    onClick={() => setShelfZone(zone)}
                  >
                    <div className="z-head">
                      <span>{ZONE_LABELS[zone]}</span>
                      <span style={{ display: "flex", gap: 6, background: "transparent", padding: 0 }}>
                        {item && (
                          <button type="button" title="Remove" onClick={(e) => { e.stopPropagation(); clearOutfitPiece(zone); }}>
                            <Close />
                          </button>
                        )}
                        <button
                          type="button"
                          title={locked ? "Unlock (shuffle can change it)" : "Lock (shuffle keeps it)"}
                          className={locked ? "locked" : ""}
                          onClick={(e) => { e.stopPropagation(); toggleLockZone(zone); }}
                        >
                          {locked ? <Lock /> : <Unlock />}
                        </button>
                      </span>
                    </div>
                    {item ? (
                      <>
                        {item.image ? (
                          <img key={item.id} src={resolveAssetUrl(item.image)} alt={item.name} onError={(e) => (e.currentTarget.style.display = "none")} />
                        ) : (
                          <div className="z-empty"><b>{getLetter(item.name)}</b></div>
                        )}
                        <div className="z-foot">
                          <b>{item.name}</b>
                          <small>
                            {item.color} · {item.occasion}
                            {item.category !== "jewellery" && item.season !== activeSeason ? ` · ${item.season} piece` : ""}
                          </small>
                        </div>
                      </>
                    ) : (
                      <div className="z-empty">
                        <div>
                          <b>{ZONE_LABELS[zone]}</b>
                          {ZONE_HINTS[zone]}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "18px 0 36px" }}>
              <button className="btn btn-outline btn-sm" onClick={() => { surpriseMeOutfit(); showToast("Shuffled", "Locked pieces stayed put"); }}>
                <Shuffle /> Shuffle
              </button>
              <button className="btn btn-ghost btn-sm" disabled={!undoStack.length} onClick={undoDraft}>Undo</button>
              <button className="btn btn-ghost btn-sm" disabled={!redoStack.length} onClick={redoDraft}>Redo</button>
              <button className="btn btn-ghost btn-sm" disabled={!filled} onClick={resetOutfit}>Clear</button>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap", marginBottom: 14 }}>
                <h4>Your pieces</h4>
                <span className="tiny muted">Tap to add · drag onto a zone</span>
              </div>
              <div className="shelf-tabs">
                {ZONE_ORDER.map((z) => (
                  <button key={z} className={`pill-filter ${shelfZone === z ? "active" : ""}`} style={{ height: 34 }} onClick={() => setShelfZone(z)}>
                    {ZONE_LABELS[z]}
                  </button>
                ))}
              </div>
              {shelfItems.length === 0 ? (
                <div className="empty" style={{ padding: 32 }}>
                  No {ZONE_LABELS[shelfZone].toLowerCase()} pieces yet.{" "}
                  <Link className="link" to="/closet?add=1">Add one</Link>
                </div>
              ) : (
                <div className="shelf">
                  {shelfItems.map((it) => {
                    const on = outfit[it.zone] === it.id;
                    return (
                      <button
                        key={it.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData("text/item-id", it.id);
                          e.dataTransfer.setData("text/item-zone", it.zone);
                        }}
                        className={`shelf-it ${on ? "on" : ""}`}
                        onClick={() => (on ? clearOutfitPiece(it.zone) : setOutfitPiece(it.zone, it.id))}
                      >
                        <span className="ph">
                          {it.image && <img src={resolveAssetUrl(it.image)} alt={it.name} onError={(e) => (e.currentTarget.style.display = "none")} />}
                          {on && <span className="chk">✓</span>}
                        </span>
                        <span>{it.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <aside className="stack">
            <div className="panel">
              <div style={{ display: "flex", gap: 20, alignItems: "center" }}>
                <ScoreRing value={score} size={128} stroke={9} label="Match" color={ringColor} />
                <div>
                  <h4>Outfit score</h4>
                  <p className="small muted" style={{ margin: "4px 0 8px" }}>{filled} of 5 zones styled</p>
                  <span className={`delta ${delta.cls}`}>{delta.text}</span>
                </div>
              </div>
              {breakdown.length > 0 && (
                <div className="score-bars" style={{ marginTop: 18 }}>
                  {breakdown.map((b) => (
                    <div key={b.criterion}>
                      <div className="h">
                        <span>{b.criterion}</span>
                        <b>{Math.round(b.raw_score)}</b>
                      </div>
                      <div className="meter"><i style={{ width: `${b.raw_score}%` }} /></div>
                    </div>
                  ))}
                </div>
              )}
              {warnings.length > 0 && (
                <div className="panel soft" style={{ marginTop: 18, padding: 14 }}>
                  {warnings.slice(0, 3).map((w, i) => (
                    <p key={i} className="tiny" style={{ color: "var(--accent)" }}>• {w}</p>
                  ))}
                </div>
              )}
            </div>

            {!isOffline && (
              <form className="panel" onSubmit={save}>
                <h4>Save this look</h4>
                <p className="sub">Saving won't change wear counts until you mark it worn.</p>
                <div className="stack">
                  <input className="input" placeholder="Name, e.g. Friday presentation" value={lookName} onChange={(e) => setLookName(e.target.value)} />
                  <div className="form-grid">
                    <select className="select" value={lookOccasion} onChange={(e) => setLookOccasion(e.target.value)} aria-label="Occasion">
                      {OCCASIONS.map((o) => <option key={o}>{o}</option>)}
                    </select>
                    <input className="input" type="date" value={lookDate} onChange={(e) => setLookDate(e.target.value)} aria-label="Plan for date" />
                  </div>
                  <input className="input" placeholder="Notes (optional)" value={lookNotes} onChange={(e) => setLookNotes(e.target.value)} />
                  <button type="submit" className="btn btn-primary btn-block" disabled={saving || !filled}>
                    {saving ? "Saving…" : "Save look"}
                  </button>
                </div>
              </form>
            )}

            <div className="panel">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h4>Saved looks</h4>
                <span className="chip">{looks.length}</span>
              </div>
              {looks.length === 0 ? (
                <p className="small muted" style={{ marginTop: 10 }}>Your saved and planned looks will appear here.</p>
              ) : (
                <div style={{ maxHeight: 460, overflowY: "auto", marginTop: 6 }}>
                  {looks.map((lk) => (
                    <div key={lk.id} className="look-row">
                      <div className="thumbs">
                        {(lk.pieces || []).slice(0, 4).map((p) => (
                          <img key={p.id} src={resolveAssetUrl(p.image)} alt={p.name} title={p.name} />
                        ))}
                      </div>
                      <div>
                        <b style={{ fontWeight: 500 }}>{lk.name}</b>
                        <div className="tiny muted">
                          {lk.occasion} · {Math.round(lk.score)} match{lk.scheduled_for ? ` · ${lk.scheduled_for}` : ""}
                        </div>
                        <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                          <button className="btn btn-xs btn-outline" onClick={() => { setEntireOutfit(lk.zones); showToast("Loaded", lk.name); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                            Load
                          </button>
                          {!isOffline && (
                            <>
                              <button className="btn btn-xs btn-primary" onClick={() => wear(lk)}>Wore it</button>
                              <button className="btn btn-xs btn-ghost text-danger" onClick={() => removeLook(lk.id)}>Delete</button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </section>
    </>
  );
}
