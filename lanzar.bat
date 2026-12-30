@echo off
setlocal
chcp 65001 >nul
title Serial Frame Sniffer - Lanzador
cd /d "%~dp0"

:menu
cls
echo.
echo  ==============================================
echo     SERIAL FRAME SNIFFER  -  LANZADOR
echo  ==============================================
echo     1. C#  / Avalonia
echo     2. Python / PySide6
echo     3. Tauri (Rust + web)
echo     4. Electron
echo     5. Salir
echo  ==============================================
echo.
set "opcion="
set /p "opcion=Elige una opcion (1-5): "

if "%opcion%"=="1" goto csharp
if "%opcion%"=="2" goto python
if "%opcion%"=="3" goto tauri
if "%opcion%"=="4" goto electron
if "%opcion%"=="5" goto fin
goto menu

:csharp
echo.
echo  [C# / Avalonia] Arrancando (la primera vez descarga paquetes)...
cd /d "%~dp0apps\csharp-avalonia"
dotnet run
goto volver

:python
echo.
echo  [Python / PySide6] Preparando...
cd /d "%~dp0apps\python-pyside6"
if not exist ".venv\Scripts\python.exe" goto py_setup
".venv\Scripts\python.exe" -c "import PySide6" >nul 2>&1
if errorlevel 1 goto py_setup
goto py_run

:py_setup
echo    Recreando entorno virtual e instalando PySide6 (la primera vez tarda unos minutos)...
if exist ".venv" rmdir /s /q ".venv"
python -m venv .venv
".venv\Scripts\python.exe" -m pip install --upgrade pip --disable-pip-version-check
".venv\Scripts\python.exe" -m pip install --disable-pip-version-check -r requirements.txt

:py_run
".venv\Scripts\python.exe" main.py
goto volver

:tauri
echo.
echo  [Tauri] Instalando/verificando dependencias y arrancando...
cd /d "%~dp0apps\tauri"
call npm install
call npm run tauri dev
goto volver

:electron
echo.
echo  [Electron] Instalando/verificando dependencias y arrancando...
cd /d "%~dp0apps\electron"
call npm install
call npm run dev
goto volver

:volver
echo.
echo  La aplicacion se ha cerrado.
echo.
pause
goto menu

:fin
endlocal
