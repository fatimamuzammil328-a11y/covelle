from __future__ import annotations

import asyncio
from collections import defaultdict
from typing import Any, Dict, List

from fastapi import WebSocket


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
        try:
            loop = asyncio.get_running_loop()
            loop.create_task(self.publish(owner_id, event))
        except RuntimeError:
            pass


sync_hub = OwnerSyncHub()
