param([switch]$Dev)

$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

function Test-WindowsSdk {
    $kits = "${env:ProgramFiles(x86)}\Windows Kits\10\Lib"
    return (Test-Path $kits) -and (Get-ChildItem $kits -Directory | Where-Object { Test-Path "$($_.FullName)\um\x64\kernel32.lib" })
}

if (-not (Test-WindowsSdk)) {
    if (-not (Get-Command gcc -ErrorAction SilentlyContinue)) {
        throw "Neither the Windows SDK nor MinGW-w64 (gcc) was found. Install one of them (see docs/Building.md)."
    }
    Write-Host "Windows SDK not found: building with Rust's GNU toolchain." -ForegroundColor Yellow
    rustup toolchain install stable-x86_64-pc-windows-gnu --profile minimal | Out-Null
    $env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-gnu"
}

if (-not (Test-Path node_modules)) { npm ci }

if ($Dev) {
    npm run dev
} else {
    npm run build
    $installer = Get-ChildItem src-tauri/target/release/bundle/nsis/*.exe | Sort-Object LastWriteTime | Select-Object -Last 1
    Write-Host "Installer: $($installer.FullName)" -ForegroundColor Green
}
