import React, { useState } from "react";
import { useWardrobe } from "../context/WardrobeContext";
import { useToast } from "../context/ToastContext";
import { CATEGORY_META, ZONE_LABELS, getLetter } from "../data/wardrobeData";
import { resolveAssetUrl } from "../services/api";

export default function ClosetCard({ item, index = 0, onReview, compact = false }) {
  const [imgError, setImgError] = useState(false);
  const { setOutfitPiece, retryGarmentItem, isOffline } = useWardrobe();
  const { showToast } = useToast();

  const state = item.state || "Ready";
  const isReview = state === "Review";
  const isPending = state === "Pending" || state === "Processing";
  const isFailed = state === "Failed";

  const addToPlanner = () => {
    setOutfitPiece(item.zone, item.id);
    showToast("Added to outfit", `${item.name} is now your ${ZONE_LABELS[item.zone]?.toLowerCase() || item.zone}`);
  };

  const retry = async () => {
    try {
      await retryGarmentItem(item.id);
      showToast("Analysing again", "We'll update the tags in a moment");
    } catch (err) {
      showToast("Retry failed", err.message, "error");
    }
  };

  const wornText =
    item.wear_count > 0
      ? item.worn_days_ago === 0
        ? "Worn today"
        : `Worn ${item.worn_days_ago}d ago`
      : "Not worn yet";

  return (
    <article className="p-card" style={{ animationDelay: `${Math.min(index, 12) * 0.04}s` }}>
      <div className="media">
        {!imgError && item.image ? (
          <img loading="lazy" src={resolveAssetUrl(item.image)} alt={item.name} onError={() => setImgError(true)} />
        ) : (
          <span className="letter">{getLetter(item.name)}</span>
        )}
        {item.category !== "jewellery" && <span className="tag-l">{item.season}</span>}
        {state !== "Ready" && (
          <span className={`tag-r ${isReview ? "review" : isPending ? "pending" : isFailed ? "failed" : ""}`}>
            {isPending ? "Analysing" : isReview ? "Check tags" : state}
          </span>
        )}
        {isPending && (
          <div className="spinner">
            <span className="spin" />
          </div>
        )}
        {!compact && !isPending && (
          <div className="quick">
            {state === "Ready" && (
              <button className="btn btn-primary" onClick={addToPlanner}>
                + Outfit
              </button>
            )}
            {isFailed && !isOffline && !(item.image_key || "").toLowerCase().endsWith(".svg") && (
              <button className="btn btn-primary" onClick={retry}>
                Retry
              </button>
            )}
            {!isOffline && onReview && (
              <button className="btn btn-light" onClick={() => onReview(item)}>
                {isReview ? "Review" : "Edit"}
              </button>
            )}
          </div>
        )}
      </div>
      <div className="info">
        <span className="cat">{item.garment_type || CATEGORY_META[item.category]?.label || item.category}</span>
        <h4>{item.name}</h4>
        <div className="row">
          <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <i className="dot" style={{ background: item.hex || "#D9B79A" }} />
            {item.color}
          </span>
          <span className="sep" />
          <span>{item.occasion}</span>
          {!compact && (
            <>
              <span className="sep" />
              <span>{wornText}</span>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
