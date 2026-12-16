import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useWardrobe } from "../context/WardrobeContext";
import { useToast } from "../context/ToastContext";
import ClosetCard from "../components/ClosetCard";
import ScoreRing from "../components/ScoreRing";
import useReveal from "../components/useReveal";
import { ArrowRight, Calendar, Chart, Palette, Sparkle } from "../components/Icons";
import {
  CATEGORY_META,
  GALLERY_IMAGES,
  HERO_IMAGES,
  OCCASIONS,
  ZONE_LABELS,
  ZONE_ORDER,
  imageFromKey,
} from "../data/wardrobeData";
import { api, resolveAssetUrl } from "../services/api";

const LOOK_TABS = [
  { key: "Office", title: "Office, polished", blurb: "Structured pieces with quiet, warm accents." },
  { key: "Evening", title: "Evening, soft glow", blurb: "One hero piece, lifted with shine." },
  { key: "Casual", title: "Weekend, easy", blurb: "Relaxed layers that still feel put together." },
  { key: "Wedding", title: "Wedding guest", blurb: "Rich textures and your finest jewellery." },
];

export default function Home() {
  const { items, looks, reminders, activeSeason, isOffline, loading, setEntireOutfit } = useWardrobe();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState("Office");
  const [recs, setRecs] = useState({});
  const [recLoading, setRecLoading] = useState(false);

  useReveal([loading]);

  useEffect(() => {
    document.title = "Covelle Digital Wardrobe · Your digital closet";
  }, []);

  const readyCount = items.filter((i) => i.state === "Ready").length;

  useEffect(() => {
    if (isOffline || loading || readyCount === 0 || tab in recs) return;
    let alive = true;
    setRecLoading(true);
    api
      .getRecommendations({ occasion: tab, manual_season: activeSeason, preview: true, daily: true })
      .then((data) => alive && setRecs((p) => ({ ...p, [tab]: data.recommendations?.[0] || null })))
      .catch(() => alive && setRecs((p) => ({ ...p, [tab]: null })))
      .finally(() => alive && setRecLoading(false));
    return () => {
      alive = false;
    };
  }, [tab, isOffline, loading, readyCount, activeSeason, recs]);

  // Reset cached looks whenever the closet changes.
  useEffect(() => setRecs({}), [items.length]);

  const counts = useMemo(
    () =>
      items.reduce((acc, it) => {
        acc[it.category] = (acc[it.category] || 0) + 1;
        return acc;
      }, {}),
    [items]
  );

  const heroPiece = items.find((i) => i.zone === "dress" && i.state === "Ready");
  const recent = items.slice(0, 10);
  const active = LOOK_TABS.find((t) => t.key === tab);
  const rec = recs[tab];
  const pieces = rec ? [...rec.pieces].sort((a, b) => ZONE_ORDER.indexOf(a.zone) - ZONE_ORDER.indexOf(b.zone)) : [];
  const main = pieces.find((p) => p.zone === "dress") || pieces[0];

  const tryLook = () => {
    if (!rec) return;
    setEntireOutfit(rec.zones);
    showToast("Look loaded", "Fine-tune it in the outfit builder");
    navigate("/planner");
  };

  return (
    <>
      {/* HERO */}
      <section className="hero">
        <div className="container hero-grid">
          <div>
            <span className="eyebrow" data-reveal>
              Intelligent Virtual Wardrobe System
            </span>
            <h1 data-reveal style={{ "--d": ".08s" }}>
              Dress with <em>intention</em>, every day.
            </h1>
            <p className="lede" data-reveal style={{ "--d": ".16s" }}>
              Every piece you own, beautifully catalogued. Outfits scored for colour, occasion and weather, and a
              personal stylist that tells you how to wear what's already in your wardrobe.
            </p>
            <div className="hero-actions" data-reveal style={{ "--d": ".24s" }}>
              <Link to="/closet" className="btn btn-primary">
                Explore my closet <ArrowRight />
              </Link>
              <Link to="/stylist" className="btn btn-outline">
                Style a piece
              </Link>
            </div>
            <div className="hero-stats" data-reveal style={{ "--d": ".32s" }}>
              <div>
                <b>{items.length}</b>
                <small>Pieces</small>
              </div>
              <div>
                <b>{looks.length}</b>
                <small>Saved looks</small>
              </div>
              <div>
                <b>{reminders.length}</b>
                <small>To rediscover</small>
              </div>
            </div>
          </div>

          <div className="hero-collage" data-reveal style={{ "--d": ".12s" }}>
            <div className="ph tall">
              <img src={HERO_IMAGES.main} alt="Editorial fashion look" onError={(e) => (e.currentTarget.style.opacity = 0)} />
              {heroPiece && (
                <div className="hero-tag">
                  <small>In your closet</small>
                  <b>{heroPiece.name}</b>
                  <small>
                    {heroPiece.season} · {heroPiece.occasion}
                  </small>
                </div>
              )}
            </div>
            <div className="ph">
              <img src={HERO_IMAGES.top} alt="" onError={(e) => (e.currentTarget.style.opacity = 0)} />
            </div>
            <div className="ph">
              <img src={HERO_IMAGES.bottom} alt="" onError={(e) => (e.currentTarget.style.opacity = 0)} />
            </div>
            <div className="hero-score">
              <b>{recs.Office?.score ? Math.round(recs.Office.score) : 92}</b>
              <small>
                Outfit
                <br />
                match score
              </small>
            </div>
          </div>
        </div>
      </section>

      {/* CATEGORIES */}
      <section className="sec-tight">
        <div className="container">
          <div className="sec-head">
            <div>
              <span className="eyebrow" data-reveal>Shop your own wardrobe</span>
              <h2 data-reveal style={{ "--d": ".06s" }}>
                Browse by <em>category</em>
              </h2>
            </div>
            <Link to="/closet" className="link" data-reveal>
              View all pieces <ArrowRight width={14} height={14} />
            </Link>
          </div>
          <div className="cat-row">
            {Object.entries(CATEGORY_META).map(([key, meta], i) => (
              <Link key={key} to={`/closet?cat=${key}`} className="cat-tile" data-reveal style={{ "--d": `${i * 0.06}s` }}>
                <img loading="lazy" src={meta.image} alt={meta.label} onError={(e) => (e.currentTarget.style.opacity = 0)} />
                <span className="lbl">
                  <b>{meta.label}</b>
                  <small>{counts[key] || 0}</small>
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* MARQUEE */}
      <div className="marquee" aria-hidden="true">
        <div className="marquee-track">
          {[...OCCASIONS, ...OCCASIONS].map((o, i) => (
            <span key={i}>{o}</span>
          ))}
        </div>
      </div>

      {/* TODAY'S LOOKS */}
      <section className="sec" id="looks">
        <div className="container">
          <div className="sec-head">
            <div>
              <span className="eyebrow" data-reveal>Curated from your closet</span>
              <h2 data-reveal style={{ "--d": ".06s" }}>
                Today's <em>looks</em>
              </h2>
              <p className="lede" data-reveal style={{ "--d": ".12s" }}>
                A fresh outfit every day, built only from pieces you own. It skips what you wore in the last two days and is scored for colour, occasion and season.
              </p>
            </div>
            <div className="look-tabs" data-reveal>
              {LOOK_TABS.map((t) => (
                <button key={t.key} className={`pill-filter ${tab === t.key ? "active" : ""}`} onClick={() => setTab(t.key)}>
                  {t.key}
                </button>
              ))}
            </div>
          </div>

          {readyCount === 0 && !loading ? (
            <div className="empty">
              <b>Your closet is empty</b>
              Add a few pieces and we'll start building looks for you.
              <div style={{ marginTop: 22 }}>
                <Link to="/closet?add=1" className="btn btn-primary">
                  Add your first piece
                </Link>
              </div>
            </div>
          ) : (
            <div className="look-feature" data-reveal>
              <div className="main-img">
                {main ? (
                  <img key={main.id} src={resolveAssetUrl(imageFromKey(main.image_key))} alt={main.name} />
                ) : (
                  <div className="skeleton" style={{ position: "absolute", inset: 0 }} />
                )}
              </div>
              <div className="look-info">
                <div className="top">
                  <div>
                    <span className="eyebrow">Look of the day · {new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" })}</span>
                    <h3 style={{ marginTop: 10 }}>{active?.title}</h3>
                    <p className="muted" style={{ marginTop: 8 }}>{active?.blurb}</p>
                  </div>
                  <ScoreRing value={rec?.score || 0} size={104} label="Match" />
                </div>
                <ul className="look-pieces">
                  {recLoading && !rec
                    ? [0, 1, 2, 3, 4].map((i) => (
                        <li key={i}>
                          <span className="th skeleton" />
                          <span>
                            <span className="skeleton" style={{ display: "block", height: 14, width: "60%" }} />
                          </span>
                          <em />
                        </li>
                      ))
                    : pieces.map((p, i) => (
                        <li key={p.id} style={{ animationDelay: `${i * 0.06}s` }}>
                          <span className="th">
                            <img loading="lazy" src={resolveAssetUrl(imageFromKey(p.image_key))} alt={p.name} />
                          </span>
                          <span>
                            <b>{p.name}</b>
                            <small>
                              <i className="dot" style={{ background: p.hex }} />
                              {p.color} · {p.occasion}
                            </small>
                          </span>
                          <em>{ZONE_LABELS[p.zone]}</em>
                        </li>
                      ))}
                </ul>
                <div style={{ display: "flex", gap: 12, marginTop: 28, flexWrap: "wrap" }}>
                  <button className="btn btn-primary" onClick={tryLook} disabled={!rec}>
                    Wear this look <ArrowRight />
                  </button>
                  <Link to="/stylist?tab=looks" className="btn btn-outline">
                    More looks
                  </Link>
                </div>
                {rec?.warnings?.length > 0 && <p className="tiny muted" style={{ marginTop: 16 }}>Note: {rec.warnings[0]}</p>}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* FEATURES */}
      <section className="container">
        <div className="features">
          {[
            { icon: <Sparkle />, t: "AI stylist", d: "Upload any piece and get three complete looks in seconds." },
            { icon: <Palette />, t: "Colour science", d: "Palettes extracted from your photos, matched to your skin tone." },
            { icon: <Calendar />, t: "Plan ahead", d: "Schedule looks for the week and log what you actually wore." },
            { icon: <Chart />, t: "Wear insights", d: "See what you love, and rediscover what you've forgotten." },
          ].map((f, i) => (
            <div key={f.t} className="feature" data-reveal style={{ "--d": `${i * 0.06}s` }}>
              {f.icon}
              <b>{f.t}</b>
              <p>{f.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* NEW IN */}
      {recent.length > 0 && (
        <section className="sec">
          <div className="container">
            <div className="sec-head">
              <div>
                <span className="eyebrow" data-reveal>Recently added</span>
                <h2 data-reveal style={{ "--d": ".06s" }}>
                  New in your <em>closet</em>
                </h2>
              </div>
              <Link to="/closet" className="link" data-reveal>
                See everything <ArrowRight width={14} height={14} />
              </Link>
            </div>
            <div className="rail">
              {recent.map((it, i) => (
                <ClosetCard key={it.id} item={it} index={i} compact />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* STYLIST BAND */}
      <section className="band">
        <div className="band-grid">
          <div className="copy">
            <span className="eyebrow">Personal stylist</span>
            <h2>
              One photo.
              <br />
              <em>Three</em> ways to wear it.
            </h2>
            <p>
              Snap any garment. We read its colours, then pull shoes, bags, jewellery and makeup from your own closet to
              finish the look, in clear, simple English.
            </p>
            <div className="steps">
              <div>
                <i>01</i>
                <span>
                  <b>Upload a photo</b>
                  <small>Any piece, any background</small>
                </span>
              </div>
              <div>
                <i>02</i>
                <span>
                  <b>We read the palette</b>
                  <small>Dominant colours detected instantly</small>
                </span>
              </div>
              <div>
                <i>03</i>
                <span>
                  <b>Get styled from your closet</b>
                  <small>Three complete, scored looks</small>
                </span>
              </div>
            </div>
            <div>
              <Link to="/stylist" className="btn btn-light">
                Try the stylist <ArrowRight />
              </Link>
            </div>
          </div>
          <div className="visual">
            <img loading="lazy" src={HERO_IMAGES.band} alt="" onError={(e) => (e.currentTarget.style.opacity = 0)} />
          </div>
        </div>
      </section>

      {/* GALLERY */}
      <section className="sec">
        <div className="container">
          <div className="sec-head">
            <div>
              <span className="eyebrow" data-reveal>The {activeSeason.toLowerCase()} mood</span>
              <h2 data-reveal style={{ "--d": ".06s" }}>
                Textures, tones &amp; <em>details</em>
              </h2>
            </div>
          </div>
          <div className="gallery" data-reveal>
            {GALLERY_IMAGES.map((g) => (
              <figure key={g.caption}>
                <img loading="lazy" src={g.src} alt={g.caption} onError={(e) => (e.currentTarget.style.opacity = 0)} />
                <figcaption>{g.caption}</figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="cta-big">
        <div className="container" data-reveal>
          <span className="eyebrow">Start today</span>
          <h2>
            Wear <em>more</em> of what you own.
          </h2>
          <p className="lede">Add a piece, build a look, and let your wardrobe work harder for you.</p>
          <div style={{ display: "flex", gap: 12, justifyContent: "center", flexWrap: "wrap" }}>
            <Link to="/closet?add=1" className="btn btn-primary">
              Add a piece <ArrowRight />
            </Link>
            <Link to="/planner" className="btn btn-outline">
              Open outfit builder
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
