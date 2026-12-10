from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any, Callable, Coroutine

StateCallback = Callable[[str, dict[str, Any]], Coroutine[Any, Any, None]]


class DeviceAdapter(ABC):
    """Base interface for all smart home devices (real or simulated fallback)."""

    def __init__(
        self,
        device_id: str,
        name: str,
        kind: str,
        brand: str,
        on_state_change: StateCallback,
    ) -> None:
        self.device_id = device_id
        self.name = name
        self.kind = kind  # "light" | "tv" | "speaker"
        self.brand = brand
        self.on_state_change = on_state_change

    @abstractmethod
    async def connect(self) -> None:
        """Initialize connection or load persisted credentials if available."""

    @abstractmethod
    async def disconnect(self) -> None:
        """Clean up active sockets/sessions."""

    @abstractmethod
    async def execute_command(self, action: str, payload: dict[str, Any]) -> dict[str, Any]:
        """Execute an action on the device and return its updated state."""

    @abstractmethod
    def get_state(self) -> dict[str, Any]:
        """Return full JSON-serializable state snapshot."""

    async def emit_state(self) -> dict[str, Any]:
        state = self.get_state()
        await self.on_state_change(self.device_id, state)
        return state
