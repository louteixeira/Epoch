; Epoch keeps its data in %APPDATA%\Epoch, not the folder named after the app's
; identifier that the uninstaller's "Delete the application data" box covers.
; Remove it too, but only when that box is ticked.
!macro NSIS_HOOK_POSTUNINSTALL
  ; Open at Login's entry (tauri-plugin-autostart), which would point at the removed app
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Epoch"
  ${If} $DeleteAppDataCheckboxState = 1
    RMDir /r "$APPDATA\Epoch"
  ${EndIf}
!macroend
