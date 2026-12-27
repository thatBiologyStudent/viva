# Build the Windows installer and the Android APK on the Windows PC.
#
#   powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1
#   ... -Only windows     just the installer
#   ... -Only android     just the APK
#
# Both end up in release\.
#
# Needs: bun, Rust, Python 3, Visual Studio Build Tools (Desktop development with C++).
# For Android also: a JDK 17 or newer (JAVA_HOME), the Android SDK (ANDROID_HOME) with
# platform-tools, a platform, build-tools and an NDK (NDK_HOME).
#
# The signing keys are expected in %USERPROFILE%\.viva-signing, outside this folder: updater.key,
# viva.keystore and password.txt, the same files as on the Mac.
param([ValidateSet('all', 'windows', 'android')][string]$Only = 'all')

$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

function Run([string]$Program, [string[]]$Arguments) {
    Write-Host "> $Program $($Arguments -join ' ')" -ForegroundColor Cyan
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program failed (exit code $LASTEXITCODE)." }
}
function Need([string]$Command, [string]$Hint) {
    if (-not (Get-Command $Command -ErrorAction SilentlyContinue)) { throw "Missing: $Command. $Hint" }
}

Need 'bun' 'Install it from https://bun.sh'
Need 'cargo' 'Install Rust from https://rustup.rs'
Need 'python' 'Install it with: winget install Python.Python.3.13'

$version = (Get-Content -Raw 'src-tauri\tauri.conf.json' | ConvertFrom-Json).version
New-Item -ItemType Directory -Force 'release' | Out-Null
Run 'bun' @('install', '--frozen-lockfile')

if ($Only -ne 'android') {
    # Updates are only accepted when signed with this key, the same one as on the Mac. Without it the
    # app still builds, but not the signature.
    $key = Join-Path $env:USERPROFILE '.viva-signing\updater.key'
    $build = @('x', 'tauri', 'build', '--bundles', 'nsis')
    if (Test-Path $key) {
        $env:TAURI_SIGNING_PRIVATE_KEY = $key
        # The key has no password. CI keeps the build from stopping to ask for it.
        $env:CI = 'true'
    } else {
        Write-Host "No ${key}: building without the update signature." -ForegroundColor Yellow
        $noUpdate = Join-Path $env:TEMP 'viva-no-update.json'
        [IO.File]::WriteAllText($noUpdate, '{"bundle":{"createUpdaterArtifacts":false}}')
        $build += @('--config', $noUpdate)
    }
    # Without this the finished app contains the paths of this computer, and with them the user name.
    $env:RUSTFLAGS = "--remap-path-prefix=$env:USERPROFILE=C:\build"
    Run 'bun' $build
    Remove-Item Env:RUSTFLAGS
    Copy-Item "src-tauri\target\release\bundle\nsis\Viva_${version}_*-setup.exe*" 'release\' -Force
}

if ($Only -ne 'windows') {
    if (-not $env:ANDROID_HOME) { throw 'ANDROID_HOME is not set. Point it to the Android SDK.' }
    if (-not $env:JAVA_HOME) { throw 'JAVA_HOME is not set. Point it to a JDK, 17 or newer.' }
    if (-not $env:NDK_HOME) {
        $ndk = Get-ChildItem (Join-Path $env:ANDROID_HOME 'ndk') -Directory -ErrorAction SilentlyContinue | Sort-Object { [version]$_.Name } | Select-Object -Last 1
        if (-not $ndk) { throw 'No NDK found. Install one in the Android SDK manager.' }
        $env:NDK_HOME = $ndk.FullName
    }
    $tools = Get-ChildItem (Join-Path $env:ANDROID_HOME 'build-tools') -Directory -ErrorAction SilentlyContinue |
        Where-Object { Test-Path (Join-Path $_.FullName 'apksigner.bat') } |
        Sort-Object { [version]($_.Name -replace '-.*', '') } | Select-Object -Last 1
    if (-not $tools) { throw 'No build-tools found. Install them in the Android SDK manager.' }
    Run 'rustup' @('target', 'add', 'aarch64-linux-android')

    # One-time setup of the Android project.
    $android = 'src-tauri\gen\android'
    if (-not (Test-Path "$android\app")) { Run 'bun' @('x', 'tauri', 'android', 'init') }

    # Our changes to the generated project. Repeating them does no harm.
    $main = "$android\app\src\main"
    $utf8 = New-Object System.Text.UTF8Encoding $false
    $manifest = Join-Path (Get-Location) "$main\AndroidManifest.xml"
    $xml = [IO.File]::ReadAllText($manifest)
    if ($xml -notmatch 'ACCESS_LOCAL_NETWORK') {
        $internet = '<uses-permission android:name="android.permission.INTERNET" />'
        if (-not $xml.Contains($internet)) { throw 'The Android manifest looks different than expected; the network permission could not be added.' }
        $xml = $xml.Replace($internet, "$internet`r`n    <uses-permission android:name=`"android.permission.ACCESS_LOCAL_NETWORK`" />")
        [IO.File]::WriteAllText($manifest, $xml, $utf8)
    }
    Copy-Item 'scripts\android\MainActivity.kt' "$main\java\app\viva\practice\MainActivity.kt" -Force
    Copy-Item 'src-tauri\icons\android\*' "$main\res" -Recurse -Force

    # The same signing key as on the Mac. A new one would make an APK that phones refuse as an update.
    $keys = Join-Path $env:USERPROFILE '.viva-signing'
    $store = Join-Path $keys 'viva.keystore'
    $pass = Join-Path $keys 'password.txt'
    if (-not (Test-Path $store) -or -not (Test-Path $pass)) { throw "The Android signing key is missing: $store and password.txt. Copy them from your backup." }

    $apks = "$android\app\build\outputs\apk\universal\release"
    if (Test-Path $apks) { Remove-Item "$apks\*.apk" }
    # As above: no paths of this computer in the app. Tauri may replace these flags, so it is checked below.
    $env:CARGO_TARGET_AARCH64_LINUX_ANDROID_RUSTFLAGS = "--remap-path-prefix=$env:USERPROFILE=C:\build"
    Run 'bun' @('x', 'tauri', 'android', 'build', '--apk', '--target', 'aarch64')
    $built = Get-ChildItem "$apks\*.apk" | Select-Object -First 1
    if (-not $built) { throw "No APK found in $apks." }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [IO.Compression.ZipFile]::OpenRead($built.FullName)
    $memory = New-Object IO.MemoryStream
    $lib = $zip.GetEntry('lib/arm64-v8a/libviva_lib.so').Open()
    $lib.CopyTo($memory)
    $lib.Dispose(); $zip.Dispose()
    if ([Text.Encoding]::GetEncoding(28591).GetString($memory.ToArray()).Contains($env:USERPROFILE)) {
        Write-Host "The Android app contains the path $env:USERPROFILE, with your user name. Do not publish it if that is private; build it on the Mac instead." -ForegroundColor Yellow
    }
    $out = "release\Viva_${version}.apk"
    $aligned = "$apks\aligned.apk"
    Run (Join-Path $tools.FullName 'zipalign.exe') @('-f', '-P', '16', '4', $built.FullName, $aligned)
    Run (Join-Path $tools.FullName 'apksigner.bat') @('sign', '--ks', $store, '--ks-key-alias', 'viva', '--ks-pass', "file:$pass", '--out', $out, $aligned)
    Run (Join-Path $tools.FullName 'apksigner.bat') @('verify', $out)
}

Write-Host "`nDone:" -ForegroundColor Green
Get-ChildItem 'release' | Select-Object Name, @{ n = 'MB'; e = { [math]::Round($_.Length / 1MB, 1) } }
