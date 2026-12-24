# Gives a throwaway Windows machine, such as a GitHub runner, a sound card and a microphone that tests can
# play into: "Scream" is the speakers, and what is played to "CABLE Input" is heard by the microphone
# "CABLE Output". Never run it on a PC that is in use: it installs drivers and changes the default devices.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if (-not $env:GITHUB_ACTIONS) { throw 'Only on a GitHub runner' }
$work = New-Item -ItemType Directory -Force (Join-Path $env:RUNNER_TEMP 'sound')

function Get-Checked($url, $name, $sha256) {
    $file = Join-Path $work $name
    Invoke-WebRequest $url -OutFile $file -MaximumRetryCount 4 -RetryIntervalSec 5
    $got = (Get-FileHash $file -Algorithm SHA256).Hash.ToLowerInvariant()
    Write-Host "$name $got"
    if ($sha256 -and $got -ne $sha256) { throw "$name is not the file this script was written for: $got" }
    $folder = Join-Path $work ([IO.Path]::GetFileNameWithoutExtension($name))
    Expand-Archive $file $folder -Force
    return $folder
}

$scream = Get-Checked 'https://github.com/duncanthrax/scream/releases/download/4.0/Scream4.0.zip' 'scream.zip' `
    'fa33e25f9a46c61e4e0cd83362c51c3d2a45c6fe4091aad7507e240e40f1a520'
$cable = Get-Checked 'https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack46.zip' 'cable.zip' ''
$devcon = Join-Path $scream 'Install\helpers\devcon-x64.exe'

# Trust the makers' own signatures, so that Windows does not ask.
foreach ($signed in "$scream\Install\driver\x64\scream.cat", (Get-ChildItem $cable -Filter '*.cat').FullName) {
    foreach ($one in $signed) {
        $s = Get-AuthenticodeSignature $one
        Write-Host $one $s.Status $s.SignerCertificate.Subject
        if ($s.SignerCertificate) {
            $cer = Join-Path $work 'signer.cer'
            [IO.File]::WriteAllBytes($cer, $s.SignerCertificate.Export('Cert'))
            Import-Certificate $cer -CertStoreLocation Cert:\LocalMachine\TrustedPublisher | Out-Null
        }
    }
}
Get-ChildItem $cable | Format-Table Name, Length | Out-String | Write-Host

& $devcon install "$scream\Install\driver\x64\Scream.inf" '*Scream' | Out-Host
reg add HKLM\SOFTWARE\VB-Audio\Cable /v VBAudioCableWDM_LoopBack /t REG_DWORD /d 1 /f | Out-Host
& $devcon install "$cable\vbMmeCable64_win10.inf" VBAudioVACWDM | Out-Host
Restart-Service AudioEndpointBuilder -Force
Start-Service Audiosrv
Get-PnpDevice -Class MEDIA, AudioEndpoint -ErrorAction SilentlyContinue | Format-Table Status, FriendlyName, InstanceId -AutoSize | Out-String -Width 200 | Write-Host

# Windows Server refuses the microphone to apps until it is told not to.
foreach ($root in 'HKCU:', 'HKLM:') {
    $key = "$root\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone"
    foreach ($path in $key, "$key\NonPackaged") {
        if (-not (Test-Path $path)) { New-Item -Force $path | Out-Null }
        Set-ItemProperty $path Value Allow
    }
}
