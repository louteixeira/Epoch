; Epoch keeps its data in %APPDATA%\Epoch, not the folder named after the app's
; identifier that the uninstaller's "Delete the application data" box covers.
; Remove it too, but only when that box is ticked.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
    RMDir /r "$APPDATA\Epoch"
  ${EndIf}
!macroend
