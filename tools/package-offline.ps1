param(
    # Empty means "read the version from package.json". The old hard-coded
    # default of 0.2.0 silently mismatched the app version and hit the
    # "release directory already exists" guard on the first re-run.
    [string]$Version = ''
)

$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))

if ([string]::IsNullOrWhiteSpace($Version)) {
    $packageJsonPath = Join-Path $repo 'package.json'
    $Version = (Get-Content -LiteralPath $packageJsonPath -Raw | ConvertFrom-Json).version
    if ([string]::IsNullOrWhiteSpace($Version)) {
        throw "Could not read version from $packageJsonPath"
    }
}

$releaseRoot = Join-Path $repo 'deliverables\releases'
$releaseDir = Join-Path $releaseRoot ("rheostat-$Version")
$zipPath = "$releaseDir.zip"

if (Test-Path -LiteralPath $releaseDir) {
    throw "Release directory already exists: $releaseDir. Bump the version or archive it before rebuilding."
}
if (Test-Path -LiteralPath $zipPath) {
    throw "Release archive already exists: $zipPath. Bump the version or archive it before rebuilding."
}

Push-Location $repo
try {
    corepack pnpm build
    if ($LASTEXITCODE -ne 0) { throw "pnpm build failed with exit code $LASTEXITCODE" }
} finally {
    Pop-Location
}

New-Item -ItemType Directory -Force -Path $releaseDir | Out-Null
Copy-Item -Path (Join-Path $repo 'dist\*') -Destination $releaseDir -Recurse -Force
Copy-Item -LiteralPath (Join-Path $repo 'packaging\launcher.ps1') -Destination $releaseDir
Copy-Item -LiteralPath (Join-Path $repo 'packaging\启动课堂演示.cmd') -Destination $releaseDir
Copy-Item -LiteralPath (Join-Path $repo 'THIRD_PARTY_NOTICES.md') -Destination $releaseDir
Copy-Item -LiteralPath (Join-Path $repo 'CHANGELOG.md') -Destination $releaseDir

$readme = @(
    '# PhysicsVizLab 物理可视化课堂包',
    '',
    '1. 双击“启动课堂演示.cmd”。',
    '2. 默认浏览器会打开本机离线播放器。',
    '3. 课堂演示期间保持启动窗口开启；关闭窗口即停止服务。',
    '4. 本包不依赖 CDN、Node.js 或互联网。',
    '',
    '场景：滑动变阻器、焦耳热、直流电动机。',
    '说明：变阻器模型为教学参数化装置，不是特定摄影实物的计量级复刻。'
)
Set-Content -LiteralPath (Join-Path $releaseDir '使用说明.txt') -Value $readme -Encoding utf8

$files = Get-ChildItem -LiteralPath $releaseDir -Recurse -File |
    Where-Object Name -ne 'release-manifest.json' |
    Sort-Object FullName
$entries = foreach ($file in $files) {
    [pscustomobject]@{
        file = $file.FullName.Substring($releaseDir.Length + 1).Replace('\', '/')
        bytes = $file.Length
        sha256 = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    }
}
$manifest = [pscustomobject]@{
    product = 'PhysicsVizLab'
    scenes = @('electricity.rheostat', 'electricity.joule-heating', 'electricity.dc-motor')
    version = $Version
    createdAt = (Get-Date).ToUniversalTime().ToString('o')
    entrypoint = '启动课堂演示.cmd'
    files = @($entries)
}
$manifest | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath (Join-Path $releaseDir 'release-manifest.json') -Encoding utf8
Compress-Archive -LiteralPath $releaseDir -DestinationPath $zipPath -CompressionLevel Optimal

$zipHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath "$zipPath.sha256" -Value "$zipHash  $([IO.Path]::GetFileName($zipPath))" -Encoding ascii
Write-Host "RELEASE_DIR=$releaseDir"
Write-Host "RELEASE_ZIP=$zipPath"
Write-Host "RELEASE_SHA256=$zipHash"
