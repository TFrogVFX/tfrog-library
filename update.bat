@echo off
setlocal EnableDelayedExpansion
title Library for After Effects - update
echo.
echo  Library for After Effects - update
echo  ----------------------------------
echo  1. closes After Effects  2. installs the newest panel from GitHub  3. starts After Effects again
echo  Your library folders, favorites, tags and settings are kept.
echo.

rem --- 1) where After Effects runs (to start the same version again), then close it ---
set "AEEXE="
for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "$p = Get-Process AfterFX -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1; if ($p) { $p.Path }"`) do set "AEEXE=%%p"

tasklist /FI "IMAGENAME eq AfterFX.exe" 2>nul | find /I "AfterFX.exe" >nul
if errorlevel 1 goto closed

echo  After Effects is open. SAVE YOUR PROJECT NOW.
echo  Then press any key - After Effects will be closed.
pause >nul
taskkill /IM AfterFX.exe >nul 2>&1
echo  Waiting for After Effects to close (answer its "save?" question if it asks) ...
set /a n=0
:waitae
timeout /t 2 /nobreak >nul
tasklist /FI "IMAGENAME eq AfterFX.exe" 2>nul | find /I "AfterFX.exe" >nul
if errorlevel 1 goto closed
set /a n+=1
if !n! lss 60 goto waitae
echo.
echo  After Effects is still open.
choice /C YN /M "  Force it to close? Unsaved changes are LOST"
if errorlevel 2 (
  echo  Cancelled - nothing was changed.
  pause
  exit /b 1
)
taskkill /F /IM AfterFX.exe >nul 2>&1
timeout /t 2 /nobreak >nul

:closed
rem a panel that hung keeps its own process - it has to go too, else its files stay locked
taskkill /F /IM CEPHtmlEngine.exe >nul 2>&1
timeout /t 1 /nobreak >nul

rem --- 2) newest panel from GitHub (every file checked with sha256) ---
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/TFrogVFX/tfrog-library/main/install.ps1 | iex"
if errorlevel 1 (
  echo.
  echo  [ERROR] Download/installation failed - check the internet connection and run this file again.
  pause
  exit /b 1
)

rem --- 3) start After Effects again ---
if not defined AEEXE (
  for /f "usebackq delims=" %%p in (`powershell -NoProfile -Command "Get-ChildItem -Path ($env:ProgramFiles + '\Adobe') -Filter AfterFX.exe -Recurse -Depth 3 -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName"`) do set "AEEXE=%%p"
)
if defined AEEXE (
  echo  Starting After Effects: !AEEXE!
  start "" "!AEEXE!"
  echo  The panel: Window ^> Extensions ^> Library
) else (
  echo  After Effects wasn't found - start it yourself: Window ^> Extensions ^> Library
)
echo.
timeout /t 8 >nul
