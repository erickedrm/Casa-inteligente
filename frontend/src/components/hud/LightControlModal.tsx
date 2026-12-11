import React, { useState } from "react";
import { Lightbulb, Link2, Power, X } from "lucide-react";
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

export const LightControlModal: React.FC<{ device: LightDeviceState }> = ({
  device,
}) => {
  const sendDeviceCommand = useHouseStore((s) => s.sendDeviceCommand);
  const setActiveDeviceModalId = useHouseStore((s) => s.setActiveDeviceModalId);
  const fetchInitialData = useHouseStore((s) => s.fetchInitialData);

  const [showPairing, setShowPairing] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState("");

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

  return (
    <div className="device-modal">
      <div className="modal-header">
        <div className="modal-title-group">
          <Lightbulb size={20} style={{ color: device.color_hex }} />
          <div>
            <h3>{device.name}</h3>
            <span className={`badge-status ${device.paired ? "real" : "sim"}`}>
              {device.paired ? "GE Cync Conectado" : "Modo Simulación 3D"}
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
            onChange={(e) =>
              void sendDeviceCommand(device.id, "set_brightness", {
                brightness: Number(e.target.value),
              })
            }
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
              onClick={() =>
                void sendDeviceCommand(device.id, "set_color_rgb", {
                  color_hex: p.hex,
                })
              }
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
            onChange={(e) =>
              void sendDeviceCommand(device.id, "set_color_rgb", {
                color_hex: e.target.value,
              })
            }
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
            onChange={(e) =>
              void sendDeviceCommand(device.id, "set_color_temp", {
                color_temp: Number(e.target.value),
              })
            }
          />
        </div>
      </div>

      {/* Active Target Selector (always visible when paired with multiple Cync bulbs) */}
      {device.paired && device.cync_targets && device.cync_targets.length > 0 && (
        <label className="field-row">
          <span>Foco físico asignado</span>
          <select
            value={device.selected_target_id || ""}
            onChange={(e) => void handleSelectTarget(e.target.value)}
          >
            {device.cync_targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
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
            ? "Configuración de cuenta GE Cync"
            : "Vincular con mi cuenta de la app GE Cync"}
        </button>

        {(showPairing || device.awaiting_otp) && (
          <div className="pairing-body">
            <p className="hint-text">{device.status_message}</p>

            {device.cync_targets && device.cync_targets.length > 0 && (
              <label className="field-row">
                <span>Foco real asignado:</span>
                <select
                  value={device.selected_target_id || ""}
                  onChange={(e) => void handleSelectTarget(e.target.value)}
                >
                  {device.cync_targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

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
    </div>
  );
};
