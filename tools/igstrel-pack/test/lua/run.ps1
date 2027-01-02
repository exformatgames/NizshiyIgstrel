param(
    [string]$PzDir = $env:PZ_DIR,
    [string]$BuildDir = "",
    [string]$Spec = "packs_loader_spec.lua"
)

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = (Resolve-Path (Join-Path $here "..\..\..\..")).Path

if (-not $PzDir) {
    $candidates = @(
        "C:\Program Files (x86)\Steam\steamapps\common\ProjectZomboid",
        "C:\Program Files\Steam\steamapps\common\ProjectZomboid"
    )
    foreach ($candidate in $candidates) {
        if (Test-Path (Join-Path $candidate "projectzomboid.jar")) {
            $PzDir = $candidate
            break
        }
    }
}
if (-not $PzDir) {
    throw "Project Zomboid folder not found. Pass -PzDir <path> or set PZ_DIR."
}
$PzDir = (Resolve-Path $PzDir).Path
$jar = Join-Path $PzDir "projectzomboid.jar"
$java = Join-Path $PzDir "jre64\bin\java.exe"
if (-not (Test-Path $jar) -or -not (Test-Path $java) -or -not (Test-Path (Join-Path $PzDir "stdlib.lua"))) {
    throw "Not a Project Zomboid install folder: $PzDir"
}
$javac = Get-Command javac -ErrorAction SilentlyContinue
if (-not $javac) {
    throw "javac is required to build the small Kahlua test host."
}

if (-not $BuildDir) {
    $BuildDir = Join-Path $repo ".tmp-lua-test\classes"
}
New-Item -ItemType Directory -Force -Path $BuildDir | Out-Null

$runner = Join-Path $here "PzLuaRunner.java"
$spec = if ([System.IO.Path]::IsPathRooted($Spec)) { $Spec } else { Join-Path $here $Spec }
if (-not (Test-Path $spec)) {
    throw "Spec not found: $spec"
}
$luaRoot = Join-Path $repo "Contents\mods\NizshiyIgstrel\42.23\media\lua"

& $javac.Source -d $BuildDir $runner
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

$cases = @(Select-String -Path $spec -Pattern "^(?:function cases\.([A-Za-z0-9_]+)\(|cases\.([A-Za-z0-9_]+)\s*=)" | ForEach-Object {
    $match = $_.Matches[0]
    if ($match.Groups[1].Success) { $match.Groups[1].Value } else { $match.Groups[2].Value }
})
if ($cases.Count -eq 0) {
    throw "No test cases found in $spec"
}

$previousLocation = Get-Location
Set-Location -LiteralPath $PzDir
try {
    & $java -cp $BuildDir PzLuaRunner $jar $luaRoot $spec @cases
    $exitCode = $LASTEXITCODE
}
finally {
    Set-Location $previousLocation
}
exit $exitCode
