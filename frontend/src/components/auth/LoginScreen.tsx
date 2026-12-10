import React, { useState } from "react";
import { Home, Lock, UserPlus } from "lucide-react";
import { useHouseStore } from "../../store/useHouseStore";

export const LoginScreen: React.FC = () => {
  const allowSignup = useHouseStore((s) => s.allowSignup);
  const hasUsers = useHouseStore((s) => s.hasUsers);
  const cloudMode = useHouseStore((s) => s.cloudMode);
  const login = useHouseStore((s) => s.login);
  const register = useHouseStore((s) => s.register);

  const [tab, setTab] = useState<"login" | "register">(
    hasUsers ? "login" : "register"
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      if (tab === "register") {
        await register(username, password);
      } else {
        await login(username, password);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-backdrop">
      <div className="login-card">
        <div className="login-brand">
          <div className="login-logo-circle">
            <Home size={28} />
          </div>
          <h1>Mi Casa 3D</h1>
          <p>
            Gemelo Digital 2D/3D para diseñar tu casa y controlar tus
            dispositivos inteligentes
          </p>
        </div>

        {allowSignup && (
          <div className="login-tabs">
            <button
              type="button"
              className={tab === "login" ? "active" : ""}
              onClick={() => {
                setTab("login");
                setError("");
              }}
            >
              <Lock size={14} /> Iniciar Sesión
            </button>
            <button
              type="button"
              className={tab === "register" ? "active" : ""}
              onClick={() => {
                setTab("register");
                setError("");
              }}
            >
              <UserPlus size={14} /> Crear mi Casa
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="stack-form">
          <label className="field-row">
            <span>Usuario</span>
            <input
              type="text"
              required
              minLength={2}
              placeholder="Ej. erick"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label className="field-row">
            <span>Contraseña</span>
            <input
              type="password"
              required
              minLength={4}
              placeholder="Mínimo 4 caracteres"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {error && <p className="error-text">{error}</p>}

          <button type="submit" className="btn-primary" disabled={loading}>
            {loading
              ? "Entrando..."
              : tab === "register"
              ? "Crear cuenta y entrar a mi casa"
              : "Entrar a mi casa"}
          </button>
        </form>

        <p className="hint-text" style={{ textAlign: "center" }}>
          {!hasUsers
            ? "Primera vez: crea tu cuenta para activar y proteger tu casa."
            : cloudMode
            ? "Modo Nube Multi-Casa: cada cuenta tiene su propio plano y sus propios focos."
            : "Cada usuario tiene su propio plano 3D y sus dispositivos aislados."}
        </p>
      </div>
    </div>
  );
};
