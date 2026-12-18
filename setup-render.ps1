$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Force data | Out-Null
if (!(Test-Path 'node_modules/7zip-bin/win/x64/7za.exe')) {
    npm.cmd ci
    if ($LASTEXITCODE) { throw 'npm ci failed' }
}
if (!(Test-Path 'data/csdm/cs-demo-manager.exe')) {
    $url = 'https://github.com/akiver/cs-demo-manager/releases/download/v3.21.1/CS-Demo-Manager-Setup-3.21.1.exe'
    curl.exe -fSL --retry 3 $url -o data/setup.exe
    if ((Get-FileHash data/setup.exe).Hash -ne 'C0FCE00367D6C779F3895544B4FB59878156F9E8708AAFFA67C44A6B25E6A691') {throw 'CS Demo Manager checksum mismatch'}
    & node_modules/7zip-bin/win/x64/7za.exe x data/setup.exe '-odata/csdm' -y
    if (!(Test-Path 'data/csdm/cs-demo-manager.exe')) { throw 'Missing CS Demo Manager' }
}
Get-Command ffmpeg.exe,ffprobe.exe
if (!(Test-Path "$HOME/.csdm/ffmpeg/bin/ffmpeg.exe")) {
    New-Item -ItemType Directory -Force "$HOME/.csdm/ffmpeg/bin" | Out-Null
    Copy-Item (Get-Command ffmpeg.exe).Source "$HOME/.csdm/ffmpeg/bin/ffmpeg.exe"
}
if (Get-Command cargo -ErrorAction SilentlyContinue) {
    cargo build --locked --manifest-path skin/Cargo.toml --release
}
