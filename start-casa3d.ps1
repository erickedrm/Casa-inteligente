param(
    [switch]$Dev
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$PythonExe = Join-Path $BackendDir ".venv\Scripts\python.exe"

Write-Host "==============================================" -ForegroundColor Cyan
Write-Host "  Mi Casa 3D · Gemelo Digital Inteligente" -ForegroundColor Cyan
Write-Host "==============================================" -ForegroundColor Cyan

# Verificar si el puerto 8000 ya está corriendo
$existing = Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue

if ($Dev) {
    if (-not $existing) {
        $backendProc = Start-Process -FilePath $PythonExe -ArgumentList "-m uvicorn app.main:app --host 0.0.0.0 --port 8000" -WorkingDirectory $BackendDir -PassThru
    }
    try {
        Start-Process "http://localhost:5173"
        Set-Location $FrontendDir
        & npm.cmd run dev
    } finally {
        if ($backendProc -and !$backendProc.HasExited) {
            Stop-Process -Id $backendProc.Id -Force
        }
    }
} else {
  if ($existing) {
      Write-Host "Reiniciando servidor Casa 3D para aplicar la version mas reciente..." -ForegroundColor Yellow
      foreach ($conn in $existing) {
          Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue
      }
      Start-Sleep -Seconds 1
  }
  Write-Host "Abriendo http://localhost:8000 en tu navegador..." -ForegroundColor Green
  Write-Host "(Presiona Ctrl+C en esta ventana cuando quieras apagar el servidor)" -ForegroundColor Yellow
  Start-Job -ScriptBlock { Start-Sleep -Seconds 2; Start-Process "http://localhost:8000" } | Out-Null
  Set-Location $BackendDir
  & $PythonExe -m uvicorn app.main:app --host 0.0.0.0 --port 8000
}
