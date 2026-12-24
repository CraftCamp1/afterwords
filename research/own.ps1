$who = Start-Process python -ArgumentList "research/mic_windows.py" -NoNewWindow -PassThru
Start-Sleep 2
foreach ($what in "microphone", "computer") {
  Write-Host "$(Get-Date -Format HH:mm:ss) == record the $what for 5 s"
  python research/own_recording.py $what 5
  Start-Sleep 2
}
Write-Host "$(Get-Date -Format HH:mm:ss) == record the microphone, then end the program by force"
$p = Start-Process python -ArgumentList "research/own_recording.py microphone 60" -NoNewWindow -PassThru
Start-Sleep 5
Stop-Process -Id $p.Id -Force
Write-Host "$(Get-Date -Format HH:mm:ss) == ended by force"
Start-Sleep 8
Stop-Process -Id $who.Id -Force
python research/mic_windows.py --once
reg query "HKCU\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone" /s
