param(
    [string]$ZipPath,
    [int]$Port = 4190
)

$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Split-Path -Parent (Split-Path -Parent $PSScriptRoot)))
$releaseRoot = Join-Path $repo 'deliverables\releases'
if (-not $ZipPath) {
    $ZipPath = Get-ChildItem -LiteralPath $releaseRoot -Filter '*.zip' |
        Sort-Object LastWriteTime -Descending |
        Select-Object -First 1 -ExpandProperty FullName
}
if (-not $ZipPath) { throw 'No offline release ZIP was found.' }

$zip = [IO.Path]::GetFullPath($ZipPath)
if (-not $zip.StartsWith($releaseRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw "ZIP must be inside $releaseRoot"
}
$version = [IO.Path]::GetFileNameWithoutExtension($zip).Replace('rheostat-', '')
$qaRoot = Join-Path $repo 'deliverables\qa'
$extractDir = Join-Path $qaRoot ("rheostat-$version-extracted")

# Self-cleaning extraction (2026-11-07): this script used to throw when the
# directory already existed, so every acceptance run left a permanent copy
# behind — 24 stale trees (~32 MB) with zero unique content, since each one is
# reproducible from its ZIP. Re-extract fresh every run and delete afterwards.
# The guard below keeps the recursive delete inside deliverables\qa.
$qaRootFull = [IO.Path]::GetFullPath($qaRoot)
$extractFull = [IO.Path]::GetFullPath($extractDir)
if (-not $extractFull.StartsWith($qaRootFull + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw "Refusing to clean a path outside the QA root: $extractFull"
}
New-Item -ItemType Directory -Force -Path $qaRootFull | Out-Null
if (Test-Path -LiteralPath $extractFull) {
    Remove-Item -LiteralPath $extractFull -Recurse -Force
}
Expand-Archive -LiteralPath $zip -DestinationPath $extractFull

$launcher = Get-ChildItem -LiteralPath $extractDir -Filter 'launcher.ps1' -Recurse -File |
    Select-Object -First 1 -ExpandProperty FullName
if (-not $launcher) { throw 'launcher.ps1 was not found in the extracted release.' }

$process = Start-Process -FilePath (Get-Command pwsh).Source -ArgumentList @(
    '-NoProfile', '-File', $launcher, '-Port', $Port, '-NoBrowser'
) -WindowStyle Hidden -PassThru
$startedAt = Get-Date
try {
    $ready = $false
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        try {
            $response = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/" -TimeoutSec 1
            if ($response.StatusCode -eq 200) { $ready = $true; break }
        } catch {
            Start-Sleep -Milliseconds 250
        }
    }
    if (-not $ready) { throw 'Extracted offline launcher did not become ready.' }

    Push-Location $repo
    try {
        node tools/acceptance/check-offline-package.mjs "http://127.0.0.1:$Port/"
        if ($LASTEXITCODE -ne 0) { throw "Offline package acceptance failed: $LASTEXITCODE" }

        # Optional preview smoke: convenience controls, deterministic clock and
        # parameterisation checks. These are not core animation-production gates.
        node tools/acceptance/check-offline-controls.mjs "http://127.0.0.1:$Port/"
        if ($LASTEXITCODE -ne 0) { throw "Optional preview-control check failed: $LASTEXITCODE" }
    } finally {
        Pop-Location
    }
} finally {
    if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force }
    # Extraction is a scratch space: keep it only when KEEP_EXTRACTION=1 is set
    # for manual inspection. Everything the run produces lives in evidence/T08.
    if ($env:KEEP_EXTRACTION -ne '1' -and (Test-Path -LiteralPath $extractFull)) {
        Remove-Item -LiteralPath $extractFull -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$evidence = Join-Path $repo 'evidence\T08\offline-package-report.md'
@(
    '# T08 extracted offline package acceptance',
    '',
    "- ZIP: $zip",
    "- ZIP SHA256: $((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant())",
    "- Extracted: $extractDir (scratch; removed after the run unless KEEP_EXTRACTION=1)",
    "- Browser: installed Microsoft Edge via Playwright",
    "- Network: external requests blocked and asserted empty",
    "- Render: real GLB loaded, WebGL2 backend, sampled non-empty pixels",
    "- Optional preview controls: full screen, three-line watermark, keyboard transport, teaching-clock rebuild, Joule I/R parameterisation, contact sync, four panels + challenge — all PASS",
    "- Screenshot: evidence/T08/offline-package.png",
    "- Motor screenshot: evidence/T08/offline-package-motor.png",
    "- Joule screenshot: evidence/T08/offline-package-joule.png",
    "- Classroom controls: evidence/T08/offline-controls.json",
    "- Controls screenshots: evidence/T08/offline-controls.png, evidence/T08/offline-fullscreen.png",
    "- Started: $($startedAt.ToString('o'))",
    "- Status: OPTIONAL_PREVIEW_VERIFIED (not a core animation gate)"
) | Set-Content -LiteralPath $evidence -Encoding utf8
