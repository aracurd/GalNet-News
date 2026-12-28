<#
.SYNOPSIS
  Builds, tests and packs a GalNet News release into build\release\.
.DESCRIPTION
  Writes GalNet-<version>.zip, X4Native-<game build>-for-GalNet.zip and SHA256SUMS.txt.
  Stops if a test fails, if a DLL needs a C++ runtime that players may not have, or if a file
  contains a path or name from this PC. Publishes and installs nothing.
.PARAMETER SkipBuild
  Packs the DLLs and the companion that are already built.
.PARAMETER Suffix
  Added to the version in the name of the GalNet ZIP file, such as -fleet.1.
#>
[CmdletBinding()]
param([string]$Python = 'python', [switch]$SkipBuild, [string]$Suffix)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$mod = "$root\mods\galnet_bridge"
$x4n = "$root\external\X4Native"
$out = "$root\build\release"

# One version everywhere.
$number = ([xml](Get-Content -LiteralPath "$mod\content.xml" -Raw)).content.version
$version = '{0}.{1:00}' -f [math]::Floor([int]$number / 100), ([int]$number % 100)
foreach ($check in @(
        @('native\galnet\bridge.cpp', "[`"bridgeVersion`"] = `"$version`""), @('galnet\server.py', "newsroomVersion=`"$version`""),
        @('tools\release\README.txt', "GalNet News $version "))) {
    if (-not (Get-Content -LiteralPath "$root\$($check[0])" -Raw).Contains($check[1])) { throw "$($check[0]) is not at version $version." }
}

if (-not $SkipBuild) {
    & "$PSScriptRoot\Build-Native.ps1"
    & "$PSScriptRoot\Build-GalNetCompanion.ps1" -Python $Python
}
if ((Test-Path -LiteralPath "$mod\companion\_internal\galnet") -or
    -not (Test-Path -LiteralPath "$mod\companion\_internal\index.html" -PathType Leaf)) {
    throw 'A standard companion is required for release. Run Build-GalNetCompanion.ps1 without a custom entry point.'
}
# Never pack an old build or another version of X4Native.
$pinned = [regex]::Match((Get-Content -LiteralPath "$PSScriptRoot\Build-Native.ps1" -Raw), "\`$commit = '([0-9a-f]{40})'").Groups[1].Value
$commit = git -C $x4n rev-parse HEAD
if (-not $pinned -or $commit -ne $pinned) { throw "The X4Native source is at $commit, but Build-Native.ps1 needs $pinned." }
if (git -C $x4n status --porcelain --untracked-files=no) { throw 'The X4Native source has local changes.' }
$label = [regex]::Match((Get-Content -LiteralPath "$x4n\sdk\x4_game_types.h" -Raw), 'X4_GAME_VERSION_LABEL "([^"]+)"').Groups[1].Value
$latin = [Text.Encoding]::Latin1
if (-not $label -or -not $latin.GetString([IO.File]::ReadAllBytes("$x4n\native\x4native_core.dll")).Contains($label)) {
    throw "x4native_core.dll was not built for game version $label."
}
function Assert-Fresh([string]$Built, $Sources) {
    $newest = $Sources | Sort-Object LastWriteTime | Select-Object -Last 1
    if ((Get-Item -LiteralPath $Built).LastWriteTime -lt $newest.LastWriteTime) { throw "$Built is older than $($newest.Name). Build it again." }
}
Assert-Fresh "$mod\native\galnet_bridge.dll" (Get-ChildItem "$root\native\galnet\*" -Include bridge.cpp, *.h, CMakeLists.txt)
Assert-Fresh "$mod\companion\GalNet.exe" (Get-ChildItem "$root\galnet\*" -Include *.py, *.mjs, *.css, *.html, *.svg, atlas.json, iconnames.json, gamedata.json -Exclude test_*, *.test.mjs)

$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -property installationPath
$cmake = "$vs\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe"
& $cmake --build "$root\build\galnet" --config Release --target bridge_test launcher_test -- /v:minimal /nologo | Out-Host
if ($LASTEXITCODE) { throw 'Could not build the native tests.' }

$tests = @(
    @{ Name = 'Python'; Folder = "$root\galnet"; Exe = $Python; Arguments = @('-m', 'unittest') }
    @{ Name = 'Startup'; Folder = $root; Exe = $Python; Arguments = @('tools/test_galnet_launcher.py') }
    @{ Name = 'Browser'; Folder = "$root\galnet"; Exe = 'node'; Arguments = @('--test') }
) | ForEach-Object -Parallel {
    Set-Location -LiteralPath $_.Folder
    $PSNativeCommandUseErrorActionPreference = $false
    $text = & $_.Exe @($_.Arguments) 2>&1 | Out-String
    [pscustomobject]@{ Name = $_.Name; Code = $LASTEXITCODE; Text = $text }
}
foreach ($test in $tests) {
    if ($test.Code) {
        $test.Text -split '\r?\n' | Where-Object { $_ -and $_ -notmatch '^\s*✔' } | Out-Host
        throw "$($test.Name) tests failed."
    }
    "$($test.Name) tests passed"
}

if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Recurse -Force }
$stage = "$out\files"
$galnet = "$stage\GalNet\galnet_bridge"
$native = "$stage\X4Native\x4native"
[void](New-Item -ItemType Directory -Force -Path "$galnet\licenses", "$galnet\md", "$galnet\native", $native)
foreach ($file in 'content.xml', 'x4native.json', 'JSON-LICENSE.txt', 'md\galnet_map.xml', 'md\galnet_stations.xml', 'md\galnet_watch.xml', 'native\galnet_bridge.dll') {
    Copy-Item -LiteralPath "$mod\$file" -Destination "$galnet\$file"
}
Copy-Item -LiteralPath "$mod\companion" -Destination $galnet -Recurse
Remove-Item -LiteralPath "$galnet\companion\manual-only.txt" -ErrorAction Ignore
Copy-Item -LiteralPath "$PSScriptRoot\release\README.txt" -Destination $galnet
Move-Item -LiteralPath "$galnet\JSON-LICENSE.txt" -Destination "$galnet\licenses\JSON for Modern C++.txt"
Copy-Item -LiteralPath "$x4n\LICENSE" -Destination "$galnet\licenses\X4Native.txt"
# Python's own file also covers the libraries that come with it, such as OpenSSL and SQLite.
$base = & "$root\build\galnet-companion\venv\Scripts\python.exe" -c 'import sys; print(sys.base_prefix)'
Copy-Item -LiteralPath "$base\LICENSE.txt" -Destination "$galnet\licenses\Python.txt"
if (Test-Path -LiteralPath "$root\LICENSE") { Copy-Item -LiteralPath "$root\LICENSE" -Destination "$galnet\licenses\GalNet.txt" }
else { Write-Warning 'There is no LICENSE file yet. Add one before you publish.' }

& $cmake --install "$x4n\build" --prefix $native --config Release | Out-Null
if ($LASTEXITCODE) { throw 'Could not stage X4Native.' }
[void](New-Item -ItemType Directory -Force -Path "$native\licenses")
(Get-Content -LiteralPath "$PSScriptRoot\release\X4NATIVE.txt" -Raw).Replace('@COMMIT@', $commit) |
    Set-Content -LiteralPath "$native\README.txt" -NoNewline
Copy-Item -LiteralPath "$x4n\LICENSE" -Destination "$native\licenses\X4Native.txt"
Copy-Item -LiteralPath "$x4n\build\_deps\minhook-src\LICENSE.txt" -Destination "$native\licenses\MinHook.txt"
Copy-Item -LiteralPath "$x4n\build\_deps\json-src\LICENSE.MIT" -Destination "$native\licenses\JSON for Modern C++.txt"
if (-not (Get-Content -LiteralPath "$PSScriptRoot\release\README.txt" -Raw).Contains("X4Native-$label-for-GalNet.zip")) {
    throw "tools\release\README.txt does not name X4Native-$label-for-GalNet.zip."
}

& "$root\build\galnet-companion\venv\Scripts\python.exe" "$PSScriptRoot\check_release.py" $stage
if ($LASTEXITCODE) { throw 'The package is not fit for release.' }

$zips = "$out\GalNet-$version$Suffix.zip", "$out\X4Native-$label-for-GalNet.zip"
[IO.Compression.ZipFile]::CreateFromDirectory("$stage\GalNet", $zips[0], 'Optimal', $false)
[IO.Compression.ZipFile]::CreateFromDirectory("$stage\X4Native", $zips[1], 'Optimal', $false)
$zips | ForEach-Object { '{0}  {1}' -f (Get-FileHash -LiteralPath $_).Hash.ToLower(), (Split-Path $_ -Leaf) } |
    Set-Content -LiteralPath "$out\SHA256SUMS.txt"
Get-ChildItem -LiteralPath $out -File | ForEach-Object { '{0}  {1:n1} MB' -f $_.FullName, ($_.Length / 1MB) }
