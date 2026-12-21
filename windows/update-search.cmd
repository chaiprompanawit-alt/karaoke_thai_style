@echo off
chcp 65001 >nul
title Karaoke
"%~dp0..\..\bin\yt-dlp.exe" -U
echo.
echo เสร็จแล้ว ปิดหน้าต่างนี้ได้
pause >nul
