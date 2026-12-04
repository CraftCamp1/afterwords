; Hooks for Tauri's NSIS installer (bundle > windows > nsis > installerHooks).

; Installing over an older version: its runtime\ must go first, or packages it had and this version
; does not would stay behind and could still be imported. Only a folder holding the app's own marker
; next to python.exe is touched, and only once the app and its service are closed.
!macro NSIS_HOOK_PREINSTALL
  ${If} ${FileExists} "$INSTDIR\runtime\meetingnotes-installed"
  ${AndIf} ${FileExists} "$INSTDIR\runtime\python.exe"
    ; Tauri's own check, by path through the Restart Manager: offers to close the app, or aborts.
    ; Closing the app also ends its service, which runs inside the app's job object.
    !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
    !insertmacro CheckIfAppIsRunning "$INSTDIR\runtime\python.exe" "${PRODUCTNAME}"
    ${If} ${FileExists} "$INSTDIR\runtime.old\*.*"
      ; Left by an install that stopped part-way; never removed unless it is the app's own.
      ${IfNot} ${FileExists} "$INSTDIR\runtime.old\meetingnotes-installed"
        Abort "$INSTDIR\runtime.old exists and was not made by ${PRODUCTNAME}. Move it away and run the installer again."
      ${EndIf}
      RMDir /r "$INSTDIR\runtime.old"
    ${EndIf}
    ClearErrors
    ; A folder whose files are still in use cannot be renamed, so nothing is deleted in that case.
    Rename "$INSTDIR\runtime" "$INSTDIR\runtime.old"
    ${If} ${Errors}
      Abort "${PRODUCTNAME} is still running. Quit it from the tray icon and run the installer again."
    ${EndIf}
    RMDir /r "$INSTDIR\runtime.old"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; The generated uninstaller tried this before its folders were gone; only removes an empty folder.
  RMDir "$INSTDIR"
!macroend
