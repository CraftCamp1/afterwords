# GitHub's machine is a Windows Server, where programs may not use the microphone until this is set.
foreach ($root in "HKCU:", "HKLM:") {
  $key = "$root\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone"
  foreach ($place in $key, "$key\NonPackaged") {
    if (-not (Test-Path $place)) { New-Item -Force $place | Out-Null }
    Set-ItemProperty $place Value Allow
  }
}
