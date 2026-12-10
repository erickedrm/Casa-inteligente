# Cómo subir Mi Casa 3D a Internet GRATIS ($0) con GitHub + Neon + Render

Con esta configuración tu aplicación queda disponible **24/7 en cualquier navegador o celular** (en modo Multi-Casa: tú inicias sesión en tu casa, y cualquier otra persona puede crear su propia cuenta y armar la suya).

> **Nota:** En la nube gratuita tu **foco GE Cync** y **Alexa (Voice Monkey)** funcionan al 100% por internet. El control local de la **TV TCL** solo funciona cuando corres el servidor dentro del Wi-Fi de tu casa.

---

## Paso 1: Sube la carpeta `casa-3d` a GitHub
1. Crea un repositorio nuevo en [github.com](https://github.com/new) (puede ser **Privado** o **Público**; el `.gitignore` ya protege tus contraseñas y sesiones).
2. Sube el contenido de `C:\Users\erick\OneDrive\Desktop\Proyecto_gemini\casa-3d` a ese repositorio:
   ```powershell
   cd C:\Users\erick\OneDrive\Desktop\Proyecto_gemini\casa-3d
   git init
   git add .
   git commit -m "Mi Casa 3D Multi-Casa"
   git branch -M main
   git remote add origin https://github.com/TU_USUARIO/casa-3d.git
   git push -u origin main
   ```

---

## Paso 2: Crea tu Base de Datos Gratuita en Neon (para que no se borre nada)
1. Entra a [neon.tech](https://neon.tech) y regístrate gratis (puedes entrar con tu misma cuenta de GitHub, **no pide tarjeta**).
2. Crea un proyecto nuevo (ej. `casa-3d`).
3. En el panel principal copia la **Connection String** (empieza con `postgresql://...`). Guárdala para el Paso 3.

---

## Paso 3: Despliega Gratis en Render
1. Entra a [render.com](https://render.com) e inicia sesión gratis con tu cuenta de GitHub.
2. Haz clic en **New + → Web Service** y selecciona tu repositorio `casa-3d` de GitHub.
3. En **Runtime** elige **Docker** (si no lo detecta solo) y en **Instance Type** elige **Free ($0/month)**.
4. En **Environment Variables**, agrega estas 4 variables:
   - `DATABASE_URL` → Pega el enlace `postgresql://...` que copiaste de **Neon**.
   - `SECRET_KEY` → Escribe cualquier texto largo aleatorio (ej. `mi-clave-secreta-casa3d-2026`).
   - `ALLOW_SIGNUP` → `true` *(déjalo en `true` para que cada quien cree su casa, o cámbialo a `false` después de crear tu cuenta si quieres cerrarlo solo para ti)*.
   - `CLOUD_MODE` → `true`.
5. Haz clic en **Deploy Web Service**. En ~3–4 minutos Render compilará el Docker y te dará tu enlace `https://casa-3d-xxxx.onrender.com`.

> **Tip del plan gratuito de Render:** Si nadie entra en 15 minutos, Render "duerme" el contenedor y tarda ~30 segundos en despertar la primera vez que lo abres, pero **tu plano 3D y tu sesión de GE Cync nunca se pierden** porque viven en **Neon**.
