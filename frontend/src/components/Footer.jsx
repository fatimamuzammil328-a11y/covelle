import React from "react";
import { Link } from "react-router-dom";
import { useWardrobe } from "../context/WardrobeContext";
import Brand, { BRAND_FULL } from "./Brand";

export default function Footer() {
  const { isOffline, dbBackend, wsConnected } = useWardrobe();
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <Brand />
            <p className="small muted" style={{ maxWidth: 300 }}>
              A calm, beautiful home for everything you own. Catalogue, plan, get styled and wear more of your wardrobe.
            </p>
          </div>
          <div>
            <h5>Wardrobe</h5>
            <ul>
              <li><Link to="/closet">Digital Closet</Link></li>
              <li><Link to="/closet?add=1">Add a piece</Link></li>
              <li><Link to="/closet?cat=clothing">Clothing</Link></li>
              <li><Link to="/closet?cat=footwear">Footwear</Link></li>
              <li><Link to="/closet?cat=jewellery">Jewellery</Link></li>
              <li><Link to="/closet?cat=bags">Handbags</Link></li>
            </ul>
          </div>
          <div>
            <h5>Styling</h5>
            <ul>
              <li><Link to="/planner">Outfit builder</Link></li>
              <li><Link to="/stylist">AI stylist</Link></li>
              <li><Link to="/stylist?tab=looks">Looks for today</Link></li>
              <li><Link to="/stylist?tab=profile">Colour profile</Link></li>
              <li><Link to="/trends">Wear insights</Link></li>
            </ul>
          </div>
          <div>
            <h5>Account</h5>
            <ul>
              <li><Link to="/account">Profile &amp; settings</Link></li>
              <li><Link to="/account#inventory">Inventory</Link></li>
              <li><Link to="/trends#reminders">Reminders</Link></li>
              <li><Link to="/contact">Contact us</Link></li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} {BRAND_FULL} · Intelligent Virtual Wardrobe System</span>
          <span className={`status-dot ${isOffline ? "off" : ""}`}>
            <i />
            {isOffline ? "Server offline" : `Connected · ${dbBackend === "postgresql" ? "PostgreSQL" : "SQLite"}${wsConnected ? " · live sync" : ""}`}
          </span>
        </div>
      </div>
    </footer>
  );
}
