@echo off
chcp 65001 >nul
taskkill /F /IM llama-server.exe >nul 2>nul
echo 本地千问服务已停止，内存已释放。
timeout /t 2 >nul