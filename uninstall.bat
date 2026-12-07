@echo off
setlocal
title Library for After Effects - uninstall
set "EXTDIR=%APPDATA%\Adobe\CEP\extensions"
set "DST=%EXTDIR%\Library for After Effects"
set "OLD=%EXTDIR%\tfrog.library"
set "GONE="
if exist "%DST%" ( rmdir /s /q "%DST%" & echo Panel removed: %DST% & set "GONE=1" )
if exist "%OLD%" ( rmdir /s /q "%OLD%" & echo Panel removed: %OLD% & set "GONE=1" )
if not defined GONE echo The panel was not installed.
echo.
echo Settings are still in %APPDATA%\Library for After Effects (you can delete that folder).
echo Thumbnails, the AI and the audio track copies are in %LOCALAPPDATA%\Library for After Effects (you can delete that folder).
echo.
pause
