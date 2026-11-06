# Build the editable Blender source and runtime GLB.
# The portable .tools copy is preferred; an installed Blender on PATH is fallback.
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$portable = Join-Path $repo '.tools\blender\4.5.9\blender-4.5.9-windows-x64\blender.exe'
$command = Get-Command blender -ErrorAction SilentlyContinue
if (Test-Path -LiteralPath $portable) {
    $blenderPath = $portable
} elseif ($command) {
    $blenderPath = $command.Source
} else {
    throw 'Blender was not found. Run tools/blender/precheck.ps1 for the environment report.'
}

Push-Location $repo
try {
    & $blenderPath -b --python (Join-Path $PSScriptRoot 'build_rheostat.py')
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}
