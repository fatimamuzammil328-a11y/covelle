from __future__ import annotations

import os
import uuid
from pathlib import Path
from typing import Any, Dict, List, Tuple

import cv2
import numpy as np
import requests

class KMeans:
    """Small NumPy K-Means (k-means++ start, Lloyd iterations, best of n_init runs).
    Same algorithm as scikit-learn's KMeans for our use, without the ~200 MB
    scikit-learn + SciPy install, so the backend fits Vercel's size limit."""

    def __init__(self, n_clusters: int = 8, n_init: int = 5, random_state: int = 0, max_iter: int = 300, tol: float = 1e-4):
        self.n_clusters = n_clusters
        self.n_init = n_init
        self.random_state = random_state
        self.max_iter = max_iter
        self.tol = tol
        self.cluster_centers_ = None
        self.labels_ = None
        self.inertia_ = None

    @staticmethod
    def _assign(X, centers):
        d = ((X[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2)
        labels = d.argmin(axis=1)
        return labels, float(d[np.arange(len(X)), labels].sum())

    def _init_pp(self, X, rng):
        n, k = len(X), self.n_clusters
        centers = [X[rng.integers(n)]]
        closest = ((X - centers[0]) ** 2).sum(axis=1)
        for _ in range(1, k):
            total = closest.sum()
            idx = rng.integers(n) if total <= 0 else rng.choice(n, p=closest / total)
            centers.append(X[idx])
            closest = np.minimum(closest, ((X - X[idx]) ** 2).sum(axis=1))
        return np.array(centers, dtype=np.float64)

    def fit(self, X):
        X = np.asarray(X, dtype=np.float64)
        k = max(1, min(self.n_clusters, len(X)))
        self.n_clusters = k
        if k == 1:
            self.cluster_centers_ = X.mean(axis=0, keepdims=True)
            self.labels_ = np.zeros(len(X), dtype=int)
            self.inertia_ = float(((X - self.cluster_centers_) ** 2).sum())
            return self
        tol = self.tol * float(np.mean(X.var(axis=0)))
        rng = np.random.default_rng(self.random_state)
        best = None
        for _ in range(max(1, self.n_init)):
            centers = self._init_pp(X, rng)
            for _ in range(self.max_iter):
                labels, _ = self._assign(X, centers)
                new = np.array([X[labels == c].mean(axis=0) if np.any(labels == c) else centers[c] for c in range(k)])
                shift = float(((new - centers) ** 2).sum())
                centers = new
                if shift <= tol:
                    break
            labels, inertia = self._assign(X, centers)
            if best is None or inertia < best[2]:
                best = (centers, labels, inertia)
        self.cluster_centers_, self.labels_, self.inertia_ = best
        return self

    def fit_predict(self, X):
        return self.fit(X).labels_


# On Vercel the code folder is read-only, so local fallback files go to /tmp.
# Photos should live in Supabase Storage there (set SUPABASE_URL + SUPABASE_SERVICE_KEY).
if os.getenv("VERCEL"):
    STORAGE_DIR = Path("/tmp/storage")
else:
    STORAGE_DIR = Path(__file__).resolve().parent.parent / "storage"
try:
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)
except OSError:
    STORAGE_DIR = Path("/tmp/storage")
    STORAGE_DIR.mkdir(parents=True, exist_ok=True)

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
SUPABASE_SERVICE_KEY = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
SUPABASE_BUCKET = os.getenv("SUPABASE_BUCKET", "wardrobe-images").strip() or "wardrobe-images"

CONFIDENCE_THRESHOLD = float(os.getenv("CONFIDENCE_THRESHOLD", "0.70"))
MAX_IMAGE_BYTES = 10 * 1024 * 1024

PALETTE_REFERENCE = {
    "Ivory": (242, 235, 223),
    "Cream": (246, 240, 228),
    "Blush": (233, 198, 192),
    "Rose": (217, 154, 145),
    "Camel": (217, 183, 154),
    "Tan": (200, 155, 118),
    "Taupe": (175, 155, 138),
    "Sage": (182, 194, 174),
    "Olive": (107, 112, 92),
    "Espresso": (92, 64, 51),
    "Charcoal": (54, 50, 46),
    "Navy": (48, 62, 84),
    "Terracotta": (192, 125, 102),
    "Peach": (243, 198, 174),
    "Maroon": (140, 22, 28),
    "Burgundy": (75, 22, 32),
    "Honey": (234, 178, 106),
    "Lemon": (240, 222, 130),
    "Gold": (217, 169, 139),
    "Silver": (196, 200, 204),
    # Extended names so purples, pinks, greens and blues are named correctly
    "Lavender": (181, 160, 205),
    "Lilac": (188, 158, 190),
    "Mauve": (176, 128, 150),
    "Purple": (112, 62, 135),
    "Plum": (91, 34, 69),
    "Pink": (232, 150, 172),
    "Fuchsia": (190, 50, 120),
    "Red": (190, 32, 45),
    "Coral": (238, 122, 100),
    "Orange": (230, 122, 40),
    "Mustard": (205, 160, 45),
    "Yellow": (240, 215, 95),
    "Mint": (170, 215, 190),
    "Green": (72, 130, 80),
    "Emerald": (30, 110, 85),
    "Teal": (30, 110, 120),
    "Sky Blue": (150, 190, 225),
    "Blue": (52, 90, 170),
    "Black": (22, 22, 24),
    "White": (250, 250, 247),
    "Grey": (128, 128, 130),
    "Brown": (110, 75, 50),
    "Beige": (222, 205, 180),
}

COLOR_HEX_MAP = {
    name.lower(): f"#{rgb[0]:02X}{rgb[1]:02X}{rgb[2]:02X}"
    for name, rgb in PALETTE_REFERENCE.items()
}

CATEGORY_VOCAB = {
    "clothing": ["Tunic", "Suit", "Dress", "Maxi dress", "Abaya", "Shirt", "Skirt", "Trousers", "Gown"],
    "seasonal": ["Coat", "Stole", "Scarf", "Cardigan", "Blazer", "Shawl", "Jacket"],
    "footwear": ["Heels", "Flats", "Embroidered flats", "Sandals", "Sneakers", "Loafers"],
    "jewellery": ["Earrings", "Necklace", "Bracelet", "Ring", "Bangle"],
    "bags": ["Tote", "Crossbody", "Clutch", "Shoulder Bag"],
    "makeup": ["Lipstick", "Blush", "Eyeshadow", "Highlighter"],
}

_mobilenet_model = None
_mobilenet_attempted = False
TFLITE_MODEL_PATH = Path(__file__).resolve().parent.parent / "ml_models" / "mobilenet_v2.tflite"


class _LiteMobileNet:
    """MobileNetV2 (ImageNet) converted to TensorFlow Lite. Same outputs as the
    Keras model, but the LiteRT runtime is ~10 MB so it fits on Vercel."""

    def __init__(self, path: Path):
        try:
            from ai_edge_litert.interpreter import Interpreter
        except ImportError:
            from tflite_runtime.interpreter import Interpreter  # older runtime name
        self._it = Interpreter(model_path=str(path))
        self._it.allocate_tensors()
        self._inp = self._it.get_input_details()[0]["index"]
        self._out = self._it.get_output_details()[0]["index"]

    def predict(self, batch, verbose: int = 0):
        self._it.set_tensor(self._inp, np.asarray(batch, dtype=np.float32))
        self._it.invoke()
        return self._it.get_tensor(self._out)


def _get_mobilenet():
    global _mobilenet_model, _mobilenet_attempted
    if _mobilenet_attempted:
        return _mobilenet_model
    _mobilenet_attempted = True
    # 1) TensorFlow Lite model (used on Vercel and locally when LiteRT is installed)
    if TFLITE_MODEL_PATH.exists():
        try:
            _mobilenet_model = _LiteMobileNet(TFLITE_MODEL_PATH)
            return _mobilenet_model
        except Exception as exc:
            print(f"[vision] TFLite model unavailable: {exc}")
    # 2) full TensorFlow/Keras, if installed
    try:
        from tensorflow.keras.applications import MobileNetV2

        try:
            _mobilenet_model = MobileNetV2(weights="imagenet")
        except Exception:
            _mobilenet_model = MobileNetV2(weights=None)
    except Exception:
        _mobilenet_model = None
    return _mobilenet_model
    _mobilenet_attempted = True
    try:
        from tensorflow.keras.applications import MobileNetV2

        try:
            _mobilenet_model = MobileNetV2(weights="imagenet")
        except Exception:
            _mobilenet_model = MobileNetV2(weights=None)
    except Exception:
        _mobilenet_model = None
    return _mobilenet_model


def validate_and_store_image(raw_bytes: bytes, content_type: str | None) -> Tuple[str, np.ndarray]:
    if not raw_bytes:
        raise ValueError("Empty image upload.")
    if len(raw_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Image exceeds 10 MB limit.")
    if content_type and not any(t in content_type.lower() for t in ("jpeg", "jpg", "png", "webp")):
        raise ValueError("Unsupported image format. Please upload JPEG, PNG, or WebP.")

    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None or bgr.size == 0:
        raise ValueError("Image file could not be decoded.")

    h, w = bgr.shape[:2]
    scale = min(1.0, 1024.0 / max(h, w))
    if scale < 1.0:
        bgr = cv2.resize(bgr, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)

    key = f"{uuid.uuid4().hex}.jpg"
    ok, encoded = cv2.imencode(".jpg", bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 88])
    if not ok:
        raise ValueError("Failed to normalize image.")
    jpeg_bytes = encoded.tobytes()

    return store_bytes(key, jpeg_bytes, "image/jpeg"), bgr


def cloud_storage_enabled() -> bool:
    return bool(SUPABASE_URL and SUPABASE_SERVICE_KEY)


def store_bytes(key: str, data: bytes, content_type: str) -> str:
    """Save a file in Supabase Storage when it is configured (returns its public URL),
    otherwise on the local disk (returns the bare key)."""
    if cloud_storage_enabled():
        try:
            resp = requests.post(
                f"{SUPABASE_URL}/storage/v1/object/{SUPABASE_BUCKET}/{key}",
                headers={
                    "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}",
                    "apikey": SUPABASE_SERVICE_KEY,
                    "Content-Type": content_type,
                    "x-upsert": "true",
                },
                data=data,
                timeout=20,
            )
            if resp.ok:
                return f"{SUPABASE_URL}/storage/v1/object/public/{SUPABASE_BUCKET}/{key}"
        except Exception:
            pass
    (STORAGE_DIR / key).write_bytes(data)
    return key


def load_stored_image(image_key: str) -> np.ndarray | None:
    if image_key.startswith("http://") or image_key.startswith("https://"):
        try:
            resp = requests.get(image_key, timeout=10)
            if resp.ok:
                arr = np.frombuffer(resp.content, dtype=np.uint8)
                return cv2.imdecode(arr, cv2.IMREAD_COLOR)
        except Exception:
            return None
        return None
    fp = STORAGE_DIR / image_key
    if not fp.exists():
        return None
    return cv2.imread(str(fp), cv2.IMREAD_COLOR)


def delete_stored_image(image_key: str) -> None:
    if not image_key:
        return
    marker = f"/storage/v1/object/public/{SUPABASE_BUCKET}/"
    if SUPABASE_URL and SUPABASE_SERVICE_KEY and marker in image_key:
        obj_key = image_key.split(marker, 1)[1]
        try:
            requests.delete(
                f"{SUPABASE_URL}/storage/v1/object/{SUPABASE_BUCKET}/{obj_key}",
                headers={
                    "Authorization": f"Bearer {SUPABASE_SERVICE_KEY}",
                    "apikey": SUPABASE_SERVICE_KEY,
                },
                timeout=8,
            )
        except Exception:
            pass
        return
    if image_key.startswith("http"):
        return
    fp = STORAGE_DIR / image_key
    if fp.exists():
        try:
            fp.unlink()
        except OSError:
            pass


_PALETTE_LAB: Dict[str, np.ndarray] = {}


def _rgb_to_lab(rgb_arr: np.ndarray) -> np.ndarray:
    arr = np.clip(np.asarray(rgb_arr, dtype=np.float32).reshape(-1, 1, 3) / 255.0, 0, 1)
    return cv2.cvtColor(arr, cv2.COLOR_RGB2LAB).reshape(-1, 3)


def _palette_lab() -> Dict[str, np.ndarray]:
    if not _PALETTE_LAB:
        for name, rgb in PALETTE_REFERENCE.items():
            _PALETTE_LAB[name] = _rgb_to_lab(np.array(rgb))[0]
    return _PALETTE_LAB


_ACHROMATIC = {"Grey", "White", "Black", "Silver", "Charcoal"}


def name_for_rgb(rgb) -> str:
    """Name a colour by perceptual (Lab) distance, giving hue more weight than lightness,
    and never calling a clearly coloured fabric grey/white/black."""
    lab = _rgb_to_lab(np.array(rgb))[0]
    chroma = float(np.hypot(lab[1], lab[2]))
    pal = _palette_lab()
    if chroma >= 8:
        names = [n for n in pal if n not in _ACHROMATIC]
    elif chroma < 4:
        names = [n for n in pal if n in _ACHROMATIC or n in ("Ivory", "Cream")]
    else:
        names = list(pal)

    def dist(n: str) -> float:
        d = lab - pal[n]
        return float(np.sqrt((d[0] * 0.5) ** 2 + d[1] ** 2 + d[2] ** 2))

    return min(names, key=dist)


def _foreground_pixels(rgb: np.ndarray) -> np.ndarray:
    """Return the garment's pixels, ignoring the photo background as far as possible."""
    h, w = rgb.shape[:2]
    scale = 160.0 / max(h, w)
    small = cv2.resize(rgb, (max(8, int(w * scale)), max(8, int(h * scale))), interpolation=cv2.INTER_AREA)
    sh, sw = small.shape[:2]

    mask = None
    try:
        gc_mask = np.zeros((sh, sw), np.uint8)
        mx, my = max(1, int(sw * 0.05)), max(1, int(sh * 0.04))
        bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
        bgr_small = cv2.cvtColor(small, cv2.COLOR_RGB2BGR)
        cv2.grabCut(bgr_small, gc_mask, (mx, my, sw - 2 * mx, sh - 2 * my), bgd, fgd, 4, cv2.GC_INIT_WITH_RECT)
        mask = (gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD)
        frac = float(mask.mean())
        if frac < 0.08 or frac > 0.97:
            mask = None
    except Exception:
        mask = None

    if mask is None:
        # Fallback: drop pixels that look like the border (background) colour.
        lab = _rgb_to_lab(small.reshape(-1, 3)).reshape(sh, sw, 3)
        bw = max(1, int(min(sh, sw) * 0.06))
        border = np.concatenate([lab[:bw].reshape(-1, 3), lab[-bw:].reshape(-1, 3), lab[:, :bw].reshape(-1, 3), lab[:, -bw:].reshape(-1, 3)])
        bg = np.median(border, axis=0)
        dist = np.linalg.norm(lab - bg, axis=2)
        mask = dist > 14
        if float(mask.mean()) < 0.08:
            mask = np.ones((sh, sw), bool)

    # Focus on the centre of the frame (where the garment sits in an outfit photo)
    # and drop skin-like pixels (face, hands) so they don't count as garment colours.
    yy, xx = np.mgrid[0:sh, 0:sw]
    centre = (xx > sw * 0.22) & (xx < sw * 0.78) & (yy > sh * 0.18) & (yy < sh * 0.88)
    ycrcb = cv2.cvtColor(small, cv2.COLOR_RGB2YCrCb)
    cr, cb = ycrcb[..., 1].astype(int), ycrcb[..., 2].astype(int)
    skin = (cr > 138) & (cr < 175) & (cb > 85) & (cb < 125) & (ycrcb[..., 0] > 60)
    focused = mask & centre & ~skin
    if focused.sum() >= max(60, mask.sum() * 0.15):
        mask = focused
    elif (mask & ~skin).sum() >= 60:
        mask = mask & ~skin

    px = small[mask].reshape(-1, 3).astype(np.float32)
    return px if len(px) >= 30 else small.reshape(-1, 3).astype(np.float32)


def analyze_garment_colors(bgr: np.ndarray, k: int = 4) -> List[Dict[str, Any]]:
    """Dominant garment colours: [{name, hex, share}] sorted by share."""
    rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
    px = _foreground_pixels(rgb)
    lab = _rgb_to_lab(px)
    n_clusters = min(k, max(1, len(np.unique(px.astype(np.uint8), axis=0))))
    km = KMeans(n_clusters=n_clusters, n_init=5, random_state=42)
    labels = km.fit_predict(lab)
    counts = np.bincount(labels, minlength=n_clusters).astype(float)
    merged: Dict[str, Dict[str, Any]] = {}
    for cid in range(n_clusters):
        members = px[labels == cid]
        if len(members) == 0:
            continue
        mean_rgb = members.mean(axis=0)
        name = name_for_rgb(mean_rgb)
        share = counts[cid] / counts.sum()
        if name in merged:
            m = merged[name]
            tot = m["share"] + share
            m["rgb"] = (m["rgb"] * m["share"] + mean_rgb * share) / tot
            m["share"] = tot
        else:
            merged[name] = {"name": name, "rgb": mean_rgb, "share": share}
    out = sorted(merged.values(), key=lambda m: -m["share"])
    result = []
    for m in out:
        if result and m["share"] < 0.07:
            continue
        r, g, b = [int(np.clip(c, 0, 255)) for c in m["rgb"]]
        result.append({"name": m["name"], "hex": f"#{r:02X}{g:02X}{b:02X}", "share": round(float(m["share"]), 3)})
    return result[:3] or [{"name": "Neutral", "hex": "#D9B79A", "share": 1.0}]


def detail_level(bgr: np.ndarray) -> float:
    """Edge density on the garment area, used to tell embroidered/printed from plain fabric."""
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    h, w = gray.shape[:2]
    crop = gray[int(h * 0.12): int(h * 0.88), int(w * 0.15): int(w * 0.85)]
    scale = 400.0 / max(crop.shape[:2])
    crop = cv2.resize(crop, (max(8, int(crop.shape[1] * scale)), max(8, int(crop.shape[0] * scale))))
    edges = cv2.Canny(crop, 60, 150)
    return float(np.mean(edges > 0))


def extract_palette_kmeans(bgr: np.ndarray, k: int = 3) -> Tuple[List[str], str]:
    colours = analyze_garment_colors(bgr, k=max(3, k + 1))
    return [c["name"] for c in colours][:3], colours[0]["hex"]


def recognize_garment(image_key: str, category: str, manual_name: str = "") -> Dict[str, Any]:
    bgr = load_stored_image(image_key)
    if bgr is None:
        raise RuntimeError("Stored garment image unavailable for recognition.")

    dominant_colors, primary_hex = extract_palette_kmeans(bgr)
    primary_color = dominant_colors[0]

    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 60, 150)
    edge_density = float(np.mean(edges > 0))
    pattern = "Floral" if edge_density > 0.14 else "Patterned" if edge_density > 0.08 else "Solid"

    h, w = bgr.shape[:2]
    aspect = h / max(1, w)
    vocab = CATEGORY_VOCAB.get(category, ["Garment"])

    mobilenet = _get_mobilenet()
    cnn_confidence = 0.78
    if mobilenet is not None:
        try:
            rgb_224 = cv2.resize(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB), (224, 224))
            inp = np.expand_dims(rgb_224.astype(np.float32) / 127.5 - 1.0, axis=0)
            preds = mobilenet.predict(inp, verbose=0)
            top_prob = float(np.max(preds))
            cnn_confidence = float(np.clip(0.58 + top_prob * 0.45, 0.55, 0.96))
        except Exception:
            cnn_confidence = 0.74

    if category == "clothing":
        inferred_type = "Tunic" if aspect > 1.15 else "Shirt"
        if edge_density > 0.12:
            cnn_confidence = min(cnn_confidence, 0.64)
    elif category == "seasonal":
        inferred_type = "Stole" if edge_density > 0.11 else "Coat"
        if inferred_type == "Stole":
            cnn_confidence = min(cnn_confidence, 0.65)
    elif category == "footwear":
        inferred_type = "Embroidered flats" if edge_density > 0.10 else "Flats"
        if inferred_type == "Embroidered flats":
            cnn_confidence = min(cnn_confidence, 0.66)
    elif category == "jewellery":
        inferred_type = vocab[0]
    elif category == "bags":
        inferred_type = "Clutch" if aspect < 0.75 else "Tote"
    else:
        inferred_type = vocab[0]

    uncertain_fields: List[str] = []
    if cnn_confidence < CONFIDENCE_THRESHOLD:
        uncertain_fields = ["garment_type", "pattern"] if category in ("clothing", "seasonal") else ["garment_type"]

    avg_b, avg_g, avg_r = [float(x) for x in bgr.mean(axis=(0, 1))]
    season = "Autumn" if avg_r > avg_b + 12 else "Summer" if (avg_r + avg_g + avg_b) / 3 > 175 else "Winter"

    display_name = manual_name.strip() if manual_name.strip() else f"{primary_color} {inferred_type.lower()}"
    tags: Dict[str, Any] = {
        "name": display_name,
        "garment_type": inferred_type,
        "color": primary_color,
        "dominant_colors": dominant_colors,
        "hex": primary_hex,
        "pattern": pattern,
        "season": season,
        "occasion": "Festive" if pattern != "Solid" and category in ("clothing", "seasonal") else "Casual",
        "confidence": round(cnn_confidence, 2),
        "uncertain_fields": uncertain_fields,
    }
    if category == "jewellery":
        tags["metal_tone"] = "Gold" if avg_r > avg_b + 8 else "Silver"

    return {
        "tags": tags,
        "needs_review": len(uncertain_fields) > 0,
    }


def estimate_skin_tone_profile(raw_bytes: bytes) -> Dict[str, Any]:
    if not raw_bytes:
        raise ValueError("Please supply a selfie photograph.")
    if len(raw_bytes) > MAX_IMAGE_BYTES:
        raise ValueError("Selfie exceeds 10 MB limit.")

    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr is None or bgr.size == 0:
        raise ValueError("Unreadable selfie image. Please retry or skip profiling.")

    # Big phone photos: work on a smaller copy (faster, same colours).
    h0, w0 = bgr.shape[:2]
    scale = 1000.0 / max(h0, w0)
    if scale < 1:
        bgr = cv2.resize(bgr, (int(w0 * scale), int(h0 * scale)), interpolation=cv2.INTER_AREA)

    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    faces = []
    # OpenCV 4 ships the Haar face detector; OpenCV 5 moved it out, so fall back gracefully.
    if hasattr(cv2, "CascadeClassifier") and hasattr(cv2, "data"):
        try:
            detector = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
            faces = detector.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=4, minSize=(48, 48))
        except Exception:
            faces = []

    if len(faces) > 0:
        x, y, w, h = max(faces, key=lambda rect: rect[2] * rect[3])
        roi = bgr[y + int(h * 0.25) : y + int(h * 0.85), x + int(w * 0.2) : x + int(w * 0.8)]
    else:
        # No detector (or no face found): a selfie has the face near the upper centre.
        H, W = bgr.shape[:2]
        roi = bgr[int(H * 0.15) : int(H * 0.65), int(W * 0.25) : int(W * 0.75)]
    if roi.size == 0:
        raise ValueError("Could not isolate facial region. Please retry or skip.")

    # Keep only skin-coloured pixels; if too few, the photo has no visible face.
    ycrcb_all = cv2.cvtColor(roi, cv2.COLOR_BGR2YCrCb)
    skin_mask = cv2.inRange(ycrcb_all, np.array([30, 133, 77]), np.array([240, 173, 127]))
    if len(faces) == 0 and int((skin_mask > 0).sum()) < 0.04 * skin_mask.size:
        raise ValueError("No clear face found. Please use a front-facing selfie in good light.")

    ycrcb = cv2.cvtColor(roi, cv2.COLOR_BGR2YCrCb)
    mask = cv2.inRange(ycrcb, np.array([30, 133, 77]), np.array([240, 173, 127]))
    skin_pixels = roi[mask > 0]
    if len(skin_pixels) < 30:
        skin_pixels = roi.reshape(-1, 3)

    km = KMeans(n_clusters=1, n_init=5, random_state=42)
    km.fit(skin_pixels.astype(np.float32))
    b_val, g_val, r_val = km.cluster_centers_[0]
    luminance = 0.299 * r_val + 0.587 * g_val + 0.114 * b_val

    if luminance >= 170:
        band = "light"
        palette = ["Blush", "Ivory", "Sage", "Navy", "Rose"]
    elif luminance >= 115:
        band = "medium"
        palette = ["Camel", "Cream", "Terracotta", "Olive", "Gold"]
    else:
        band = "deep"
        palette = ["Ivory", "Gold", "Maroon", "Peach", "Espresso"]

    return {
        "profile": band,
        "palette": palette,
    }
