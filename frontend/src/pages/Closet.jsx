import React, { useEffect, useMemo, useRef, useState } from "react";
import HeroArt from "../components/HeroArt";
import { Link, useSearchParams } from "react-router-dom";
import { useWardrobe } from "../context/WardrobeContext";
import { useToast } from "../context/ToastContext";
import ClosetCard from "../components/ClosetCard";
import Modal from "../components/Modal";
import { ArrowRight, Camera, Plus, Search } from "../components/Icons";
import { resolveAssetUrl } from "../services/api";
import {
  CATEGORY_META,
  CATEGORY_TABS,
  COLOR_SWATCHES,
  GARMENT_VOCABULARY,
  OCCASIONS,
  PATTERNS,
  SEASONS,
} from "../data/wardrobeData";

const SORTS = [
  { id: "new", label: "Newest first" },
  { id: "name", label: "Name A–Z" },
  { id: "most", label: "Most worn" },
  { id: "forgotten", label: "Longest unworn" },
];

const COLOR_NAMES = Object.keys(COLOR_SWATCHES).map((c) => c.charAt(0).toUpperCase() + c.slice(1));

function AddPieceModal({ open, onClose, defaultCategory, onAdded }) {
  const { uploadGarmentItem, addItem, activeSeason } = useWardrobe();
  const { showToast } = useToast();
  const [mode, setMode] = useState("photo");
  const [category, setCategory] = useState(defaultCategory || "clothing");
  const [name, setName] = useState("");
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState({ color: "Ivory", season: activeSeason, occasion: "Casual", pattern: "Solid", garment_type: "" });

  useEffect(() => {
    if (open) {
      setCategory(defaultCategory && defaultCategory !== "all" ? defaultCategory : "clothing");
      setName("");
      setFile(null);
      setPreview("");
    }
  }, [open, defaultCategory]);

  useEffect(() => () => preview && URL.revokeObjectURL(preview), [preview]);

  const pick = (f) => {
    if (!f) return;
    if (!/image\/(jpe?g|png|webp)/i.test(f.type)) {
      showToast("Unsupported file", "Please choose a JPG, PNG or WebP photo", "error");
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      showToast("Photo too large", "Please keep it under 10 MB", "error");
      return;
    }
    setFile(f);
    setPreview(URL.createObjectURL(f));
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "photo") {
        if (!file) {
          showToast("Add a photo first", "Tap the frame to choose one", "error");
          return;
        }
        const pending = await uploadGarmentItem({ photo: file, category, name });
        showToast("Photo uploaded", "It's at the top of your closet. We're reading the colours and pattern now");
        onAdded?.(pending);
      } else {
        const types = GARMENT_VOCABULARY[category] || [];
        const garment_type = types.includes(manual.garment_type) ? manual.garment_type : types[0] || "";
        const res = await addItem({ name, category, ...manual, garment_type });
        if (res.error) throw new Error(res.error);
        showToast("Piece added", `${res.item.name} is now at the top of your closet`);
        onAdded?.(res.item);
      }
      onClose();
    } catch (err) {
      showToast("Couldn't add piece", err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} label="Add a piece">
      <form className="modal-body" onSubmit={submit}>
        <span className="eyebrow">New piece</span>
        <h3 style={{ marginTop: 10 }}>Add to your closet</h3>
        <div className="auth-tabs">
          <button type="button" className={mode === "photo" ? "active" : ""} onClick={() => setMode("photo")}>
            Upload photo
          </button>
          <button type="button" className={mode === "manual" ? "active" : ""} onClick={() => setMode("manual")}>
            Add manually
          </button>
        </div>

        <div className="stack">
          {mode === "photo" && (
            <label
              className="drop"
              style={{ aspectRatio: "16/10" }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                pick(e.dataTransfer.files?.[0]);
              }}
            >
              {preview ? (
                <>
                  <img src={preview} alt="Selected piece" />
                  <span className="change">Change photo</span>
                </>
              ) : (
                <span className="hint">
                  <Camera />
                  <b>Drop a photo</b>
                  <span className="small muted">or tap to choose · we'll tag colour, type &amp; pattern automatically</span>
                </span>
              )}
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => pick(e.target.files?.[0])} />
            </label>
          )}

          <div className="form-grid">
            <div className="field">
              <label>Category</label>
              <select className="select" value={category} onChange={(e) => { setCategory(e.target.value); setManual((m) => ({ ...m, garment_type: "" })); }}>
                {CATEGORY_TABS.filter((t) => t.id !== "all").map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Name {mode === "photo" && <span style={{ textTransform: "none", letterSpacing: 0 }}>(optional)</span>}</label>
              <input className="input" value={name} required={mode === "manual"} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Navy floral stole" />
            </div>
          </div>

          {mode === "manual" && (
            <div className="form-grid">
              <div className="field">
                <label>Type</label>
                <select className="select" value={manual.garment_type || GARMENT_VOCABULARY[category]?.[0] || ""} onChange={(e) => setManual((m) => ({ ...m, garment_type: e.target.value }))}>
                  {(GARMENT_VOCABULARY[category] || []).map((g) => <option key={g}>{g}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Colour</label>
                <select className="select" value={manual.color} onChange={(e) => setManual((m) => ({ ...m, color: e.target.value }))}>
                  {COLOR_NAMES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              {category !== "jewellery" && <div className="field">
                <label>Season</label>
                <select className="select" value={manual.season} onChange={(e) => setManual((m) => ({ ...m, season: e.target.value }))}>
                  {SEASONS.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>}
              <div className="field">
                <label>Occasion</label>
                <select className="select" value={manual.occasion} onChange={(e) => setManual((m) => ({ ...m, occasion: e.target.value }))}>
                  {OCCASIONS.map((o) => <option key={o}>{o}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Pattern</label>
                <select className="select" value={manual.pattern} onChange={(e) => setManual((m) => ({ ...m, pattern: e.target.value }))}>
                  {PATTERNS.map((o) => <option key={o}>{o}</option>)}
                </select>
              </div>
            </div>
          )}

          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? "Saving…" : mode === "photo" ? "Upload & auto-tag" : "Add to closet"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function EditPieceModal({ item, onClose }) {
  const { updateGarmentItem, deleteItem, retryGarmentItem, replaceItemPhoto } = useWardrobe();
  const [photoBusy, setPhotoBusy] = useState(false);

  const changePhoto = async (file) => {
    if (!file || !item) return;
    if (!/image\/(jpe?g|png|webp)/i.test(file.type)) {
      showToast("Unsupported file", "Please choose a JPG, PNG or WebP photo", "error");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast("Photo too large", "Please keep it under 10 MB", "error");
      return;
    }
    setPhotoBusy(true);
    try {
      await replaceItemPhoto(item.id, file);
      showToast("Photo updated", `${item.name} now shows your new photo`);
    } catch (err) {
      showToast("Couldn't change photo", err.message, "error");
    } finally {
      setPhotoBusy(false);
    }
  };
  const { showToast } = useToast();
  const [form, setForm] = useState({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!item) return;
    setConfirmDelete(false);
    setForm({
      name: item.name || "",
      category: item.category || "clothing",
      garment_type: item.garment_type || "",
      color: item.color || "",
      pattern: item.pattern || "Solid",
      season: item.season || "Autumn",
      occasion: item.occasion || "Casual",
      metal_tone: item.metal_tone || "",
    });
  }, [item]);

  if (!item) return null;
  const set = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));
  const conf = Math.round((item.confidence ?? 1) * 100);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await updateGarmentItem(item.id, { ...form, expected_version: item.version, confirm_ready: true });
      showToast("Saved", `${form.name} is up to date`);
      onClose();
    } catch (err) {
      showToast("Couldn't save", err.message, "error");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    try {
      await deleteItem(item.id);
      showToast("Piece removed", `${item.name} was removed from your closet`);
      onClose();
    } catch (err) {
      showToast("Couldn't remove", err.message, "error");
    }
  };

  return (
    <Modal open={!!item} onClose={onClose} wide label="Edit piece">
      <div className="modal-split">
        <div className="side edit-photo">
          <img src={resolveAssetUrl(item.image)} alt={item.name} key={item.image} />
          <label className={`change-photo ${photoBusy ? "busy" : ""}`}>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={photoBusy}
              onChange={(e) => { changePhoto(e.target.files?.[0]); e.target.value = ""; }}
            />
            <Camera /> {photoBusy ? "Uploading…" : (item.image_key || "").toLowerCase().endsWith(".svg") ? "Add a photo" : "Change photo"}
          </label>
        </div>
        <form className="modal-body" onSubmit={save}>
          <span className="eyebrow">{item.state === "Review" ? "Please check these tags" : "Edit piece"}</span>
          <h3 style={{ marginTop: 10 }}>{item.name}</h3>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "12px 0 18px" }}>
            <span className="chip">Worn {item.wear_count || 0}×</span>
            {(item.dominant_colors || []).map((c) => (
              <span key={c} className="chip outline">
                <i className="dot" style={{ background: COLOR_SWATCHES[c.toLowerCase()] || item.hex }} />
                {c}
              </span>
            ))}
          </div>
          {item.confidence !== undefined && item.confidence < 1 && (
            <div style={{ marginBottom: 18 }}>
              <div className="small" style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                <span className="muted">Auto-tag confidence</span>
                <b>{conf}%</b>
              </div>
              <div className="meter"><i style={{ width: `${conf}%`, background: conf < 70 ? "var(--accent)" : "var(--ok)" }} /></div>
              {item.uncertain_fields?.length > 0 && (
                <p className="tiny" style={{ color: "var(--accent)", marginTop: 8 }}>
                  We weren't sure about: {item.uncertain_fields.join(", ").replace("_", " ")}. Please confirm below.
                </p>
              )}
            </div>
          )}
          <div className="form-grid">
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label>Name</label>
              <input className="input" required maxLength={60} value={form.name || ""} onChange={set("name")} />
            </div>
            <div className="field">
              <label>Category</label>
              <select className="select" value={form.category} onChange={set("category")}>
                {CATEGORY_TABS.filter((t) => t.id !== "all").map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Type</label>
              <select className="select" value={form.garment_type || ""} onChange={set("garment_type")}>
                {!(GARMENT_VOCABULARY[form.category] || []).includes(form.garment_type) && (
                  <option value={form.garment_type || ""}>{form.garment_type || "Choose a type"}</option>
                )}
                {(GARMENT_VOCABULARY[form.category] || []).map((g) => <option key={g}>{g}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Colour</label>
              <input className="input" list="color-list" value={form.color || ""} onChange={set("color")} />
              <datalist id="color-list">
                {COLOR_NAMES.map((c) => <option key={c} value={c} />)}
              </datalist>
            </div>
            <div className="field">
              <label>Pattern</label>
              <select className="select" value={form.pattern} onChange={set("pattern")}>
                {[...new Set([...PATTERNS, form.pattern].filter(Boolean))].map((p) => <option key={p}>{p}</option>)}
              </select>
            </div>
            {form.category !== "jewellery" && <div className="field">
              <label>Season</label>
              <select className="select" value={form.season} onChange={set("season")}>
                {SEASONS.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>}
            <div className="field">
              <label>Occasion</label>
              <select className="select" value={form.occasion} onChange={set("occasion")}>
                {[...new Set([...OCCASIONS, form.occasion].filter(Boolean))].map((o) => <option key={o}>{o}</option>)}
              </select>
            </div>
            {form.category === "jewellery" && (
              <div className="field">
                <label>Metal tone</label>
                <select className="select" value={form.metal_tone} onChange={set("metal_tone")}>
                  {["", "Gold", "Silver", "Rose Gold"].map((m) => <option key={m} value={m}>{m || "—"}</option>)}
                </select>
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 24, flexWrap: "wrap" }}>
            <button type="submit" className="btn btn-primary" disabled={busy} style={{ flex: 1 }}>
              {busy ? "Saving…" : item.state === "Review" ? "Confirm tags" : "Save changes"}
            </button>
            {item.image_key && !item.image_key.startsWith("http") && !item.image_key.toLowerCase().endsWith(".svg") && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={async () => {
                  try {
                    await retryGarmentItem(item.id);
                    showToast("Re-analysing photo", "Tags will refresh shortly");
                    onClose();
                  } catch (err) {
                    showToast("Couldn't re-analyse", err.message, "error");
                  }
                }}
              >
                Re-scan
              </button>
            )}
          </div>
          <div className="divider" />
          {confirmDelete ? (
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span className="small">Remove this piece for good?</span>
              <button type="button" className="btn btn-sm btn-primary" style={{ background: "var(--danger)", borderColor: "var(--danger)" }} onClick={remove}>
                Yes, remove
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button type="button" className="link text-danger" onClick={() => setConfirmDelete(true)}>
              Remove from closet
            </button>
          )}
        </form>
      </div>
    </Modal>
  );
}

export default function Closet() {
  const { items, isOffline, loading } = useWardrobe();
  const [params, setParams] = useSearchParams();
  const category = params.get("cat") || "all";
  const [query, setQuery] = useState("");
  const [season, setSeason] = useState("");
  const [occasion, setOccasion] = useState("");
  const [sort, setSort] = useState("new");
  const [addOpen, setAddOpen] = useState(params.get("add") === "1");
  const [editing, setEditing] = useState(null);
  const searchRef = useRef(null);

  useEffect(() => {
    document.title = "Digital Closet · Covelle Digital Wardrobe";
  }, []);

  useEffect(() => {
    if (params.get("focus") === "search") {
      setTimeout(() => searchRef.current?.focus(), 150);
    }
    if (params.get("add") === "1") setAddOpen(true);
  }, [params]);

  // keep the open edit modal in sync with fresh data
  useEffect(() => {
    if (editing) {
      const fresh = items.find((i) => i.id === editing.id);
      if (!fresh) setEditing(null);
      else if (fresh.version !== editing.version) setEditing(fresh);
    }
  }, [items, editing]);

  const setCategory = (c) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (c === "all") next.delete("cat");
      else next.set("cat", c);
      next.delete("add");
      next.delete("focus");
      return next;
    }, { replace: true });
  };

  const counts = useMemo(
    () => items.reduce((acc, it) => ({ ...acc, [it.category]: (acc[it.category] || 0) + 1 }), {}),
    [items]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = items.filter((it) => {
      if (category !== "all" && it.category !== category) return false;
      if (season && it.category !== "jewellery" && it.season !== season) return false;
      if (occasion && it.occasion !== occasion) return false;
      if (q) {
        const hay = [it.name, it.garment_type, it.color, it.pattern, it.season, it.occasion].filter(Boolean).join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const sorted = [...list];
    if (sort === "name") sorted.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "most") sorted.sort((a, b) => (b.wear_count || 0) - (a.wear_count || 0));
    if (sort === "forgotten") sorted.sort((a, b) => (b.worn_days_ago || 0) - (a.worn_days_ago || 0));
    return sorted;
  }, [items, category, season, occasion, query, sort]);

  const meta = CATEGORY_META[category];
  const needsReview = items.filter((i) => i.state === "Review").length;
  const grouped = category === "all" && !query && !season && !occasion;

  return (
    <>
      <section className="page-hero with-art dc-hero">
        <HeroArt page="closet" />
        <div className="container">
          <div className="row">
            <div>
              <span className="eyebrow">Your wardrobe, organised</span>
              <h1>
                {meta ? meta.label : <>Digital <em>Closet</em></>}
              </h1>
              <p className="lede">
                {meta
                  ? meta.tagline
                  : "Every piece you own in one place, sorted by category. Upload a photo and we'll tag colour, type, pattern and season for you."}
              </p>
            </div>
          </div>

        </div>
      </section>

      <div className="toolbar">
        <div className="container">
          <div className="scroll-x" style={{ marginBottom: 12 }}>
            {CATEGORY_TABS.map((t) => (
              <button key={t.id} className={`pill-filter ${category === t.id ? "active" : ""}`} onClick={() => setCategory(t.id)}>
                {t.label}
                <span style={{ opacity: 0.55, marginLeft: 6 }}>{t.id === "all" ? items.length : counts[t.id] || 0}</span>
              </button>
            ))}
          </div>
          <div className="toolbar-row">
            <div className="search-wrap">
              <Search />
              <input
                ref={searchRef}
                className="input round"
                placeholder="Search colour, tunic, flats, pattern…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <select className="select round" style={{ width: "auto" }} value={season} onChange={(e) => setSeason(e.target.value)}>
              <option value="">All seasons</option>
              {SEASONS.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select className="select round" style={{ width: "auto" }} value={occasion} onChange={(e) => setOccasion(e.target.value)}>
              <option value="">All occasions</option>
              {OCCASIONS.map((o) => <option key={o}>{o}</option>)}
            </select>
            <select className="select round" style={{ width: "auto" }} value={sort} onChange={(e) => setSort(e.target.value)}>
              {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            {(query || season || occasion) && (
              <button className="btn btn-ghost btn-sm" onClick={() => { setQuery(""); setSeason(""); setOccasion(""); }}>
                Clear
              </button>
            )}
            {!isOffline && (
              <button className="btn btn-primary tb-add" onClick={() => setAddOpen(true)}>
                <Plus /> Add a piece
              </button>
            )}
          </div>
        </div>
      </div>

      <section className="container" style={{ paddingBottom: 80 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 24, flexWrap: "wrap" }} className="small muted">
          <span>{filtered.length} {filtered.length === 1 ? "piece" : "pieces"}</span>
          {needsReview > 0 && <span className="chip accent">{needsReview} piece(s) need a quick tag check</span>}
        </div>
        {loading && items.length === 0 ? (
          <div className="p-grid">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i}>
                <div className="skeleton" style={{ aspectRatio: "3/4" }} />
                <div className="skeleton" style={{ height: 14, width: "70%", marginTop: 14 }} />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="empty">
            <b>Nothing here yet</b>
            {items.length === 0 ? "Add your first piece to start your digital closet." : "Try another filter or clear your search."}
            {!isOffline && (
              <div style={{ marginTop: 22 }}>
                <button className="btn btn-primary" onClick={() => setAddOpen(true)}>Add a piece</button>
              </div>
            )}
          </div>
        ) : (
          grouped ? (
            CATEGORY_TABS.filter((t) => t.id !== "all" && filtered.some((it) => it.category === t.id)).map((t) => {
              const group = filtered.filter((it) => it.category === t.id);
              return (
                <div key={t.id} className="dc-group">
                  <div className="dc-group-head">
                    <h3>{t.label} <small>{group.length}</small></h3>
                    <button className="link" onClick={() => setCategory(t.id)}>Open {t.label.toLowerCase()} <ArrowRight /></button>
                  </div>
                  <div className="p-grid">
                    {group.map((it, i) => (
                      <ClosetCard key={it.id} item={it} index={i} onReview={setEditing} />
                    ))}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="p-grid">
              {filtered.map((it, i) => (
                <ClosetCard key={it.id} item={it} index={i} onReview={setEditing} />
              ))}
            </div>
          )
        )}
      </section>

      <AddPieceModal
        open={addOpen}
        defaultCategory={category}
        onAdded={(item) => {
          // Make sure the new piece is visible: clear filters that would hide it.
          setQuery("");
          setSeason("");
          setOccasion("");
          setSort("new");
          if (item && category !== "all" && item.category !== category) setCategory(item.category);
        }}
        onClose={() => {
          setAddOpen(false);
          if (params.get("add")) {
            setParams((prev) => {
              const next = new URLSearchParams(prev);
              next.delete("add");
              return next;
            }, { replace: true });
          }
        }}
      />
      <EditPieceModal item={editing} onClose={() => setEditing(null)} />
    </>
  );
}
