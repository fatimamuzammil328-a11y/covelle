import React from "react";

const img = (id, w = 420) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=${w}&q=80`;

// Two soft arch photos for the right side of each page header (covered, elegant looks only).
export const HERO_ART = {
  closet: ["1762376128087-bc29c6df08c0", "1622780432053-767528938f34"],
  stylist: ["1724412665971-114bd351a42d", "1765691893371-7e21adc87f66"],
  planner: ["1752794673269-dc356838c5fd", "1682822749969-61a63203c501"],
  insights: ["1733731402869-57e0cce24aea", "1611591437281-460bfbe1220a"],
  contact: ["1728487235101-664d87965931", "1584917865442-de89df76afd3"],
  account: ["1668028554553-f83cac89ce0f", "1767975793161-654f0b6d9b40"],
};

export default function HeroArt({ page }) {
  const [a, b] = HERO_ART[page] || [];
  if (!a) return null;
  return (
    <div className="hero-art" aria-hidden="true">
      <div className="ha-main"><img src={img(a, 460)} alt="" /></div>
      {b && <div className="ha-side"><img src={img(b, 300)} alt="" /></div>}
    </div>
  );
}
