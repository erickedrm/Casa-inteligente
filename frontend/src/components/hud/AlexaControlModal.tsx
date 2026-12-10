import React, { useState } from "react";
import { Link2, Send, Sparkles, Speaker, X } from "lucide-react";
import { SpeakerDeviceState } from "../../types";
import { useHouseStore } from "../../store/useHouseStore";
import { authFetch } from "../../utils/apiClient";

export const AlexaControlModal: React.FC<{ device: SpeakerDeviceState }> = ({
  device,
}) => {
  const devices = useHouseStore((s) => s.devices);
  const sendDeviceCommand = useHouseStore((s) => s.sendDeviceCommand);
  const setActiveDeviceModalId = useHouseStore((s) => s.setActiveDeviceModalId);
  const fetchInitialData = useHouseStore((s) => s.fetchInitialData);

  const [ttsText, setTtsText] = useState("");
  const [showWebhookConfig, setShowWebhookConfig] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [saveMsg, setSaveMsg] = useState("");

  const firstLight = Object.values(devices).find((d) => d.kind === "light");
  const firstTv = Object.values(devices).find((d) => d.kind === "tv");

  const handleSpeak = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ttsText.trim()) return;
    await sendDeviceCommand(device.id, "speak", { text: ttsText.trim() });
    setTtsText("");
  };

  const runCombinedScene = async (scene: "cinema" | "morning" | "sleep") => {
    if (scene === "cinema") {
      if (firstLight) {
        await sendDeviceCommand(firstLight.id, "set_color_rgb", {
          color_hex: "#4f46e5",
        });
        await sendDeviceCommand(firstLight.id, "set_brightness", {
          brightness: 18,
        });
      }
      if (firstTv) {
        await sendDeviceCommand(firstTv.id, "launch_app", { app: "netflix" });
      }
      await sendDeviceCommand(device.id, "speak", {
        text: "Modo cine activado en tu cuarto",
      });
    } else if (scene === "morning") {
      if (firstLight) {
        await sendDeviceCommand(firstLight.id, "set_color_rgb", {
          color_hex: "#ffd6a5",
        });
        await sendDeviceCommand(firstLight.id, "set_brightness", {
          brightness: 100,
        });
      }
      await sendDeviceCommand(device.id, "speak", {
        text: "Buenos días, luces encendidas",
      });
    } else if (scene === "sleep") {
      if (firstLight) {
        await sendDeviceCommand(firstLight.id, "set_power", { is_on: false });
      }
      if (firstTv) {
        await sendDeviceCommand(firstTv.id, "power", { state: false });
      }
      await sendDeviceCommand(device.id, "speak", {
        text: "Buenas noches, apagando cuarto",
      });
    }
  };

  const handleSaveWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await authFetch(`/api/devices/${device.id}/alexa/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tts_webhook_url: webhookUrl,
        routine_webhooks: {},
      }),
    });
    if (res.ok) {
      setSaveMsg("Webhook guardado correctamente");
      await fetchInitialData();
    }
  };

  return (
    <div className="device-modal">
      <div className="modal-header">
        <div className="modal-title-group">
          <Speaker size={20} className="accent-cyan" />
          <div>
            <h3>{device.name}</h3>
            <span className={`badge-status ${device.paired ? "real" : "sim"}`}>
              {device.paired ? "Webhook Alexa Activo" : "Escenas + Simulador"}
            </span>
          </div>
        </div>
        <button
          type="button"
          className="icon-close"
          onClick={() => setActiveDeviceModalId(null)}
        >
          <X size={18} />
        </button>
      </div>

      <div className="modal-block">
        <span className="block-label">Hacer que Alexa hable (Anuncio TTS)</span>
        <form onSubmit={handleSpeak} className="inline-add">
          <input
            type="text"
            placeholder="Escribe lo que dirá Alexa..."
            value={ttsText}
            onChange={(e) => setTtsText(e.target.value)}
          />
          <button type="submit" className="btn-primary">
            <Send size={15} /> Decir
          </button>
        </form>
        {device.last_announcement && (
          <p className="hint-text">
            Último mensaje: «{device.last_announcement}»
          </p>
        )}
      </div>

      <div className="modal-block">
        <span className="block-label">
          <Sparkles size={14} /> Escenas Inteligentes Combinadas (Foco + TV +
          Alexa)
        </span>
        <div className="scenes-grid">
          <button
            type="button"
            className="scene-btn"
            onClick={() => void runCombinedScene("cinema")}
          >
            🎬 Modo Cine (Luz azul 18% + Netflix en TCL)
          </button>
          <button
            type="button"
            className="scene-btn"
            onClick={() => void runCombinedScene("morning")}
          >
            ☀️ Buenos Días (Luz cálida 100%)
          </button>
          <button
            type="button"
            className="scene-btn"
            onClick={() => void runCombinedScene("sleep")}
          >
            🌙 Buenas Noches (Apagar Foco y TV)
          </button>
        </div>
      </div>

      <div className="pairing-accordion">
        <button
          type="button"
          className="btn-secondary full-width"
          onClick={() => setShowWebhookConfig((v) => !v)}
        >
          <Link2 size={15} /> Vincular voz real con Alexa (Voice Monkey)
        </button>

        {showWebhookConfig && (
          <div className="pairing-body">
            <p className="hint-text">
              Para que tu Echo real hable o dispare rutinas sin bloqueos de
              Amazon, activa gratis la skill <strong>Voice Monkey</strong> en tu
              app Alexa y pega aquí tu URL de Announcement API:
            </p>
            <form onSubmit={handleSaveWebhook} className="stack-form">
              <input
                type="url"
                placeholder="https://api-v2.voicemonkey.io/announcement?token=..."
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
              />
              <button type="submit" className="btn-primary">
                Guardar Webhook
              </button>
            </form>
            {saveMsg && <p className="hint-text">{saveMsg}</p>}
          </div>
        )}
      </div>
    </div>
  );
};
