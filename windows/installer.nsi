; ชุดติดตั้ง: ลงเฉพาะผู้ใช้คนนี้ ไม่ต้องใช้สิทธิ์ผู้ดูแล
Unicode true
!include MUI2.nsh
!include x64.nsh
!include WinVer.nsh
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\KaraokeYouTube"

Name "คาราโอเกะ"
OutFile "${OUT}"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Karaoke"
InstallDirRegKey HKCU "${UNKEY}" "InstallLocation"
SetCompressor /SOLID lzma
SetCompressorDictSize 64
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "คาราโอเกะ"
VIAddVersionKey "FileDescription" "ชุดติดตั้งคาราโอเกะ"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" ""

!define MUI_ICON "karaoke.ico"
!define MUI_UNICON "karaoke.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\karaoke.exe"
!define MUI_FINISHPAGE_RUN_TEXT "เปิดคาราโอเกะเลย"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Thai"

Function .onInit
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_OK|MB_ICONSTOP "ต้องใช้ Windows 10 หรือ 11" /SD IDOK
    Abort
  ${EndIf}
  ${IfNot} ${RunningX64}
  ${AndIfNot} ${IsNativeARM64}
    MessageBox MB_OK|MB_ICONSTOP "ต้องใช้ Windows แบบ 64 บิต" /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

Section
  ; ลงทับของเดิม: ปิดเซิร์ฟเวอร์เก่าก่อน ไม่งั้นไฟล์ถูกล็อก
  ${If} ${FileExists} "$INSTDIR\app\windows\stop.mjs"
    nsExec::Exec '"$INSTDIR\node.exe" "$INSTDIR\app\windows\stop.mjs"'
    Pop $0
    RMDir /r "$INSTDIR\app"
  ${EndIf}
  SetOutPath "$INSTDIR"
  File "${STAGE}/node.exe"
  File "${STAGE}/karaoke.exe"
  SetOutPath "$INSTDIR\app"
  File /r "${STAGE}/app/*"
  SetOutPath "$INSTDIR\bin"
  SetOverwrite ifnewer ; ถ้าผู้ใช้อัปเดตตัวค้นหาไปใหม่กว่าแล้ว ไม่ย้อนกลับ
  File "${STAGE}/bin/yt-dlp.exe"
  SetOverwrite on
  SetOutPath "$INSTDIR"
  WriteUninstaller "$INSTDIR\uninstall.exe"

  CreateDirectory "$SMPROGRAMS\คาราโอเกะ"
  CreateShortcut "$SMPROGRAMS\คาราโอเกะ\คาราโอเกะ.lnk" "$INSTDIR\karaoke.exe"
  CreateShortcut "$SMPROGRAMS\คาราโอเกะ\อัปเดตตัวค้นหาเพลง.lnk" "$INSTDIR\app\windows\update-search.cmd" "" "$INSTDIR\karaoke.exe"
  CreateShortcut "$SMPROGRAMS\คาราโอเกะ\ติดตั้งตัวปรับคีย์.lnk" "$INSTDIR\app\windows\setup-key.cmd" "" "$INSTDIR\karaoke.exe"
  CreateShortcut "$SMPROGRAMS\คาราโอเกะ\ถอนการติดตั้ง.lnk" "$INSTDIR\uninstall.exe"
  CreateShortcut "$DESKTOP\คาราโอเกะ.lnk" "$INSTDIR\karaoke.exe"

  WriteRegStr HKCU "${UNKEY}" "DisplayName" "คาราโอเกะ"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\karaoke.exe"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" ${SIZE_KB}
SectionEnd

Section "Uninstall"
  nsExec::Exec '"$INSTDIR\node.exe" "$INSTDIR\app\windows\stop.mjs"'
  Pop $0
  ; ลบเฉพาะของที่ติดตั้งไว้ เผื่อผู้ใช้เลือกโฟลเดอร์ที่มีไฟล์อื่นอยู่
  RMDir /r "$INSTDIR\app"
  RMDir /r "$INSTDIR\bin"
  Delete "$INSTDIR\node.exe"
  Delete "$INSTDIR\karaoke.exe"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\คาราโอเกะ.lnk"
  RMDir /r "$SMPROGRAMS\คาราโอเกะ"
  DeleteRegKey HKCU "${UNKEY}"
  MessageBox MB_YESNO|MB_ICONQUESTION "ลบคิวเพลงและประวัติที่เก็บไว้ด้วยไหม" /SD IDNO IDNO keep
    RMDir /r "$LOCALAPPDATA\Karaoke"
  keep:
SectionEnd
