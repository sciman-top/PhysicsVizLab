# PhysicsVizLab T02 Blender 环境预检包装（Windows PowerShell，兼容 5.1/7.x）
# 用法: powershell -NoProfile -ExecutionPolicy Bypass -File tools\blender\precheck.ps1
# 结果写入 evidence\T02\blender-precheck.md；退出码 0=通过，1=失败/未找到 Blender
$ErrorActionPreference = 'Continue'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$evidenceDir = Join-Path $repo 'evidence\T02'
New-Item -ItemType Directory -Force -Path $evidenceDir | Out-Null
$glb = Join-Path $env:TEMP 'pvz-precheck-output.glb'
$report = Join-Path $evidenceDir 'blender-precheck.md'

# 定位 blender.exe：仓内便携版 → PATH → 常见安装目录
$blender = Get-Command blender -ErrorAction SilentlyContinue
$portable = Join-Path $repo '.tools\blender\4.5.9\blender-4.5.9-windows-x64\blender.exe'
if (Test-Path -LiteralPath $portable) {
    $blenderPath = $portable
} elseif (-not $blender) {
    $candidates = @(
        "$env:ProgramFiles\Blender Foundation\*\blender.exe",
        "${env:ProgramFiles(x86)}\Blender Foundation\*\blender.exe",
        "$env:LOCALAPPDATA\Programs\Blender Foundation\*\blender.exe"
    )
    $found = Get-Item $candidates -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
    if ($found) { $blenderPath = $found.FullName } else { $blenderPath = $null }
} else { $blenderPath = $blender.Source }

if (-not $blenderPath) {
    @"
# Blender 环境预检 — BLOCKED
- 日期: $(Get-Date -Format 'yyyy-MM-dd HH:mm')
- 结果: 未找到 blender.exe（PATH 与常见安装目录均无）
- 处置: 安装 Blender 4.5 LTS（https://www.blender.org/download/lts/）后重跑本脚本
- 退出码: 1
"@ | Out-File -FilePath $report -Encoding utf8
    Write-Host "BLOCKED: 未找到 Blender。请安装 4.5 LTS 后重跑。" -ForegroundColor Yellow
    exit 1
}

Write-Host "使用 Blender: $blenderPath"
& $blenderPath -b --python (Join-Path $PSScriptRoot 'precheck.py') -- $glb 2>&1 | Tee-Object -Variable output
$exitCode = $LASTEXITCODE

$status = if ($exitCode -eq 0) { 'PASS' } else { 'BLOCKED' }
@"
# Blender 环境预检 — $status
- 日期: $(Get-Date -Format 'yyyy-MM-dd HH:mm')
- Blender: $blenderPath
- 退出码: $exitCode
- 详情:
$(($output | Where-Object { -not [string]::IsNullOrWhiteSpace($_) } | ForEach-Object { "  > $_" }) -join "`n")
"@ | Out-File -FilePath $report -Encoding utf8
Write-Host "报告: $report"
exit $exitCode
