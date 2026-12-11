import React, { useState } from "react";
import { Check, Link2, Pencil, Send, Sparkles, Speaker, X } from "lucide-react";
import { SpeakerDeviceState } from "../../types";
import { useHouseStore } from "../../store/useHouseStore";
import { authFetch } from "../../utils/apiClient";

export const AlexaControlModal: React.FC<{ device: SpeakerDeviceState }> = ({
  device,
}) => {
  const devices = useHouseStore((s) => s.devices);
  const sendDeviceCommand = useHouseStore((s) => s.sendDeviceCommand);
  const renameDevice = useHouseStore((s) => s.renameDevice);
  const setActiveDeviceModalId = useHouseStore((s) => s.setActiveDeviceModalId);
  const fetchInitialData = useHouseStore((s) => s.fetchInitialData);

  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(device.name);

  const [ttsText, setTtsText] = useState("");
  const [showWebhookConfig, setShowWebhookConfig] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [saveMsg, setSaveMsg] = useState("");

  const firstLight = Object.values(devices).find((d) => d.kind === "light");
  const firstTv = Object.values(devices).find((d) => d.kind === "tv");

  const handleSaveName = async () => {
    const clean = draftName.trim();
    setEditingName(false);
    if (clean && clean !== device.name) {
      await renameDevice(device.id, clean);
    } else {
      setDraftName(device.name);
    }
  };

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
      setSaveMsg("Webhook guardado. Enviando prueba a Voice Monkey...");
      setWebhookUrl("");
      await fetchInitialData();
      await sendDeviceCommand(device.id, "speak", {
        text: "Alexa conectada con tu Casa Inteligente 3D",
      });
      setSaveMsg("Webhook guardado y prueba enviada a Alexa");
    }
  };

  return (
    <div className="device-modal">
      <div className="modal-header">
        <div className="modal-title-group">
          <Speaker size={20} className="accent-cyan" />
          <div>
            {editingName ? (
              <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                <input
                  type="text"
                  value={draftName}
                  autoFocus
                  style={{ width: "165px", padding: "3px 8px" }}
                  onChange={(e) => setDraftName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void handleSaveName();
                    if (e.key === "Escape") {
                      setDraftName(device.name);
                      setEditingName(false);
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn-primary"
                  style={{ padding: "4px 8px" }}
                  onClick={() => void handleSaveName()}
                >
                  <Check size={14} />
                </button>
              </div>
            ) : (
              <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                <h3>{device.name}</h3>
                <button
                  type="button"
                  className="icon-close"
                  title="Cambiar nombre de Alexa"
                  style={{ opacity: 0.7 }}
                  onClick={() => setEditingName(true)}
                >
                  <Pencil size={13} />
                </button>
              </div>
            )}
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
        {device.status_message && (
          <p className="hint-text">{device.status_message}</p>
        )}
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
          <Link2 size={15} />{" "}
          {device.paired
            ? "Configuración Webhook de Voice Monkey (Activo)"
            : "Vincular voz real con Alexa (Voice Monkey)"}
        </button>

        {showWebhookConfig && (
          <div className="pairing-body">
            {device.webhook_preview && (
              <p className="hint-text">
                <strong>Webhook actual:</strong>{" "}
                <code>{device.webhook_preview}</code>
              </p>
            )}
            <p className="hint-text">
              Pega tu <strong>Inbound Webhook URL</strong> de Voice Monkey v3
              (<code>https://api-v3.voicemonkey.io/catch/...</code>). En Voice
              Monkey, pon{" "}
              <code>{"{WEBHOOK.<NombreDeTuWebhook>.speech}"}</code> en{" "}
              <strong>Speech Text</strong> para que Alexa diga exactamente lo
              que escribas aquí.
            </p>
            <form onSubmit={handleSaveWebhook} className="stack-form">
              <input
                type="url"
                required
                placeholder="https://api-v3.voicemonkey.io/catch/..."
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
              />
              <button type="submit" className="btn-primary">
                Guardar y Probar Webhook
              </button>
            </form>
            {saveMsg && <p className="hint-text">{saveMsg}</p>}
          </div>
        )}
      </div>
    </div>
  );
};
