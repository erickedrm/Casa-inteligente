import React, { useEffect, useRef, useState } from "react";
import { Check, Lightbulb, Link2, Pencil, Power, X } from "lucide-react";
import { LightDeviceState } from "../../types";
import { useHouseStore } from "../../store/useHouseStore";
import { authFetch } from "../../utils/apiClient";

const COLOR_PRESETS = [
  { label: "Cálido", hex: "#ffd6a5" },
  { label: "Día", hex: "#f8fafc" },
  { label: "Gaming", hex: "#8b5cf6" },
  { label: "Cine", hex: "#2563eb" },
  { label: "Neón", hex: "#06b6d4" },
  { label: "Atardecer", hex: "#f97316" },
];

function tempToPreviewHex(temp: number): string {
  const t = Math.max(1, Math.min(100, temp)) / 100;
  const r = Math.round(219 + (255 - 219) * t);
  const g = Math.round(234 + (179 - 234) * t);
  const b = Math.round(254 + (107 - 254) * t);
  return `#${r.toString(16).padStart(2, "0")}${g
    .toString(16)
    .padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

export const LightControlModal: React.FC<{ device: LightDeviceState }> = ({
  device,
}) => {
  const devices = useHouseStore((s) => s.devices);
  const sendDeviceCommand = useHouseStore((s) => s.sendDeviceCommand);
  const optimisticPatchDevice = useHouseStore((s) => s.optimisticPatchDevice);
  const renameDevice = useHouseStore((s) => s.renameDevice);
  const setDeviceDecorative = useHouseStore((s) => s.setDeviceDecorative);
  const setActiveDeviceModalId = useHouseStore((s) => s.setActiveDeviceModalId);
  const fetchInitialData = useHouseStore((s) => s.fetchInitialData);

  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(device.name);

  const [showPairing, setShowPairing] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");

  const cmdTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    setDraftName(device.name);
  }, [device.id, device.name]);

  useEffect(() => {
    return () => {
      if (cmdTimerRef.current !== undefined) {
        window.clearTimeout(cmdTimerRef.current);
      }
    };
  }, []);

  const scheduleCommand = (
    action: string,
    payload: Record<string, unknown>,
    delayMs = 130
  ) => {
    if (cmdTimerRef.current !== undefined) {
      window.clearTimeout(cmdTimerRef.current);
    }
    cmdTimerRef.current = window.setTimeout(() => {
      cmdTimerRef.current = undefined;
      void sendDeviceCommand(device.id, action, payload);
    }, delayMs);
  };

  const handleSaveName = async () => {
    const clean = draftName.trim();
    setEditingName(false);
    if (clean && clean !== device.name) {
      await renameDevice(device.id, clean);
    } else {
      setDraftName(device.name);
    }
  };

  const handleCyncLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    try {
      const res = await authFetch(`/api/devices/${device.id}/cync/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: "Error de login" }));
        throw new Error(err.detail || "No se pudo iniciar sesión en Cync");
      }
      await fetchInitialData();
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError("");
    try {
      const res = await authFetch(`/api/devices/${device.id}/cync/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ otp_code: otpCode }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: "Código inválido" }));
        throw new Error(err.detail || "Código 2FA inválido");
      }
      setOtpCode("");
      await fetchInitialData();
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleResetLogin = async () => {
    setAuthError("");
    setOtpCode("");
    await authFetch(`/api/devices/${device.id}/cync/reset`, { method: "POST" });
    await fetchInitialData();
  };

  const handleSelectTarget = async (targetId: string) => {
    await authFetch(`/api/devices/${device.id}/cync/select-target`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target_id: targetId }),
    });
    await fetchInitialData();
  };

  // Detect which sibling bulbs use each physical Cync target
  const targetOwnerByTargetId = new Map<string, string>();
  for (const d of Object.values(devices)) {
    if (
      d.kind === "light" &&
      d.id !== device.id &&
      d.selected_target_id
    ) {
      targetOwnerByTargetId.set(d.selected_target_id, d.name);
    }
  }

  return (
    <div className="device-modal">
      <div className="modal-header">
        <div className="modal-title-group">
          <Lightbulb size={20} style={{ color: device.color_hex }} />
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
                  title="Cambiar nombre del foco"
                  style={{ opacity: 0.7 }}
                  onClick={() => setEditingName(true)}
                >
                  <Pencil size={13} />
                </button>
              </div>
            )}
            <span className={`badge-status ${device.paired ? "real" : "sim"}`}>
              {device.decorative
                ? "Foco normal · no smart"
                : device.paired
                ? "GE Cync Conectado"
                : "Modo Simulación 3D"}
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

      {device.decorative ? (
        <div className="modal-block">
          <span className="block-label">Foco normal (no inteligente)</span>
          <p className="hint-text">
            Este foco solo está dibujado en tu cuarto. No se conecta a Cync, no se
            prende ni se apaga desde la app y no controla nada.
          </p>
          <button
            type="button"
            className="btn-secondary full-width"
            onClick={() => void setDeviceDecorative(device.id, false)}
          >
            Convertir en foco inteligente (Cync)
          </button>
        </div>
      ) : (
        <>
      <div className="light-hero-row">
        <button
          type="button"
          className={`big-power-btn ${device.is_on ? "on" : ""}`}
          onClick={() => void sendDeviceCommand(device.id, "toggle")}
        >
          <Power size={22} />
          <span>{device.is_on ? "Encendido" : "Apagado"}</span>
        </button>

        <div className="brightness-box">
          <div className="row-between">
            <span>Brillo</span>
            <strong>{device.brightness}%</strong>
          </div>
          <input
            type="range"
            min="1"
            max="100"
            value={device.brightness}
            onChange={(e) => {
              const val = Number(e.target.value);
              optimisticPatchDevice(device.id, {
                brightness: val,
                is_on: val > 0,
              });
              scheduleCommand("set_brightness", { brightness: val });
            }}
          />
        </div>
      </div>

      <div className="modal-block">
        <span className="block-label">Colores y Ambientes</span>
        <div className="color-swatches">
          {COLOR_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="swatch-btn"
              onClick={() => {
                optimisticPatchDevice(device.id, {
                  color_hex: p.hex,
                  color_mode: "rgb",
                  is_on: true,
                });
                void sendDeviceCommand(device.id, "set_color_rgb", {
                  color_hex: p.hex,
                });
              }}
            >
              <span
                className="swatch-dot"
                style={{ backgroundColor: p.hex }}
              />
              <span>{p.label}</span>
            </button>
          ))}
        </div>

        <div className="custom-color-row">
          <span>Color libre RGB:</span>
          <input
            type="color"
            value={device.color_hex}
            onChange={(e) => {
              const hex = e.target.value;
              optimisticPatchDevice(device.id, {
                color_hex: hex,
                color_mode: "rgb",
                is_on: true,
              });
              scheduleCommand("set_color_rgb", { color_hex: hex });
            }}
          />
        </div>

        <div className="temp-slider-box">
          <div className="row-between">
            <span>Temperatura Blanco (Frío ↔ Cálido)</span>
            <span>{device.color_temp}%</span>
          </div>
          <input
            type="range"
            min="1"
            max="100"
            value={device.color_temp}
            onChange={(e) => {
              const temp = Number(e.target.value);
              optimisticPatchDevice(device.id, {
                color_temp: temp,
                color_mode: "white",
                color_hex: tempToPreviewHex(temp),
                is_on: true,
              });
              scheduleCommand("set_color_temp", { color_temp: temp });
            }}
          />
        </div>
      </div>

      {/* Active Target Selector (always visible when paired with GE Cync bulbs) */}
      {device.paired && device.cync_targets && device.cync_targets.length > 0 && (
        <label className="field-row">
          <span>Foco físico asignado en tu app Cync</span>
          <select
            value={device.selected_target_id || ""}
            onChange={(e) => void handleSelectTarget(e.target.value)}
          >
            {device.cync_targets.map((t) => {
              const usedBy = targetOwnerByTargetId.get(t.id);
              return (
                <option key={t.id} value={t.id}>
                  {usedBy ? `${t.name} (también en ${usedBy})` : t.name}
                </option>
              );
            })}
          </select>
        </label>
      )}

      {/* Cync Account Pairing Section */}
      <div className="pairing-accordion">
        <button
          type="button"
          className="btn-secondary full-width"
          onClick={() => setShowPairing((v) => !v)}
        >
          <Link2 size={15} />{" "}
          {device.paired
            ? "Configuración de cuenta GE Cync (compartida en tu casa)"
            : "Vincular con mi cuenta de la app GE Cync"}
        </button>

        {(showPairing || device.awaiting_otp) && (
          <div className="pairing-body">
            <p className="hint-text">{device.status_message}</p>

            {!device.awaiting_otp ? (
              <form onSubmit={handleCyncLogin} className="stack-form">
                <input
                  type="email"
                  required
                  placeholder="Correo de tu app Cync"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <input
                  type="password"
                  required
                  placeholder="Contraseña de Cync"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={authLoading}
                >
                  {authLoading ? "Conectando..." : "Iniciar sesión en Cync"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="stack-form">
                <input
                  type="text"
                  required
                  placeholder="Código 2FA enviado a tu correo"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={authLoading}
                >
                  {authLoading ? "Verificando..." : "Verificar código 2FA"}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => void handleResetLogin()}
                >
                  Volver a escribir correo / contraseña
                </button>
              </form>
            )}

            {authError && <p className="error-text">{authError}</p>}
          </div>
        )}
      </div>
        </>
      )}
    </div>
  );
};
