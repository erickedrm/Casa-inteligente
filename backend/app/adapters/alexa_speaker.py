from __future__ import annotations

import asyncio
import json
from pathlib import Path
from typing import Any
import aiohttp

from .base_adapter import DeviceAdapter, StateCallback


def _mask_webhook_url(url: str) -> str:
    clean = url.strip()
    if not clean:
        return ""
    if len(clean) <= 42:
        return clean
    return f"{clean[:36]}...{clean[-8:]}"


class AlexaSpeakerAdapter(DeviceAdapter):
    """Adapter for Amazon Alexa (Echo) via Voice Monkey v2/v3 HTTP Webhook + visual feedback."""

    def __init__(
        self,
        device_id: str,
        name: str,
        secrets_dir: Path,
        on_state_change: StateCallback,
        initial_secrets: dict[str, Any] | None = None,
        save_secrets: Any = None,
    ) -> None:
        super().__init__(
            device_id=device_id,
            name=name,
            kind="speaker",
            brand="Amazon Alexa",
            on_state_change=on_state_change,
        )
        self.secrets_dir = secrets_dir
        self.config_file = self.secrets_dir / f"{self.device_id}_alexa.json"
        self.initial_secrets = initial_secrets or {}
        self.save_secrets = save_secrets
        self.tts_webhook_url: str = ""
        self.routine_webhooks: dict[str, str] = {}
        self.is_speaking: bool = False
        self.volume: int = 50
        self.last_announcement: str = ""
        self.last_routine: str = ""
        self.status_message: str = "Modo simulación activo (configura tu Webhook de Voice Monkey)"

    async def connect(self) -> None:
        self.secrets_dir.mkdir(parents=True, exist_ok=True)
        raw: dict[str, Any] | None = None
        if self.initial_secrets and (
            self.initial_secrets.get("tts_webhook_url")
            or self.initial_secrets.get("routine_webhooks")
        ):
            raw = self.initial_secrets
        elif self.config_file.exists():
            try:
                raw = json.loads(self.config_file.read_text(encoding="utf-8"))
            except Exception as exc:
                self.status_message = f"Error leyendo config Alexa: {exc}"
                return

        if raw:
            self.tts_webhook_url = str(raw.get("tts_webhook_url", "")).strip()
            self.routine_webhooks = raw.get("routine_webhooks", {}) or {}
            if self.tts_webhook_url or self.routine_webhooks:
                self.status_message = "Conectado vía Webhook (Voice Monkey / Alexa)"

    async def disconnect(self) -> None:
        return None

    def configure_webhooks(self, tts_webhook_url: str, routine_webhooks: dict[str, str]) -> dict[str, Any]:
        self.secrets_dir.mkdir(parents=True, exist_ok=True)
        self.tts_webhook_url = tts_webhook_url.strip()
        self.routine_webhooks = {
            k.strip(): v.strip()
            for k, v in routine_webhooks.items()
            if k.strip() and v.strip()
        }
        payload = {
            "tts_webhook_url": self.tts_webhook_url,
            "routine_webhooks": self.routine_webhooks,
        }
        self.initial_secrets = payload
        if self.save_secrets:
            self.save_secrets(payload)
        else:
            self.config_file.write_text(
                json.dumps(payload, indent=2, ensure_ascii=False),
                encoding="utf-8",
            )
        self.status_message = (
            "Conectado vía Webhook (Voice Monkey / Alexa)"
            if (self.tts_webhook_url or self.routine_webhooks)
            else "Modo simulación activo"
        )
        return self.get_state()

    async def _clear_speaking_after(self, delay: float = 3.0) -> None:
        await asyncio.sleep(delay)
        self.is_speaking = False
        await self.emit_state()

    async def _call_webhook(
        self,
        session: aiohttp.ClientSession,
        target_url: str,
        payload_data: dict[str, str],
        query_value: str,
    ) -> tuple[int, str]:
        lower_url = target_url.lower()
        timeout = aiohttp.ClientTimeout(total=8)
        if "api-v3.voicemonkey.io/catch" in lower_url:
            async with session.post(target_url, json=payload_data, timeout=timeout) as resp:
                return resp.status, (await resp.text())[:120]

        if query_value:
            separator = "&" if "?" in target_url else "?"
            quoted = aiohttp.helpers.quote(query_value)
            if "api-v3.voicemonkey.io" in lower_url:
                param_name = "speech"
            elif "api-v2.voicemonkey.io" in lower_url:
                param_name = "text"
            else:
                param_name = "announcement"
            full_url = f"{target_url}{separator}{param_name}={quoted}"
        else:
            full_url = target_url

        async with session.get(full_url, timeout=timeout) as resp:
            return resp.status, (await resp.text())[:120]

    async def execute_command(self, action: str, payload: dict[str, Any]) -> dict[str, Any]:
        if action == "speak":
            text = str(payload.get("text", "")).strip()
            if text:
                self.last_announcement = text
                self.is_speaking = True
                if self.tts_webhook_url:
                    try:
                        async with aiohttp.ClientSession() as session:
                            code, body = await self._call_webhook(
                                session,
                                self.tts_webhook_url,
                                {"speech": text, "text": text, "message": text},
                                text,
                            )
                            if 200 <= code < 300:
                                self.status_message = f"Anuncio enviado a Alexa (HTTP {code})"
                            else:
                                self.status_message = f"Voice Monkey rechazó la petición (HTTP {code}): {body}"
                    except Exception as exc:
                        self.status_message = f"Error enviando anuncio: {exc}"
                else:
                    self.status_message = f"Simulación Alexa: «{text}»"
                asyncio.create_task(self._clear_speaking_after(3.2))

        elif action == "trigger_routine":
            routine_name = str(payload.get("routine", "")).strip()
            if routine_name:
                self.last_routine = routine_name
                self.is_speaking = True
                webhook_url = self.routine_webhooks.get(routine_name)
                if webhook_url:
                    try:
                        async with aiohttp.ClientSession() as session:
                            code, body = await self._call_webhook(
                                session,
                                webhook_url,
                                {"routine": routine_name, "speech": routine_name},
                                "",
                            )
                            if 200 <= code < 300:
                                self.status_message = f"Rutina '{routine_name}' ejecutada (HTTP {code})"
                            else:
                                self.status_message = f"Error Voice Monkey (HTTP {code}): {body}"
                    except Exception as exc:
                        self.status_message = f"Error en rutina '{routine_name}': {exc}"
                else:
                    self.status_message = f"Rutina simulada: {routine_name}"
                asyncio.create_task(self._clear_speaking_after(2.5))

        elif action == "set_volume":
            vol = int(payload.get("volume", self.volume))
            self.volume = max(0, min(100, vol))

        return await self.emit_state()

    def get_state(self) -> dict[str, Any]:
        paired = bool(self.tts_webhook_url or self.routine_webhooks)
        return {
            "id": self.device_id,
            "name": self.name,
            "kind": self.kind,
            "brand": self.brand,
            "paired": paired,
            "simulated": not paired,
            "online": True,
            "is_speaking": self.is_speaking,
            "volume": self.volume,
            "last_announcement": self.last_announcement,
            "last_routine": self.last_routine,
            "available_routines": list(self.routine_webhooks.keys()) or ["Buenos días", "Modo Cine", "Apagar todo"],
            "has_tts_webhook": bool(self.tts_webhook_url),
            "webhook_preview": _mask_webhook_url(self.tts_webhook_url),
            "status_message": self.status_message,
        }
