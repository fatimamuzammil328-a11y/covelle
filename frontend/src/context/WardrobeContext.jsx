import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import {
  INITIAL_ITEMS,
  CATEGORIES,
  SEASONS,
  SEASON,
} from "../data/wardrobeData";
import { api, getAuthToken, setAuthToken, openSyncSocket } from "../services/api";

const WardrobeContext = createContext(null);

const CACHE_KEY_ITEMS = "wardrobe_offline_items_v1";
const CACHE_KEY_DRAFT = "wardrobe_draft_v1";

const EMPTY_OUTFIT = {
  dress: null,
  shoes: null,
  jewellery: null,
  bag: null,
  makeup: null,
};

export function WardrobeProvider({ children }) {
  const [account, setAccount] = useState(null);
  const [items, setItems] = useState(() => {
    try {
      const saved = localStorage.getItem(CACHE_KEY_ITEMS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [looks, setLooks] = useState([]);
  const [colourProfile, setColourProfile] = useState({ enabled: false, profile: null, palette: [] });
  const [reminders, setReminders] = useState([]);
  const [activeSeason, setActiveSeason] = useState(SEASON);
  const [isOffline, setIsOffline] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [dbBackend, setDbBackend] = useState("connecting");

  const [outfit, setOutfit] = useState(() => {
    try {
      const saved = localStorage.getItem(CACHE_KEY_DRAFT);
      if (saved) return { ...EMPTY_OUTFIT, ...JSON.parse(saved) };
    } catch {
      // ignore
    }
    return { ...EMPTY_OUTFIT };
  });

  const [undoStack, setUndoStack] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const [lockedZones, setLockedZones] = useState({});
  const [authOpen, setAuthOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const socketRef = useRef(null);
  const pollRef = useRef(null);

  const loadOwnerWorkspace = useCallback(async () => {
    try {
      const health = await api.getHealth().catch(() => null);
      if (health?.database) setDbBackend(health.database);

      let token = getAuthToken();
      let me = null;
      if (token) {
        try {
          me = await api.getMe();
        } catch {
          setAuthToken("");
          token = "";
        }
      }
      if (!token) {
        const demo = await api.demoLogin();
        setAuthToken(demo.token);
        me = demo.account;
      }
      setAccount(me);

      const [dbItems, dbLooks, dbProfile, dbReminders] = await Promise.all([
        api.getItems(),
        api.getLooks(),
        api.getProfile(),
        api.getReminders(),
      ]);

      setItems(dbItems);
      localStorage.setItem(CACHE_KEY_ITEMS, JSON.stringify(dbItems));
      setLooks(dbLooks);
      setColourProfile(dbProfile);
      setReminders(dbReminders);
      setIsOffline(false);

      setOutfit((prev) => {
        const hasAny = Object.values(prev).some(Boolean);
        if (hasAny) return prev;
        if (dbLooks[0]?.zones) return { ...EMPTY_OUTFIT, ...dbLooks[0].zones };
        return prev;
      });
    } catch {
      setIsOffline(true);
      setDbBackend("offline-read-only");
      setItems((prev) => (prev.length ? prev : INITIAL_ITEMS));
    } finally {
      setLoading(false);
    }
  }, []);

  // Keep refreshing while any uploaded photo is still being analysed.
  const refreshItemsUntilSettled = useCallback(() => {
    if (pollRef.current) clearTimeout(pollRef.current);
    let attempts = 0;
    const tick = async () => {
      attempts += 1;
      try {
        const fresh = await api.getItems();
        setItems(fresh);
        localStorage.setItem(CACHE_KEY_ITEMS, JSON.stringify(fresh));
        const busy = fresh.some((i) => i.state === "Pending" || i.state === "Processing");
        if (busy && attempts < 30) pollRef.current = setTimeout(tick, 2000);
      } catch {
        if (attempts < 30) pollRef.current = setTimeout(tick, 3000);
      }
    };
    pollRef.current = setTimeout(tick, 1200);
  }, []);

  useEffect(() => () => pollRef.current && clearTimeout(pollRef.current), []);

  useEffect(() => {
    loadOwnerWorkspace();
  }, [loadOwnerWorkspace]);

  useEffect(() => {
    const token = getAuthToken();
    if (!token || isOffline) return;

    if (socketRef.current) {
      socketRef.current.close();
    }
    const ws = openSyncSocket(
      token,
      (event) => {
        if (["item_updated", "item_removed", "look_saved", "wear_logged"].includes(event.type)) {
          Promise.all([api.getItems(), api.getLooks(), api.getReminders()])
            .then(([newItems, newLooks, newReminders]) => {
              setItems(newItems);
              localStorage.setItem(CACHE_KEY_ITEMS, JSON.stringify(newItems));
              setLooks(newLooks);
              setReminders(newReminders);
            })
            .catch(() => {});
        }
      },
      (connected) => setWsConnected(connected)
    );
    socketRef.current = ws;

    return () => {
      ws?.close();
    };
  }, [account?.id, isOffline]);

  useEffect(() => {
    try {
      localStorage.setItem(CACHE_KEY_DRAFT, JSON.stringify(outfit));
    } catch {
      // ignore
    }
  }, [outfit]);

  const startSession = async (res) => {
    setAuthToken(res.token);
    setAccount(res.account);
    setOutfit({ ...EMPTY_OUTFIT });
    await loadOwnerWorkspace();
    return res.account;
  };

  const signIn = async (login, password) => startSession(await api.login({ login, password }));

  // Emails a code and returns { ticket, ... }; confirmEmail creates the account once it is entered.
  const registerAccount = (login, password, displayName) =>
    api.register({ login, password, display_name: displayName });

  const confirmEmail = async (ticket, code) => startSession(await api.verifyEmail({ ticket, code }));

  const resetPassword = async (ticket, code, newPassword) =>
    startSession(await api.resetPassword({ ticket, code, new_password: newPassword }));

  const signOut = async () => {
    setAuthToken("");
    localStorage.removeItem(CACHE_KEY_ITEMS);
    localStorage.removeItem(CACHE_KEY_DRAFT);
    setItems([]);
    setLooks([]);
    setOutfit({ ...EMPTY_OUTFIT });
    await loadOwnerWorkspace();
  };

  const addItem = async ({ name, category, season, color, pattern, occasion, garment_type }) => {
    if (isOffline) return { error: "Offline read-only mode active." };
    const cleanName = (name || "").trim().slice(0, 60);
    if (!cleanName) return { error: "Item name is required" };
    if (!CATEGORIES[category]) return { error: "Unknown category" };
    if (!SEASONS.includes(season)) return { error: "Unknown season" };

    try {
      const created = await api.createItem({
        name: cleanName,
        category,
        season,
        color,
        pattern: pattern || "Solid",
        occasion: occasion || "Casual",
        garment_type: garment_type || "",
      });
      setItems((prev) => [created, ...prev]);
      return { item: created };
    } catch (err) {
      return { error: err.message || "Could not add item" };
    }
  };

  const uploadGarmentItem = async ({ photo, category, name }) => {
    if (isOffline) throw new Error("Offline read-only mode active.");
    const fd = new FormData();
    fd.append("photo", photo);
    fd.append("category", category);
    fd.append("name", name || "");
    const pendingItem = await api.uploadItemImage(fd);
    setItems((prev) => [pendingItem, ...prev.filter((i) => i.id !== pendingItem.id)]);
    refreshItemsUntilSettled();
    return pendingItem;
  };

  const updateGarmentItem = async (itemId, updates) => {
    if (isOffline) throw new Error("Offline read-only mode active.");
    const updated = await api.updateItem(itemId, updates);
    setItems((prev) => prev.map((it) => (it.id === itemId ? updated : it)));
    return updated;
  };

  const retryGarmentItem = async (itemId) => {
    if (isOffline) throw new Error("Offline read-only mode active.");
    const retried = await api.retryItem(itemId);
    setItems((prev) => prev.map((it) => (it.id === itemId ? retried : it)));
    refreshItemsUntilSettled();
    return retried;
  };

  const replaceItemPhoto = async (itemId, photo) => {
    if (isOffline) throw new Error("Offline read-only mode active.");
    const fd = new FormData();
    fd.append("photo", photo);
    const updated = await api.replaceItemPhoto(itemId, fd);
    setItems((prev) => prev.map((it) => (it.id === itemId ? updated : it)));
    return updated;
  };

  const deleteItem = async (itemId) => {
    if (isOffline) return "";
    const found = items.find((i) => i.id === itemId);
    await api.deleteItem(itemId);
    setItems((prev) => prev.filter((i) => i.id !== itemId));
    setOutfit((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((z) => {
        if (next[z] === itemId) next[z] = null;
      });
      return next;
    });
    return found?.name || "";
  };

  const pushDraft = (nextOutfit) => {
    setUndoStack((prev) => [...prev.slice(-14), outfit]);
    setRedoStack([]);
    setOutfit(nextOutfit);
  };

  const setOutfitPiece = (zone, itemId) => {
    pushDraft({ ...outfit, [zone]: itemId });
  };

  const clearOutfitPiece = (zone) => {
    pushDraft({ ...outfit, [zone]: null });
  };

  const resetOutfit = () => {
    const next = { ...EMPTY_OUTFIT };
    Object.keys(lockedZones).forEach((z) => {
      if (lockedZones[z]) next[z] = outfit[z];
    });
    pushDraft(next);
  };

  const setEntireOutfit = (newOutfitMap) => {
    pushDraft({ ...EMPTY_OUTFIT, ...newOutfitMap });
  };

  const undoDraft = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((s) => [...s, outfit]);
    setOutfit(prev);
  };

  const redoDraft = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((s) => s.slice(0, -1));
    setUndoStack((s) => [...s, outfit]);
    setOutfit(next);
  };

  const toggleLockZone = (zone) => {
    setLockedZones((prev) => ({ ...prev, [zone]: !prev[zone] }));
  };

  const surpriseMeOutfit = () => {
    const zones = ["dress", "shoes", "jewellery", "bag", "makeup"];
    const next = { ...outfit };
    zones.forEach((z) => {
      if (lockedZones[z] && outfit[z]) return;
      const pool = items.filter((i) => i.zone === z && i.state === "Ready");
      if (pool.length > 0) {
        next[z] = pool[Math.floor(Math.random() * pool.length)].id;
      }
    });
    pushDraft(next);
  };

  const saveDraftLook = async ({ name, occasion, scheduled_for, notes }) => {
    const saved = await api.saveLook({ name, occasion, scheduled_for, notes, season: activeSeason, zones: outfit });
    setLooks((prev) => [saved, ...prev]);
    return saved;
  };

  const confirmLookWorn = async (itemIds, wornOn) => {
    const reqKey = `wear-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const res = await api.logWear({ item_ids: itemIds, worn_on: wornOn, request_key: reqKey });
    const [newItems, newReminders, newLooks] = await Promise.all([api.getItems(), api.getReminders(), api.getLooks()]);
    setItems(newItems);
    setReminders(newReminders);
    setLooks(newLooks);
    return res;
  };

  const deleteLook = async (lookId) => {
    await api.deleteLook(lookId);
    setLooks((prev) => prev.filter((l) => l.id !== lookId));
  };

  const getItemById = (id) => items.find((i) => i.id === id);
  const isDemo = account?.login === "owner@wardrobe.os";

  return (
    <WardrobeContext.Provider
      value={{
        account,
        isDemo,
        loading,
        authOpen,
        openAuth: () => setAuthOpen(true),
        closeAuth: () => setAuthOpen(false),
        deleteLook,
        items,
        looks,
        colourProfile,
        reminders,
        outfit,
        activeSeason,
        isOffline,
        wsConnected,
        dbBackend,
        undoStack,
        redoStack,
        lockedZones,
        setActiveSeason,
        setColourProfile,
        setReminders,
        setLooks,
        refreshWorkspace: loadOwnerWorkspace,
        signIn,
        registerAccount,
        confirmEmail,
        resetPassword,
        signOut,
        addItem,
        uploadGarmentItem,
        updateGarmentItem,
        retryGarmentItem,
        replaceItemPhoto,
        deleteItem,
        setOutfitPiece,
        clearOutfitPiece,
        resetOutfit,
        setEntireOutfit,
        undoDraft,
        redoDraft,
        toggleLockZone,
        surpriseMeOutfit,
        saveDraftLook,
        confirmLookWorn,
        getItemById,
      }}
    >
      {children}
    </WardrobeContext.Provider>
  );
}

export function useWardrobe() {
  const ctx = useContext(WardrobeContext);
  if (!ctx) {
    throw new Error("useWardrobe must be used within a WardrobeProvider");
  }
  return ctx;
}
