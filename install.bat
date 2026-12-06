@echo off
setlocal
title tfrog Library - install / update
set "SRC=%~dp0tfrog.library"
set "EXTDIR=%APPDATA%\Adobe\CEP\extensions"
set "DST=%EXTDIR%\tfrog.library"

if not exist "%SRC%\CSXS\manifest.xml" (
  echo [ERROR] Folder "tfrog.library" not found next to install.bat.
  pause
  exit /b 1
)

echo.
echo  tfrog Library - install / update
echo  Target: %DST%
echo.

if not exist "%EXTDIR%" mkdir "%EXTDIR%"
robocopy "%SRC%" "%DST%" /MIR /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 (
  echo [ERROR] Copying failed. Close After Effects and try again.
  pause
  exit /b 1
)

rem Allow unsigned extensions (CEP 9 to 16)
for %%v in (9 10 11 12 13 14 15 16) do reg add "HKCU\Software\Adobe\CSXS.%%v" /v PlayerDebugMode /t REG_SZ /d 1 /f >nul 2>&1

echo  Done.
echo.
echo  First install: start After Effects ^> Window ^> Extensions ^> tfrog Library
echo  Later updates: the panel updates itself from GitHub (badge at the bottom right).
echo  Your library folders and settings are kept.
echo.
pause
