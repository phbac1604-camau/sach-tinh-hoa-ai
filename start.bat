@echo off
chcp 65001 >nul
title Tro Ly Dich ^& Nghe Sach Tinh Hoa AI
echo Dang khoi dong Tu Sach Tinh Hoa AI tai http://localhost:8688 ...
start "" /B cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:8688"
python "%~dp0app.py"
pause
