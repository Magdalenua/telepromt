@echo off
cd /d "%~dp0"
set "PY=python"
python -c "" >nul 2>&1 || set "PY=py -3"
%PY% -c "" >nul 2>&1 || goto sinpython
%PY% server.py %*
pause
exit /b
:sinpython
echo.
echo  No se encontro Python 3. Instalalo gratis desde https://www.python.org/downloads/
echo  y marca la casilla "Add python.exe to PATH" al instalarlo. Luego abre este archivo otra vez.
echo.
pause
