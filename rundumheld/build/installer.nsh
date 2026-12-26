; Umzug von OnePC Guard: Die alten Aufgaben zeigen auf "OnePC Guard.exe". Sie werden sofort auf das
; neue Programm umgestellt, damit geplante Sicherungen weiterlaufen. Beim ersten Start benennt
; das Programm sie um.
!macro customInstall
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "foreach ($$t in @(@('OnePC Guard Sicherung','--backup-now'),@('OnePC Guard Autostart','--hidden'))) { if (Get-ScheduledTask -TaskName $$t[0] -ErrorAction SilentlyContinue) { Set-ScheduledTask -TaskName $$t[0] -Action (New-ScheduledTaskAction -Execute '$INSTDIR\${APP_EXECUTABLE_FILENAME}' -Argument $$t[1]) } }"`
  Pop $0
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    nsExec::Exec 'schtasks.exe /Delete /F /TN "${PRODUCT_NAME} Sicherung"'
    Pop $0
    nsExec::Exec 'schtasks.exe /Delete /F /TN "${PRODUCT_NAME} Autostart"'
    Pop $0
    nsExec::Exec 'schtasks.exe /Delete /F /TN "${PRODUCT_NAME} Pflege"'
    Pop $0
  ${endIf}
!macroend
