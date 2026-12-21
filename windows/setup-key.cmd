@echo off
chcp 65001 >nul
title Karaoke
set "B="
for %%P in ("%ProgramFiles%\Google\Chrome\Application\chrome.exe" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe") do if not defined B if exist %%P set "B=%%~P"
if not defined B echo ไม่พบ Google Chrome หรือ Microsoft Edge & pause >nul & exit /b 1
for %%D in ("%~dp0..\extension") do set "X=%%~fD"
start "" "%B%" --user-data-dir="%LOCALAPPDATA%\Karaoke\browser" --no-first-run --no-default-browser-check --new-window
echo ในหน้าต่างที่เปิดขึ้นมา
echo 1. พิมพ์ chrome://extensions ในช่องที่อยู่ แล้วกด Enter
echo 2. เปิดสวิตช์โหมดนักพัฒนา
echo 3. กดปุ่มโหลดส่วนขยายที่แตกไฟล์แล้ว แล้วเลือกโฟลเดอร์
echo    %X%
echo 4. ปิดหน้าต่าง แล้วเปิดคาราโอเกะตามปกติ
pause >nul
