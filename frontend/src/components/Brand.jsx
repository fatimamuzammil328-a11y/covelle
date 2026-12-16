import React from "react";
import { Link } from "react-router-dom";
import { Hanger } from "./Icons";

export const BRAND_NAME = "Covelle";
export const BRAND_TAGLINE = "Digital Wardrobe";
export const BRAND_FULL = `${BRAND_NAME} ${BRAND_TAGLINE}`;

export default function Brand({ to = "/", onClick }) {
  const inner = (
    <>
      <span className="brand-mark" aria-hidden="true">
        <Hanger />
      </span>
      <span className="brand-text">
        <b>{BRAND_NAME}</b>
        <small>{BRAND_TAGLINE}</small>
      </span>
    </>
  );
  if (!to) return <span className="brand">{inner}</span>;
  return (
    <Link to={to} className="brand" aria-label={`${BRAND_FULL} home`} onClick={onClick}>
      {inner}
    </Link>
  );
}
