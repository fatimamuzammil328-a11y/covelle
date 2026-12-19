import { getAuthToken } from "./api";

// Backend URL comes from VITE_API_URL (set in Vercel). In dev it falls back to ""
// so the Vite proxy forwards /api to localhost:8000; a production build without
// the variable falls back to a local backend.
const API_BASE = (
  import.meta.env.VITE_API_URL || (import.meta.env.DEV ? "" : "http://localhost:8000")
).replace(/\/$/, "");

export class StylistError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function shrinkImage(file) {
  try {
    if (!file || !file.type.startsWith("image/")) return file;
    const bmp = await createImageBitmap(file);
    const maxDim = Math.max(bmp.width, bmp.height);
    const k = Math.min(1, 1280 / maxDim);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) =>
      canvas.toBlob((blob) => resolve(blob || file), "image/jpeg", 0.86)
    );
  } catch {
    return file;
  }
}

export async function analyzeGarment({
  photo,
  occasion = "",
  notes = "",
  language = "English",
}) {
  const formData = new FormData();
  const shrunk = await shrinkImage(photo);
  formData.append("photo", shrunk, "garment.jpg");
  formData.append("occasion", occasion);
  formData.append("language", language);
  formData.append("notes", notes);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);
  const token = getAuthToken();

  let res;
  try {
    res = await fetch(`${API_BASE}/api/stylist`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeoutId);
    if (err?.name === "AbortError") {
      throw new StylistError("The stylist took too long to answer. Please try again.", 408);
    }
    throw new StylistError("Can't reach the wardrobe server. Is the backend running?", 503);
  }
  clearTimeout(timeoutId);

  if (res.ok) {
    return await res.json();
  }
  const errBody = await res.json().catch(() => ({}));
  throw new StylistError(errBody.detail || errBody.error || "Could not analyse this photo", res.status);
}
