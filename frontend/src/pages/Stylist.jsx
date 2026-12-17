import React, { useEffect, useRef, useState } from "react";
import HeroArt from "../components/HeroArt";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useWardrobe } from "../context/WardrobeContext";
import { useToast } from "../context/ToastContext";
import ScoreRing from "../components/ScoreRing";
import { ArrowRight, Camera, Cloud } from "../components/Icons";
import {
  SEASONS,
  STYLIST_OCCASIONS,
  ZONE_LABELS,
  ZONE_ORDER,
  imageFromKey,
  swatchFor,
} from "../data/wardrobeData";
import { api, resolveAssetUrl } from "../services/api";
import { analyzeGarment } from "../services/stylistService";

const TABS = [
  { id: "photo", label: "Style a piece" },
  { id: "looks", label: "Looks for today" },
  { id: "profile", label: "Colour profile" },
];

// The stylist keeps the last photo, its analysis and suggestions until the user clears them,
// so a trip to the Outfit Builder (or a refresh) does not wipe them.
const STYLIST_KEY = "covelle_stylist_state";
function loadStylistState() {
  try { return JSON.parse(localStorage.getItem(STYLIST_KEY)) || {}; } catch { return {}; }
}
function dataUrlToFile(dataUrl) {
  if (!dataUrl) return null;
  const [head, body] = dataUrl.split(",");
  const mime = (head.match(/data:(.*?);/) || [])[1] || "image/jpeg";
  const bin = atob(body);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new File([arr], "styled-piece.jpg", { type: mime });
}
function fileToSmallDataUrl(file, max = 1100) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      const k = Math.min(1, max / Math.max(im.width, im.height));
      const c = document.createElement("canvas");
      c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.86));
    };
    im.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    im.src = url;
  });
}

function PhotoStylist() {
  const saved = useRef(loadStylistState()).current;
  const { setEntireOutfit, uploadGarmentItem } = useWardrobe();
  const [savedPieceId, setSavedPieceId] = useState(saved.savedPieceId || null);
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [photo, setPhoto] = useState(() => dataUrlToFile(saved.photoData));
  const [preview, setPreview] = useState(saved.photoData || "");
  const [occasion, setOccasion] = useState(saved.occasion || "");
  const language = "English";
  const [notes, setNotes] = useState(saved.notes || "");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(saved.result || null);
  const [over, setOver] = useState(false);
  const resultRef = useRef(null);

  useEffect(() => {
    const state = { photoData: preview, occasion, notes, result, savedPieceId };
    try {
      localStorage.setItem(STYLIST_KEY, JSON.stringify(state));
    } catch {
      try { localStorage.setItem(STYLIST_KEY, JSON.stringify({ ...state, photoData: "" })); } catch { /* storage full */ }
    }
  }, [preview, occasion, notes, result, savedPieceId]);

  const clearAll = () => {
    setPhoto(null); setPreview(""); setOccasion(""); setNotes(""); setResult(null); setSavedPieceId(null);
    localStorage.removeItem(STYLIST_KEY);
  };

  const pick = (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("Pick an image", "Use a JPG, PNG or WebP photo", "error");
      return;
    }
    setPhoto(file);
    setSavedPieceId(null);
    setResult(null);
    fileToSmallDataUrl(file).then(setPreview).catch(() => setPreview(URL.createObjectURL(file)));
  };

  const submit = async () => {
    if (!photo) return;
    setLoading(true);
    setResult(null);
    try {
      const data = await analyzeGarment({ photo, occasion, notes, language });
      setResult(data);
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    } catch (err) {
      showToast("Stylist couldn't finish", err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  // The uploaded photo is the "Outfit" piece of every suggested look. Save it to the closet once
  // (so the builder can show and save it), then put it in the outfit slot.
  const openLook = async (zones, toastTitle = "Look sent to builder") => {
    const next = { ...(zones || {}) };
    if (photo && !next.dress) {
      try {
        let id = savedPieceId;
        if (!id) {
          const piece = await uploadGarmentItem({ photo, category: "clothing", name: result?.garment?.name || "Styled piece" });
          id = piece.id;
          setSavedPieceId(id);
        }
        next.dress = id;
      } catch (err) {
        showToast("Couldn't add your piece", err.message, "error");
      }
    }
    setEntireOutfit(next);
    showToast(toastTitle, savedPieceId || next.dress ? "Your piece is in the outfit slot and saved to your Digital Closet" : "Fine-tune it in the builder");
    navigate("/planner");
  };

  return (
    <>
      <div className="st-grid">
        <div className="stack st-side">
          <label
            className={`drop ${over ? "over" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}
          >
            {preview ? (
              <>
                <img src={preview} alt="Your garment" />
                <span className="change">Change photo</span>
              </>
            ) : (
              <span className="hint">
                <Camera />
                <b>Drop a photo here</b>
                <span className="small muted">or tap to choose · JPG, PNG, WebP</span>
              </span>
            )}
            <input type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          <div className="form-grid">
            <div className="field">
              <label>Occasion</label>
              <select className="select" value={occasion} onChange={(e) => setOccasion(e.target.value)}>
                <option value="">Any</option>
                {STYLIST_OCCASIONS.map((o) => <option key={o}>{o}</option>)}
              </select>
            </div>
          </div>
          <div className="field">
            <label>Anything we should know?</label>
            <input className="input" maxLength={300} placeholder="e.g. Modest look for a day event" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <button className="btn btn-primary btn-block" disabled={!photo || loading} onClick={submit}>
            {loading ? "Styling your piece…" : "Style this piece"} {!loading && <ArrowRight />}
          </button>
          {(preview || result) && !loading && (
            <button className="btn btn-outline btn-block" onClick={clearAll}>
              Clear and start over
            </button>
          )}
        </div>

        <div ref={resultRef} style={{ scrollMarginTop: 100 }}>
          {loading && (
            <div className="stack">
              <div className="skeleton" style={{ height: 160, borderRadius: 22 }} />
              <div className="skeleton" style={{ height: 260, borderRadius: 22 }} />
            </div>
          )}
          {!loading && !result && (
            <div className="empty" style={{ minHeight: 420, display: "grid", placeItems: "center" }}>
              <div>
                <b>Your styling appears here</b>
                Upload one garment and get three complete looks from your own closet.
              </div>
            </div>
          )}
          {!loading && result && (
            <div className="stack">
              <div className="panel dark">
                <span className="eyebrow" style={{ color: "var(--gold)" }}>Your piece</span>
                <h3 style={{ margin: "10px 0 14px" }}>{result.garment?.name}</h3>
                <div className="swatches" style={{ marginBottom: 16 }}>
                  {(result.garment?.colors || []).map((c, i) => (
                    <span key={c} className="swatch" style={{ borderColor: "rgba(255,255,255,.2)" }}>
                      <i style={{ background: result.garment?.color_hexes?.[i] || (i === 0 && result.garment?.hex) || swatchFor(c) }} />
                      {c}
                    </span>
                  ))}
                  {result.garment?.texture === "embroidered" && <span className="chip">Embroidered</span>}
                  {result.garment?.best_season && <span className="chip">{result.garment.best_season}</span>}
                </div>
                <p style={{ opacity: 0.8 }}>{result.summary}</p>
              </div>

              {(result.closet_picks || []).length > 0 && (
                <div className="panel">
                  <h4>Pulled from your closet</h4>
                  <p className="sub">These pieces pair best with your photo.</p>
                  <div className="p-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(130px, 1fr))", gap: 16 }}>
                    {result.closet_picks.map((p) => (
                      <div key={p.id} className="p-card">
                        <div className="media"><img src={resolveAssetUrl(p.image)} alt={p.name} /></div>
                        <div className="info">
                          <span className="cat">{ZONE_LABELS[p.zone]}</span>
                          <h4 style={{ fontSize: 13 }}>{p.name}</h4>
                          <span className="tiny muted">{p.why}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {!loading && result && (
        <div className="st-results">
          <div className="st-looks">
            {(result.looks || []).map((look, i) => (
              <div key={i} className="st-look" style={{ animationDelay: `${i * 0.1}s` }}>
                <div className="hd">
                  <div>
                    <span className="eyebrow">Look {i + 1} · {look.occasion}</span>
                    <h4 style={{ marginTop: 6 }}>{look.title}</h4>
                  </div>
                  {look.score != null && <ScoreRing value={look.score} size={64} stroke={5} label="" fontSize={20} />}
                </div>
                <div className="bd">
                  <p>{look.outfit}</p>
                  <dl>
                    <dt>Shoes</dt><dd>{look.shoes}</dd>
                    <dt>Bag</dt><dd>{look.bag}</dd>
                    <dt>Jewellery</dt><dd>{look.jewellery}</dd>
                    <dt>Makeup</dt><dd>{look.hair_makeup}</dd>
                  </dl>
                  {look.zones && Object.keys(look.zones).length > 0 && (
                    <button className="link" style={{ marginTop: 18 }} onClick={() => openLook(look.zones)}>
                      Open in outfit builder <ArrowRight width={14} height={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="form-grid" style={{ marginTop: 24 }}>
            <div className="panel soft">
              <h4 style={{ fontSize: 20 }}>Stylist tips</h4>
              <ul style={{ marginTop: 10 }} className="small">
                {(result.tips || []).map((t) => <li key={t} style={{ marginBottom: 6 }}>✦ {t}</li>)}
              </ul>
            </div>
            <div className="panel soft">
              <h4 style={{ fontSize: 20 }}>Avoid</h4>
              <ul style={{ marginTop: 10 }} className="small">
                {(result.avoid || []).map((t) => <li key={t} style={{ marginBottom: 6 }}>— {t}</li>)}
              </ul>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function TodayLooks() {
  const { items, activeSeason, isOffline, setEntireOutfit } = useWardrobe();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [occasion, setOccasion] = useState("Office");
  const [city, setCity] = useState(() => localStorage.getItem("wardrobe_city") || "Lahore");
  const [season, setSeason] = useState(activeSeason);
  const [anchor, setAnchor] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  const ready = items.filter((i) => i.state === "Ready");

  const run = async (e) => {
    e?.preventDefault();
    setLoading(true);
    localStorage.setItem("wardrobe_city", city);
    try {
      const res = await api.getRecommendations({ occasion, location: city, manual_season: season, anchor_item_id: anchor || null });
      setData(res);
    } catch (err) {
      showToast("Couldn't build looks", err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  const w = data?.weather;

  return (
    <>
      <form className="panel" onSubmit={run}>
        <div className="form-grid" style={{ alignItems: "end" }}>
          <div className="field">
            <label>Occasion</label>
            <select className="select" value={occasion} onChange={(e) => setOccasion(e.target.value)}>
              <option value="">Any</option>
              {STYLIST_OCCASIONS.map((o) => <option key={o}>{o}</option>)}
            </select>
          </div>
          <div className="field">
            <label>City (for weather)</label>
            <input className="input" value={city} onChange={(e) => setCity(e.target.value)} placeholder="e.g. Lahore" />
          </div>
          <div className="field">
            <label>Season if weather unavailable</label>
            <select className="select" value={season} onChange={(e) => setSeason(e.target.value)}>
              {SEASONS.map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Must include</label>
            <select className="select" value={anchor} onChange={(e) => setAnchor(e.target.value)}>
              <option value="">Any piece</option>
              {ready.map((it) => <option key={it.id} value={it.id}>{it.name}</option>)}
            </select>
          </div>
          <button className="btn btn-primary" disabled={loading || isOffline}>
            {loading ? "Styling…" : "Show my looks"}
          </button>
        </div>
      </form>

      {data && (
        <div style={{ marginTop: 32 }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 24, alignItems: "center" }}>
            <span className="chip dark">
              <Cloud width={14} height={14} />
              {w?.temp_c != null ? `${w.location} · ${w.temp_c}°C · ${w.condition}` : `Weather unavailable · using ${w?.season}`}
            </span>
            <span className="chip outline">Dressing for {w?.season}</span>
            {data.profile_applied && <span className="chip ok">Colour profile applied</span>}
            {data.missing_zones?.length > 0 && (
              <span className="chip accent">Missing: {data.missing_zones.map((z) => ZONE_LABELS[z]).join(", ")}</span>
            )}
          </div>
          {data.recommendations?.length === 0 ? (
            <div className="empty"><b>No looks yet</b>Add a few more pieces to your closet first.</div>
          ) : (
            <div className="rem-grid">
              {data.recommendations.map((rec, i) => {
                const ps = [...rec.pieces].sort((a, b) => ZONE_ORDER.indexOf(a.zone) - ZONE_ORDER.indexOf(b.zone));
                return (
                  <div key={i} className="rem-card" style={{ animationDelay: `${i * 0.08}s` }}>
                    <div className="imgs">
                      {ps.slice(0, 5).map((p) => (
                        <img key={p.id} src={resolveAssetUrl(imageFromKey(p.image_key))} alt={p.name} />
                      ))}
                    </div>
                    <div className="bd">
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div>
                          <span className="eyebrow">Look {i + 1}</span>
                          <h4 style={{ marginTop: 4 }}>{["Top pick", "Runner-up", "Wildcard"][i] || "Option"}</h4>
                        </div>
                        <ScoreRing value={rec.score} size={64} stroke={5} label="" fontSize={20} />
                      </div>
                      <ul className="small">
                        {ps.map((p) => (
                          <li key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "4px 0", borderBottom: "1px solid var(--line)" }}>
                            <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <i className="dot" style={{ background: p.hex }} />
                              {p.name}
                            </span>
                            <span className="tiny muted">{ZONE_LABELS[p.zone]}</span>
                          </li>
                        ))}
                      </ul>
                      {rec.breakdown?.length > 0 && (
                        <details className="why">
                          <summary>Why this score?</summary>
                          <div className="score-bars">
                            {rec.breakdown.map((b) => (
                              <div key={b.criterion}>
                                <div className="h">
                                  <span>{b.criterion}</span>
                                  <b>{Math.round(b.raw_score)}</b>
                                </div>
                                <div className="meter"><i style={{ width: `${b.raw_score}%` }} /></div>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                    </div>
                    <div className="acts">
                      <button
                        className="btn btn-primary btn-sm btn-block"
                        onClick={() => openLook(rec.zones, "Look loaded")}
                      >
                        Wear this look
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );
}

function ColourProfile() {
  const { colourProfile, setColourProfile, isOffline, account } = useWardrobe();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);

  const upload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!account) {
      showToast("Please sign in first", "Sign in from the top-right, then upload your selfie again.", "error");
      return;
    }
    if (!file.type.startsWith("image/")) {
      showToast("Pick a photo", "Use a JPG, PNG or WebP selfie", "error");
      return;
    }
    setBusy(true);
    try {
      // Phone photos can be very large: send a smaller copy (colours stay the same).
      let send = file;
      try { send = dataUrlToFile(await fileToSmallDataUrl(file, 1200)); } catch { /* use the original */ }
      const fd = new FormData();
      fd.append("selfie", send);
      const prof = await api.uploadSelfieProfile(fd);
      setColourProfile(prof);
      showToast("Colour profile saved", `Your tone: ${prof.profile}. The selfie itself is not stored.`);
    } catch (err) {
      showToast("Couldn't read the selfie", err.message, "error");
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };

  const clear = async () => {
    try {
      setColourProfile(await api.clearProfile());
      showToast("Profile removed", "Looks will no longer use your skin tone");
    } catch (err) {
      showToast("Error", err.message, "error");
    }
  };

  return (
    <div className="look-feature" style={{ gridTemplateColumns: "1fr 1fr" }}>
      <div className="panel soft" style={{ display: "flex", flexDirection: "column", justifyContent: "center" }}>
        <span className="eyebrow">Optional · private</span>
        <h3 style={{ margin: "10px 0 12px" }}>Find the colours that love you back</h3>
        <p className="muted">
          Upload a clear, front-facing selfie in daylight. We estimate a broad skin-tone band (light, medium or deep) and
          suggest a palette. The photo is discarded right after, only the result is saved.
        </p>
        {!isOffline && (
          <div style={{ display: "flex", gap: 10, marginTop: 24, flexWrap: "wrap" }}>
            <label className="btn btn-primary" style={{ cursor: "pointer" }}>
              {busy ? "Reading selfie…" : colourProfile?.enabled ? "Update selfie" : "Upload selfie"}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} style={{ display: "none" }} />
            </label>
            {colourProfile?.enabled && (
              <button className="btn btn-outline" onClick={clear}>Remove profile</button>
            )}
          </div>
        )}
      </div>
      <div className="panel">
        {colourProfile?.enabled ? (
          <>
            <span className="eyebrow">Your palette</span>
            <h3 style={{ margin: "10px 0 20px", textTransform: "capitalize" }}>{colourProfile.profile} tone</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 10 }}>
              {colourProfile.palette.map((c) => (
                <div key={c} style={{ textAlign: "center" }}>
                  <div style={{ aspectRatio: "1/1.3", background: swatchFor(c), border: "1px solid var(--line)" }} />
                  <span className="tiny muted" style={{ display: "block", marginTop: 8 }}>{c}</span>
                </div>
              ))}
            </div>
            <p className="small muted" style={{ marginTop: 20 }}>Outfit scores now give a boost to pieces in these shades.</p>
          </>
        ) : (
          <div className="empty" style={{ border: 0, height: "100%", display: "grid", placeItems: "center" }}>
            <div>
              <b>No profile yet</b>
              Your personal palette will appear here.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Stylist() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.id === params.get("tab")) ? params.get("tab") : "photo";

  useEffect(() => {
    document.title = "AI Stylist · Covelle Digital Wardrobe";
  }, []);

  return (
    <>
      <section className="page-hero with-art" style={{ borderBottom: 0 }}>
        <HeroArt page="stylist" />
        <div className="container">
          <h1>Your personal <em>stylist</em></h1>
          <p className="lede">Upload a piece for instant styling, get weather-aware looks for today, or discover your best colours.</p>
        </div>
      </section>
      <section className="container" style={{ paddingBottom: 100 }}>
        <div className="tabs-line">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? "active" : ""} onClick={() => setParams(t.id === "photo" ? {} : { tab: t.id }, { replace: true })}>
              {t.label}
            </button>
          ))}
        </div>
        {tab === "photo" && <PhotoStylist />}
        {tab === "looks" && <TodayLooks />}
        {tab === "profile" && <ColourProfile />}
      </section>
    </>
  );
}
