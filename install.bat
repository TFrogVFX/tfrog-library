@echo off
setlocal
title Library for After Effects - install / update
set "SRC=%~dp0tfrog.library"
set "EXTDIR=%APPDATA%\Adobe\CEP\extensions"
set "DST=%EXTDIR%\Library for After Effects"

if not exist "%SRC%\CSXS\manifest.xml" goto web

echo.
echo  Library for After Effects - install / update (from this folder)
echo  Target: %DST%
echo.
if not exist "%EXTDIR%" mkdir "%EXTDIR%"
robocopy "%SRC%" "%DST%" /MIR /XF .debug /NFL /NDL /NJH /NJS /NP >nul
if exist "%DST%\.debug" del /q "%DST%\.debug"
if errorlevel 8 (
  echo [ERROR] Copying failed. Close After Effects and try again.
  pause
  exit /b 1
)
rem the folder of versions before 1.14
if exist "%EXTDIR%\tfrog.library\CSXS" rmdir /s /q "%EXTDIR%\tfrog.library"
rem Allow unsigned extensions (CEP 9 to 16)
for %%v in (9 10 11 12 13 14 15 16) do reg add "HKCU\Software\Adobe\CSXS.%%v" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1
echo  Done.
goto end

:web
rem No panel folder next to this file: download the newest version from GitHub
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/TFrogVFX/tfrog-library/main/install.ps1 | iex"
if errorlevel 1 (
  echo [ERROR] Download/installation failed - check the internet connection and try again.
  pause
  exit /b 1
)

:end
echo.
echo  Start After Effects ^> Window ^> Extensions ^> Library
echo  Updates install themselves from GitHub when the panel opens.
echo  Your library folders and settings are kept.
echo.
pause
