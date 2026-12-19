from __future__ import annotations

import asyncio
import hashlib
import hmac
import os
from collections import defaultdict
from typing import Any, Dict, List

import requests
from fastapi import WebSocket

# Supabase Realtime Broadcast: works on serverless hosts (Vercel) where the server
# cannot keep WebSockets open. The backend posts each event over HTTPS and the
# browser listens on a per-owner channel whose name cannot be guessed.
_SB_URL = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
_SB_SERVICE_KEY = os.getenv("SUPABASE_SERVICE_KEY", "").strip()
_SB_ANON_KEY = os.getenv("SUPABASE_ANON_KEY", "").strip()
_TOPIC_SECRET = os.getenv("AUTH_SECRET", "wardrobe-srs-dev-secret-key").encode("utf-8")


def realtime_topic(owner_id: str) -> str:
    digest = hmac.new(_TOPIC_SECRET, f"sync:{owner_id}".encode("utf-8"), hashlib.sha256).hexdigest()
    return f"wardrobe-sync-{digest[:40]}"


def realtime_config(owner_id: str) -> Dict[str, Any]:
    if not (_SB_URL and _SB_ANON_KEY and _SB_SERVICE_KEY):
        return {"enabled": False}
    return {"enabled": True, "url": _SB_URL, "anon_key": _SB_ANON_KEY, "topic": realtime_topic(owner_id)}


def _broadcast_realtime(owner_id: str, event: Dict[str, Any]) -> None:
    if not (_SB_URL and _SB_SERVICE_KEY and _SB_ANON_KEY):
        return
    try:
        requests.post(
            f"{_SB_URL}/realtime/v1/api/broadcast",
            headers={
                "apikey": _SB_SERVICE_KEY,
                "Authorization": f"Bearer {_SB_SERVICE_KEY}",
                "Content-Type": "application/json",
            },
            json={"messages": [{"topic": realtime_topic(owner_id), "event": "sync", "payload": event}]},
            timeout=3,
        )
    except Exception as exc:  # live updates are best-effort; never break the request
        print(f"[sync] realtime broadcast failed: {exc}")


class OwnerSyncHub:
    def __init__(self) -> None:
        self._connections: Dict[str, List[WebSocket]] = defaultdict(list)

    async def connect(self, owner_id: str, ws: WebSocket) -> None:
        await ws.accept()
        self._connections[owner_id].append(ws)

    def disconnect(self, owner_id: str, ws: WebSocket) -> None:
        if owner_id in self._connections and ws in self._connections[owner_id]:
            self._connections[owner_id].remove(ws)
            if not self._connections[owner_id]:
                del self._connections[owner_id]

    async def publish(self, owner_id: str, event: Dict[str, Any]) -> None:
        sockets = list(self._connections.get(owner_id, []))
        stale: List[WebSocket] = []
        for ws in sockets:
            try:
                await ws.send_json(event)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self.disconnect(owner_id, ws)

    def publish_sync(self, owner_id: str, event: Dict[str, Any]) -> None:
        _broadcast_realtime(owner_id, event)
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(self.publish(owner_id, event))
        except RuntimeError:
            pass


sync_hub = OwnerSyncHub()
