# Baut OnePC-Guard.exe mit PyInstaller (Windows)
$ErrorActionPreference = "Stop"
python -m pip install -r requirements-dev.txt
python -m pytest -q
python -m PyInstaller --noconfirm --windowed --name "OnePC-Guard" `
  --icon assets\onepc-guard.ico --paths . onepc_guard\__main__.py
Write-Host "Fertig: dist\OnePC-Guard\OnePC-Guard.exe"
