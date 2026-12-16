import React, { useEffect } from "react";
import { Link } from "react-router-dom";
import { useWardrobe } from "../context/WardrobeContext";
import useReveal from "../components/useReveal";
import { ArrowRight, Calendar, Chart, Hanger, Palette, Sparkle } from "../components/Icons";
import { BRAND_FULL, BRAND_NAME } from "../components/Brand";
import { img } from "../data/wardrobeData";

const HERO_MAIN = img("1539109136881-3be0616acf4b", 1000); // powder blue long coat and scarf at the cathedral square
const HERO_SIDE = img("1724412613510-c663f14c7481", 600); // rose pink tunic set with hijab

const LOOKBOOK = [
  { src: img("1762605135012-56a59a059e60", 700), title: "Stone abaya", note: "Belted, floor length" },
  { src: img("1736342182642-e2042084f47c", 700), title: "Navy satin", note: "Evening, softly draped" },
  { src: img("1609357605129-26f69add5d6e", 700), title: "Emerald maxi", note: "Festive, full sleeves" },
  { src: img("1733470381436-bb5a2a441708", 700), title: "Powder blue suit", note: "Embroidered, with stole" },
  { src: img("1622080159549-11537bf939e6", 700), title: "Coral maxi", note: "Long sleeves, sea breeze" },
  { src: img("1704119142483-1269733bcedb", 700), title: "Black & silver", note: "Formal, layered stole" },
  { src: img("1733731402869-57e0cce24aea", 700), title: "Plum velvet suit", note: "Winter festive, shawl" },
  { src: img("1756483492038-974f2a2ff341", 700), title: "Navy embroidered maxi", note: "Evening, full sleeves" },
  { src: img("1733470324488-d0e10d014d80", 700), title: "Lemon lawn suit", note: "Summer daytime" },
  { src: img("1752794673269-dc356838c5fd", 700), title: "Open stone abaya", note: "Light layer, everyday" },
  { src: img("1733470381571-c3d082e68457", 700), title: "Maroon tunic set", note: "Wedding season" },
  { src: img("1728487235101-664d87965931", 700), title: "Classic black abaya", note: "Timeless, with hijab" },
];

const SPACES = [
  { to: "/closet", icon: <Hanger />, title: "Digital Closet", text: "Every tunic, abaya, shoe and bag in six tidy tabs, tagged by colour and season." },
  { to: "/planner", icon: <Sparkle />, title: "Outfit Builder", text: "Drag pieces into five zones and watch the match score change as you style." },
  { to: "/stylist", icon: <Calendar />, title: "AI Stylist", text: "Upload a piece or pick an occasion and get complete looks for today's weather." },
  { to: "/trends", icon: <Chart />, title: "Insights", text: "See what you really wear and get gentle reminders for forgotten favourites." },
];

const TONES = [
  { name: "Light", sw: ["#F2D4CD", "#C2CBB8", "#A9C3DE"] },
  { name: "Medium", sw: ["#B8785E", "#2E7D6B", "#7A2E38"] },
  { name: "Deep", sw: ["#E0674A", "#C9A36A", "#303E54"] },
];

export default function Landing() {
  const { items, looks } = useWardrobe();
  const ready = items.filter((i) => i.state === "Ready").length;
  useReveal([items.length]);

  useEffect(() => {
    document.title = `${BRAND_FULL} · Welcome`;
  }, []);

  return (
    <div className="landing">
      {/* Hero */}
      <section className="ld-hero">
        <div className="container ld-hero-grid">
          <div className="ld-copy">
            <span className="eyebrow">Intelligent Virtual Wardrobe System</span>
            <h1>
              Your wardrobe,
              <br />
              <em>beautifully</em> kept.
            </h1>
            <p className="lede">
              {BRAND_NAME} brings every piece you own into one calm, private closet. Get modest, weather-aware looks,
              plan outfits with ease and rediscover what you already love.
            </p>
            <div className="hero-actions">
              <Link to="/closet" className="btn btn-primary">
                Open my Digital Closet <ArrowRight />
              </Link>
              <Link to="/stylist" className="btn btn-outline">
                Style a piece
              </Link>
            </div>
            <div className="ld-stats">
              <div><b>{ready || "—"}</b><small>Pieces</small></div>
              <div><b>{looks.length || 0}</b><small>Saved looks</small></div>
              <div><b>5</b><small>Outfit zones</small></div>
            </div>
          </div>
          <div className="ld-visual">
            <div className="arch arch-main">
              <img src={HERO_MAIN} alt="Powder blue long coat with scarf at the cathedral square" />
            </div>
            <div className="arch arch-side">
              <img src={HERO_SIDE} alt="Rose pink tunic set with hijab" />
            </div>
            <div className="ld-badge">
              <Palette />
              <div>
                <b>Colours that suit you</b>
                <small>Light · Medium · Deep</small>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Workspaces */}
      <section className="sec">
        <div className="container">
          <div className="sec-head" data-reveal>
            <div>
              <span className="eyebrow">Everything in one place</span>
              <h2>Four calm <em>workspaces</em></h2>
            </div>
            <p className="lede">From cataloguing to styling to wear tracking, each step of your wardrobe has its own home.</p>
          </div>
          <div className="ld-spaces">
            {SPACES.map((s, i) => (
              <Link key={s.to} to={s.to} className="ld-space" data-reveal style={{ "--d": `${i * 0.08}s` }}>
                <span className="ic">{s.icon}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
                <span className="go">Open <ArrowRight /></span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Lookbook */}
      <section className="sec ld-lookbook">
        <div className="container">
          <div className="sec-head" data-reveal>
            <div>
              <span className="eyebrow">The lookbook</span>
              <h2>Graceful, <em>covered</em> & yours</h2>
            </div>
            <Link to="/stylist?tab=looks" className="link">Get today's looks <ArrowRight /></Link>
          </div>
          <div className="ld-rail">
            {LOOKBOOK.map((l, i) => (
              <figure key={l.title} data-reveal style={{ "--d": `${i * 0.06}s` }}>
                <div className="ph"><img loading="lazy" src={l.src} alt={l.title} /></div>
                <figcaption>
                  <b>{l.title}</b>
                  <small>{l.note}</small>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* Colour profile */}
      <section className="sec">
        <div className="container">
          <div className="ld-profile" data-reveal>
            <div>
              <span className="eyebrow">Colour profile</span>
              <h2>Find the shades that <em>love you back</em></h2>
              <p className="lede">
                Upload one clear selfie. We estimate a broad skin-tone band and give a gentle boost to colours that
                flatter you in every outfit score. Your selfie is never stored, and you can skip or delete it anytime.
              </p>
              <Link to="/stylist?tab=profile" className="btn btn-primary" style={{ marginTop: 26 }}>
                Set up my colour profile <ArrowRight />
              </Link>
            </div>
            <div className="ld-tones">
              {TONES.map((t) => (
                <div key={t.name} className="tone">
                  <div className="dots">
                    {t.sw.map((c) => <i key={c} style={{ background: c }} />)}
                  </div>
                  <b>{t.name}</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="sec">
        <div className="container">
          <div className="sec-head" data-reveal>
            <div>
              <span className="eyebrow">How it works</span>
              <h2>Three gentle <em>steps</em></h2>
            </div>
          </div>
          <div className="ld-steps">
            {[
              ["01", "Add your pieces", "Snap or upload a photo. Colours, type and pattern are tagged for you, and you can correct anything."],
              ["02", "Get styled", "Choose an occasion. Looks are ranked for the weather, your colours and what you wear together."],
              ["03", "Wear & rediscover", "Mark what you wore. Forgotten pieces come back to you as fresh outfit ideas."],
            ].map(([n, t, d], i) => (
              <div key={n} className="ld-step" data-reveal style={{ "--d": `${i * 0.08}s` }}>
                <i>{n}</i>
                <b>{t}</b>
                <p>{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="cta-big">
        <div className="container" data-reveal>
          <span className="eyebrow">Begin</span>
          <h2>Wear <em>more</em> of what you own.</h2>
          <p className="lede">Your closet is ready and waiting.</p>
          <div className="hero-actions" style={{ justifyContent: "center" }}>
            <Link to="/closet" className="btn btn-primary">Open my Digital Closet <ArrowRight /></Link>
            <Link to="/closet?add=1" className="btn btn-outline">Add a piece</Link>
          </div>
        </div>
      </section>
    </div>
  );
}
