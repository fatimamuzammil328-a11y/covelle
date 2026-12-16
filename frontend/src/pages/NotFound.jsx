import React, { useEffect } from "react";
import { Link } from "react-router-dom";

export default function NotFound() {
  useEffect(() => {
    document.title = "Not found · Covelle Digital Wardrobe";
  }, []);

  return (
    <section className="cta-big">
      <div className="container">
        <span className="eyebrow">Error 404</span>
        <h2>
          This page is <em>out of season</em>.
        </h2>
        <p className="lede">The page you're looking for doesn't exist or has moved.</p>
        <Link className="btn btn-primary" to="/">
          Back to home
        </Link>
      </div>
    </section>
  );
}
