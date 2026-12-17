export function getCurrentSeason(date = new Date()) {
  const month = date.getMonth() + 1;
  if (month === 12 || month <= 2) return "Winter";
  if (month <= 5) return "Spring";
  if (month <= 8) return "Summer";
  return "Autumn";
}

export const SEASON = getCurrentSeason();
export const SEASONS = ["Autumn", "Winter", "Spring", "Summer"];

export const CATEGORIES = {
  clothing: "dress",
  seasonal: "dress",
  footwear: "shoes",
  jewellery: "jewellery",
  bags: "bag",
  makeup: "makeup",
};

export const CATEGORY_TABS = [
  { id: "all", label: "All" },
  { id: "clothing", label: "Clothing" },
  { id: "seasonal", label: "Seasonal Wear" },
  { id: "footwear", label: "Footwear" },
  { id: "jewellery", label: "Jewellery" },
  { id: "bags", label: "Handbags" },
  { id: "makeup", label: "Makeup" },
];

export const PATTERNS = ["Solid", "Floral", "Geometric", "Embroidered", "Striped", "Woven", "Printed"];

export const GARMENT_VOCABULARY = {
  clothing: ["Tunic", "Suit", "Dress", "Maxi dress", "Abaya", "Shirt", "Skirt", "Trousers", "Gown"],
  seasonal: ["Coat", "Stole", "Scarf", "Cardigan", "Blazer", "Shawl", "Jacket"],
  footwear: ["Heels", "Flats", "Embroidered flats", "Sandals", "Sneakers", "Loafers"],
  jewellery: ["Earrings", "Necklace", "Bracelet", "Ring", "Bangle"],
  bags: ["Tote", "Crossbody", "Clutch", "Shoulder Bag"],
  makeup: ["Lipstick", "Blush", "Eyeshadow", "Highlighter"],
};

export const ZONE_LABELS = {
  dress: "Outfit",
  shoes: "Shoes",
  jewellery: "Jewellery",
  bag: "Bag",
  makeup: "Makeup",
};

export const OCCASIONS = [
  "Casual",
  "Office",
  "Wedding",
  "Festive",
  "Evening",
  "Formal",
  "Travel",
  "Everyday",
];

export const STYLIST_OCCASIONS = [
  "Casual",
  "Office",
  "Wedding",
  "Festive",
  "Evening",
  "Formal",
  "Travel",
];

export const STYLIST_LANGUAGES = ["English"];

export function img(photoId, w = 600) {
  return `https://images.unsplash.com/photo-${photoId}?auto=format&fit=crop&w=${w}&q=80`;
}

export const DEFAULT_IMAGES = {
  clothing: img("1591047139829-d91aecb6caea"),
  seasonal: img("1591047139829-d91aecb6caea"),
  footwear: img("1535043934128-cf0b28d52f95"),
  jewellery: img("1611591437281-460bfbe1220a"),
  bags: img("1584917865442-de89df76afd3"),
  makeup: img("1586495777744-4413f21062fa"),
};

function seed(id, name, category, hex, color, season, occasion, worn, photo) {
  return {
    id,
    name,
    category,
    zone: CATEGORIES[category],
    hex,
    color,
    pattern: "Solid",
    season,
    occasion,
    state: "Ready",
    version: 1,
    worn_days_ago: worn,
    image: img(photo),
  };
}

export const INITIAL_ITEMS = [
  seed("i1", "Camel wrap coat", "seasonal", "#D9B79A", "Camel", "Autumn", "Office", 4, "1591047139829-d91aecb6caea"),
  seed("i2", "Blush maxi abaya", "clothing", "#E9C6C0", "Blush", "Autumn", "Evening", 12, "1746366618640-9b0257c3cd64"),
  seed("i3", "Ivory linen tunic", "clothing", "#F2EBDF", "Ivory", "Summer", "Casual", 47, "1765691893497-4b3d3989ddb9"),
  seed("i4", "Pleated maxi skirt", "clothing", "#CBB6A6", "Taupe", "Autumn", "Office", 21, "1552874869-5c39ec9288dc"),
  seed("i8", "Nude block heels", "footwear", "#E4C3A5", "Nude", "Autumn", "Formal", 9, "1535043934128-cf0b28d52f95"),
  seed("i9", "Cream embroidered flats", "footwear", "#F2EBDF", "Cream", "Autumn", "Office", 3, "1777980336081-5c5c2fbd0441"),
  seed("i10", "Ivory low sneakers", "footwear", "#F6F1E8", "Ivory", "Summer", "Casual", 54, "1597350584914-55bb62285896"),
  seed("i11", "Pearl drop earrings", "jewellery", "#F6F1E8", "Pearl", "Autumn", "Wedding", 42, "1611591437281-460bfbe1220a"),
  seed("i12", "Gold layered necklace", "jewellery", "#D9A98B", "Gold", "Autumn", "Office", 7, "1599643478518-a784e5dc4c8f"),
  seed("i13", "Muted brass cuff", "jewellery", "#C08D76", "Brass", "Winter", "Formal", 63, "1602173574767-37ac01994b2a"),
  seed("i14", "Tan structured tote", "bags", "#C89B76", "Tan", "Autumn", "Office", 6, "1584917865442-de89df76afd3"),
  seed("i15", "Blush crossbody", "bags", "#E9C6C0", "Blush", "Summer", "Casual", 74, "1566150905458-1bf1fc113f0d"),
  seed("i16", "Woven evening clutch", "bags", "#D9CBBB", "Straw", "Autumn", "Wedding", 38, "1591561954557-26941169b49e"),
  seed("i17", "Rose nude lipstick", "makeup", "#D99A91", "Rose", "Autumn", "Everyday", 2, "1586495777744-4413f21062fa"),
  seed("i18", "Soft peach blush", "makeup", "#F3C6AE", "Peach", "Summer", "Everyday", 35, "1596462502278-27bfdc403348"),
  seed("i19", "Warm taupe palette", "makeup", "#BFA48F", "Taupe", "Autumn", "Formal", 16, "1512496015851-a90fb38ba796"),
];

export const LOOKS_CONFIG = [
  {
    key: "office",
    label: "Office",
    title: "Office, polished",
    blurb: "A camel coat in warm tones, softened with a little gold.",
    itemIds: ["i1", "i9", "i12", "i14", "i19"],
  },
  {
    key: "evening",
    label: "Evening",
    title: "Evening, soft glow",
    blurb: "A blush abaya with pearls and a woven clutch.",
    itemIds: ["i2", "i8", "i11", "i16", "i17"],
  },
  {
    key: "weekend",
    label: "Weekend",
    title: "Weekend, easy",
    blurb: "A pleated maxi skirt with sneakers and a blush crossbody.",
    itemIds: ["i4", "i10", "i11", "i15", "i17"],
  },
];

export function getLetter(name) {
  if (!name) return "•";
  const match = name.match(/[a-zA-Z0-9]/);
  return match ? match[0].toUpperCase() : "•";
}

export function calculateLookScore(items, season = SEASON) {
  if (!items || items.length === 0) return 0;
  let score = 28 + items.length * 13;
  for (const it of items) {
    if (it.season !== season) score -= 6;
    const w = it.worn_days_ago || 0;
    if (w > 60) score -= 3;
    else if (w < 15) score += 3;
  }
  return Math.max(20, Math.min(98, score));
}

export const CATEGORY_META = {
  clothing: { label: "Clothing", tagline: "Tunics, dresses & more", image: img("1762376128087-bc29c6df08c0", 700) },
  seasonal: { label: "Seasonal", tagline: "Coats, shawls & layers", image: img("1591047139829-d91aecb6caea", 700) },
  footwear: { label: "Footwear", tagline: "Heels, flats, sandals", image: img("1535043934128-cf0b28d52f95", 700) },
  jewellery: { label: "Jewellery", tagline: "Pearls, gold & silver", image: img("1611591437281-460bfbe1220a", 700) },
  bags: { label: "Handbags", tagline: "Totes, clutches", image: img("1584917865442-de89df76afd3", 700) },
  makeup: { label: "Makeup", tagline: "Lips, cheeks, eyes", image: img("1586495777744-4413f21062fa", 700) },
};

export const ZONE_ORDER = ["dress", "shoes", "jewellery", "bag", "makeup"];

export const HERO_IMAGES = {
  main: img("1668028563825-f3b7138db3de", 1100),
  top: img("1585728748176-455ac5eed962", 700),
  bottom: img("1445205170230-053b83016050", 700),
  band: img("1490481651871-ab68de25d43d", 1200),
  auth: img("1762605135012-56a59a059e60", 900),
};

export const GALLERY_IMAGES = [
  { src: img("1728487235101-664d87965931", 1100), caption: "Long abaya, soft layers" },
  { src: img("1736342182642-e2042084f47c", 700), caption: "Navy satin, softly draped" },
  { src: img("1611591437281-460bfbe1220a", 700), caption: "Pearl drops" },
  { src: img("1584917865442-de89df76afd3", 700), caption: "Structured tote" },
  { src: img("1535043934128-cf0b28d52f95", 700), caption: "Nude block heels" },
];

export const COLOR_SWATCHES = {
  ivory: "#F2EBDF", cream: "#F6F0E4", blush: "#E9C6C0", rose: "#D99A91", camel: "#D9B79A", tan: "#C89B76",
  taupe: "#AF9B8A", sage: "#B6C2AE", olive: "#6B705C", espresso: "#5C4033", charcoal: "#36322E", navy: "#303E54",
  terracotta: "#C07D66", peach: "#F3C6AE", maroon: "#7A2E38", gold: "#D9A98B", silver: "#C4C8CC", pearl: "#F6F1E8",
  black: "#111111", white: "#FFFFFF", nude: "#E4C3A5", brass: "#C08D76", straw: "#D9CBBB", red: "#B5303A",
};

export function swatchFor(name, fallback = "#D9B79A") {
  if (!name) return fallback;
  return COLOR_SWATCHES[String(name).toLowerCase()] || fallback;
}

export function imageFromKey(key) {
  if (!key) return "";
  return key.startsWith("http") ? key : `/api/images/${key}`;
}
