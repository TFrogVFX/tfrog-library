@echo off
setlocal
title Library for After Effects - uninstall
set "DST=%APPDATA%\Adobe\CEP\extensions\tfrog.library"
if exist "%DST%" (
  rmdir /s /q "%DST%"
  echo Panel removed: %DST%
) else (
  echo The panel was not installed.
)
echo.
echo Settings are still in %APPDATA%\tfrog\library (you can delete that folder).
echo Thumbnails are in %LOCALAPPDATA%\tfrog\Library\Thumbnails (you can delete that folder).
echo.
pause
