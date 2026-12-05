; Keep portable-style data safe even when upgrading an older uninstaller that
; recursively removes the installation directory. No shell/terminal is needed.
!macro customCheckAppRunning
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
  ${If} $R0 == 0
    ${nsProcess::KillProcess} "${APP_EXECUTABLE_FILENAME}" $R0
    Sleep 1000
  ${EndIf}
  !ifndef BUILD_UNINSTALLER
    ${If} ${FileExists} "$INSTDIR\data\*.*"
      ${If} ${FileExists} "$INSTDIR.aiud-data-backup\*.*"
        MessageBox MB_OK|MB_ICONSTOP "A previous data backup exists: $INSTDIR.aiud-data-backup. Installation stopped to protect your data."
        Abort
      ${EndIf}
      ClearErrors
      Rename "$INSTDIR\data" "$INSTDIR.aiud-data-backup"
      ${If} ${Errors}
        MessageBox MB_OK|MB_ICONSTOP "Could not preserve account data. Close the app and its login windows, then try again. No files have been removed."
        Abort
      ${EndIf}
    ${EndIf}
  !endif
!macroend

!macro customInstall
  ${If} ${FileExists} "$INSTDIR.aiud-data-backup\*.*"
    ClearErrors
    Rename "$INSTDIR.aiud-data-backup" "$INSTDIR\data"
    ${If} ${Errors}
      MessageBox MB_OK|MB_ICONSTOP "Account data is preserved at $INSTDIR.aiud-data-backup. Restore it to the app's data folder before starting the app."
      Abort
    ${EndIf}
  ${EndIf}
!macroend

; Future uninstallers preserve data as well. Only app files are removed.
!macro customRemoveFiles
  SetOutPath $TEMP
  FindFirst $R1 $R2 "$INSTDIR\*.*"
  aiud_remove_loop:
    StrCmp $R2 "" aiud_remove_done
    StrCmp $R2 "." aiud_remove_next
    StrCmp $R2 ".." aiud_remove_next
    StrCmp $R2 "data" aiud_remove_next
    IfFileExists "$INSTDIR\$R2\*.*" 0 aiud_remove_file
      RMDir /r "$INSTDIR\$R2"
      Goto aiud_remove_next
    aiud_remove_file:
      Delete "$INSTDIR\$R2"
    aiud_remove_next:
      FindNext $R1 $R2
      Goto aiud_remove_loop
  aiud_remove_done:
  FindClose $R1
  RMDir "$INSTDIR"
!macroend
