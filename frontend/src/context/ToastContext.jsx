import React, { createContext, useContext, useState, useCallback } from "react";

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const showToast = useCallback((title, subtitle = "", type = "info") => {
    const id = Date.now() + Math.random().toString(36).substring(2, 7);
    setToasts((prev) => [...prev, { id, title, subtitle, type, entering: true }]);

    // Trigger enter animation on next tick
    setTimeout(() => {
      setToasts((prev) =>
        prev.map((t) => (t.id === id ? { ...t, entering: false, visible: true } : t))
      );
    }, 20);

    // Fade out after 3.4 seconds
    setTimeout(() => {
      setToasts((prev) =>
        prev.map((t) => (t.id === id ? { ...t, visible: false } : t))
      );
      // Remove from array after transition completes (800ms)
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 800);
    }, 3400);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="toast-wrap" id="toasts">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`toast ${toast.type === "error" ? "error" : ""} ${toast.visible ? "in" : ""}`}
          >
            <span className="ico">
              <svg viewBox="0 0 24 24">
                {toast.type === "error" ? <path d="M12 7v6M12 17h.01" /> : <path d="M20 6L9 17l-5-5" />}
              </svg>
            </span>
            <span>
              <b>{toast.title}</b>
              {toast.subtitle && <small>{toast.subtitle}</small>}
            </span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return ctx;
}
