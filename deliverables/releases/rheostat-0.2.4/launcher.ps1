param(
    [int]$Port = 4173,
    [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($PSScriptRoot)
$listener = [System.Net.HttpListener]::new()
$prefix = $null

for ($candidate = $Port; $candidate -lt ($Port + 20); $candidate++) {
    $attempt = "http://127.0.0.1:$candidate/"
    $listener.Prefixes.Clear()
    $listener.Prefixes.Add($attempt)
    try {
        $listener.Start()
        $prefix = $attempt
        break
    } catch {
        if ($listener.IsListening) { $listener.Stop() }
    }
}

if (-not $prefix) {
    throw 'No local port was available for the classroom player.'
}

$mime = @{
    '.html' = 'text/html; charset=utf-8'
    '.js' = 'text/javascript; charset=utf-8'
    '.css' = 'text/css; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'
    '.glb' = 'model/gltf-binary'
    '.gltf' = 'model/gltf+json'
    '.png' = 'image/png'
    '.jpg' = 'image/jpeg'
    '.jpeg' = 'image/jpeg'
    '.svg' = 'image/svg+xml'
    '.webp' = 'image/webp'
    '.woff2' = 'font/woff2'
    '.wasm' = 'application/wasm'
}

try {
    if (-not $NoBrowser) {
        Start-Process -FilePath $prefix
    }
    Write-Host ''
    Write-Host 'PhysicsVizLab 离线课堂演示已启动' -ForegroundColor Green
    Write-Host "地址: $prefix" -ForegroundColor Cyan
    Write-Host '请保持本窗口开启；关闭本窗口即停止本地课堂服务。'
    Write-Host ''

    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $requestPath = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath).TrimStart('/')
        if ([string]::IsNullOrWhiteSpace($requestPath)) { $requestPath = 'index.html' }
        $candidatePath = [IO.Path]::GetFullPath((Join-Path $root $requestPath))
        $insideRoot = $candidatePath.Equals($root, [StringComparison]::OrdinalIgnoreCase) -or
            $candidatePath.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)

        if (-not $insideRoot -or -not (Test-Path -LiteralPath $candidatePath -PathType Leaf)) {
            $candidatePath = Join-Path $root 'index.html'
            if (-not (Test-Path -LiteralPath $candidatePath -PathType Leaf)) {
                $context.Response.StatusCode = 404
                $context.Response.Close()
                continue
            }
        }

        $extension = [IO.Path]::GetExtension($candidatePath).ToLowerInvariant()
        $context.Response.ContentType = $mime[$extension]
        if (-not $context.Response.ContentType) {
            $context.Response.ContentType = 'application/octet-stream'
        }
        $bytes = [IO.File]::ReadAllBytes($candidatePath)
        $context.Response.ContentLength64 = $bytes.Length
        $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
        $context.Response.OutputStream.Close()
    }
} finally {
    $listener.Stop()
    $listener.Close()
}
