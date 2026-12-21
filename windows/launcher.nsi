; karaoke.exe: เปิดโปรแกรมโดยไม่มีหน้าต่างดำ และแปลรหัสผิดพลาดเป็นข้อความไทย
Unicode true
Name "คาราโอเกะ"
OutFile "${STAGE}/karaoke.exe"
Icon "karaoke.ico"
RequestExecutionLevel user
SilentInstall silent
SetCompressor lzma
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "คาราโอเกะ"
VIAddVersionKey "FileDescription" "คาราโอเกะ"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" ""

Section
  nsExec::Exec '"$EXEDIR\node.exe" "$EXEDIR\app\windows\launch.mjs"'
  Pop $0
  StrCmp $0 "0" done
  StrCpy $1 "เปิดโปรแกรมไม่สำเร็จ ($0) ลองติดตั้งใหม่อีกครั้ง"
  StrCmp $0 "2" 0 +2
    StrCpy $1 "ไม่พบ Google Chrome หรือ Microsoft Edge$\r$\nติดตั้ง Chrome แล้วเปิดใหม่"
  StrCmp $0 "3" 0 +2
    StrCpy $1 "พอร์ต 8787 มีโปรแกรมอื่นใช้อยู่$\r$\nปิดโปรแกรมนั้นแล้วเปิดใหม่"
  StrCmp $0 "4" 0 +2
    StrCpy $1 "เริ่มเซิร์ฟเวอร์ไม่สำเร็จ ดูรายละเอียดที่$\r$\n$LOCALAPPDATA\Karaoke\server.log"
  MessageBox MB_OK|MB_ICONEXCLAMATION "$1" /SD IDOK
  SetErrorLevel 1
done:
SectionEnd
