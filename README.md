# Mi Casa 3D · Gemelo Digital Inteligente

Aplicación Web 3D local para visualizar y controlar tu cuarto (y escalar habitación por habitación a toda tu casa) integrando:
- **Foco inteligente GE Cync** (`pycync` con inicio de sesión + 2FA OTP y luz 3D reactiva en tiempo real).
- **TV TCL con Google TV** (`androidtvremote2` en red local Wi-Fi mediante PIN en pantalla, control remoto D-Pad, volumen y apertura directa de Netflix/YouTube/Disney+/Prime/Spotify).
- **Amazon Alexa** (escenas combinadas de cuarto + anuncios de voz TTS opcionales vía *Voice Monkey*).
- **Modo Construcción Híbrido ("Tipo Los Sims" + `.glb`)**: agrega habitaciones, ajusta dimensiones, mueve muebles o sube tus propios modelos/escaneos `.glb`.

## Cómo iniciar la aplicación

Haz doble clic en **`Iniciar-Casa3D.bat`** (o ejecuta en PowerShell `.\start-casa3d.ps1`), lo cual abrirá automáticamente tu navegador en:
- **En tu PC:** `http://localhost:8000`
- **En tu celular o tablet (mismo Wi-Fi):** la dirección `http://192.168.x.x:8000` que aparece arriba en la barra de la aplicación.
