# One-step local launch for MetricBreak on Windows.
# Builds a self-contained package, serves the web UI from the API, and
# starts it on http://127.0.0.1:<port>/. The running package does not call
# external services. After the first build, artifacts\metricbreak-windows\Launch.cmd
# starts that same package with no SDK, Node, or network access.

param(
    [switch] $SkipBuild,
    [switch] $BuildOnly,
    [switch] $ReleaseArchive,
    [switch] $NoBrowser,
    [int] $Port = 5069
)

$ErrorActionPreference = "Stop"

function Get-RepoRoot {
    return (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
}

function Get-WindowsRid {
    if (-not [Environment]::Is64BitOperatingSystem) {
        throw "The MetricBreak Windows package requires 64-bit Windows."
    }

    if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") {
        return "win-arm64"
    }

    return "win-x64"
}

function Stop-PackagedServer {
    param([string] $PublishDir)

    $running = Get-Process -Name "MetricBreak.Api" -ErrorAction SilentlyContinue
    foreach ($process in $running) {
        $path = $null
        try {
            $path = $process.Path
        }
        catch {
            continue
        }

        if ($path -and $path.StartsWith($PublishDir, [System.StringComparison]::OrdinalIgnoreCase)) {
            Stop-Process -Id $process.Id -Force
            $process.WaitForExit(5000) | Out-Null
        }
    }
}

function Assert-PortIsFree {
    param([int] $Port)

    $listener = netstat -ano -p tcp | Select-String -Pattern ":$Port\s+\S+\s+LISTENING"
    if ($listener) {
        throw "Port $Port is already in use. Stop the other process or pass -Port."
    }
}

function Assert-NoExternalFontRequests {
    param([string] $Directory)

    $files = Get-ChildItem -Path $Directory -Recurse -File -Include *.html, *.css, *.js
    foreach ($file in $files) {
        $text = [System.IO.File]::ReadAllText($file.FullName)
        if ($text -match "fonts\.googleapis\.com|fonts\.gstatic\.com") {
            throw "The web build still requests Google Fonts: $($file.FullName)"
        }
    }
}

function Write-PackageLauncher {
    param(
        [string] $PublishDir,
        [int] $Port
    )

    $launcher = @"
@echo off
setlocal
cd /d "%~dp0"
set ASPNETCORE_ENVIRONMENT=Production
set ASPNETCORE_URLS=http://127.0.0.1:$Port
start "MetricBreak" /MIN "%~dp0MetricBreak.Api.exe"
set TRIES=0
:wait
set /a TRIES+=1
curl.exe -fsS -o NUL --max-time 2 http://127.0.0.1:$Port/ >nul 2>&1
if not errorlevel 1 goto ready
if %TRIES% GEQ 40 goto failed
timeout /t 1 /nobreak >nul
goto wait
:ready
start "" "http://127.0.0.1:$Port/"
echo MetricBreak is running at http://127.0.0.1:$Port/
echo Close the minimized MetricBreak window to stop it.
exit /b 0
:failed
echo MetricBreak did not respond on http://127.0.0.1:$Port/
exit /b 1
"@
    $launcher = ($launcher -replace "`r`n", "`n") -replace "`n", "`r`n"
    $path = Join-Path $PublishDir "Launch.cmd"
    $encoding = New-Object System.Text.UTF8Encoding $false
    [System.IO.File]::WriteAllText($path, $launcher, $encoding)
}

function Build-Package {
    param(
        [string] $RepoRoot,
        [string] $PublishDir,
        [string] $Rid
    )

    $webDir = Join-Path $RepoRoot "src\MetricBreak.Web"
    $apiProject = Join-Path $RepoRoot "src\MetricBreak.Api\MetricBreak.Api.csproj"

    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        throw "Node.js is required to build the web UI."
    }

    if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
        throw "The .NET SDK is required to build the Windows package."
    }

    Write-Host "Building the web UI..."
    Push-Location $webDir
    try {
        if (-not (Test-Path (Join-Path $webDir "node_modules"))) {
            & npm.cmd ci
            if ($LASTEXITCODE -ne 0) {
                throw "npm ci failed."
            }
        }

        & npm.cmd run build
        if ($LASTEXITCODE -ne 0) {
            throw "npm run build failed."
        }
    }
    finally {
        Pop-Location
    }

    $distDir = Join-Path $webDir "dist"
    Assert-NoExternalFontRequests -Directory $distDir

    Write-Host "Publishing the self-contained API ($Rid)..."
    Stop-PackagedServer -PublishDir $PublishDir
    if (Test-Path $PublishDir) {
        Remove-Item -Path $PublishDir -Recurse -Force
    }

    dotnet publish $apiProject `
        -c Release `
        -r $Rid `
        --self-contained true `
        -o $PublishDir `
        -p:SatelliteResourceLanguages=en
    if ($LASTEXITCODE -ne 0) {
        throw "dotnet publish failed."
    }

    Copy-Item -Path (Join-Path $RepoRoot "LICENSE") -Destination $PublishDir -Force
    Copy-Item -Path (Join-Path $RepoRoot "docs\THIRD_PARTY_NOTICES.md") -Destination $PublishDir -Force

    $wwwroot = Join-Path $PublishDir "wwwroot"
    New-Item -ItemType Directory -Force -Path $wwwroot | Out-Null
    Copy-Item -Path (Join-Path $distDir "*") -Destination $wwwroot -Recurse -Force
    Assert-NoExternalFontRequests -Directory $wwwroot
}

function Start-PackagedServer {
    param(
        [string] $PublishDir,
        [int] $Port,
        [switch] $NoBrowser
    )

    $exe = Join-Path $PublishDir "MetricBreak.Api.exe"
    if (-not (Test-Path $exe)) {
        throw "Package not found at $exe. Run Launch-MetricBreak.cmd without -SkipBuild."
    }

    Assert-PortIsFree -Port $Port

    $env:ASPNETCORE_ENVIRONMENT = "Production"
    $env:ASPNETCORE_URLS = "http://127.0.0.1:$Port"

    $process = Start-Process `
        -FilePath $exe `
        -WorkingDirectory $PublishDir `
        -PassThru `
        -NoNewWindow

    $deadline = (Get-Date).AddSeconds(40)
    $ready = $false
    while ((Get-Date) -lt $deadline) {
        if ($process.HasExited) {
            throw "MetricBreak exited with code $($process.ExitCode) before it accepted connections."
        }

        try {
            $response = Invoke-WebRequest `
                -Uri "http://127.0.0.1:$Port/" `
                -UseBasicParsing `
                -TimeoutSec 2
            if ($response.StatusCode -eq 200 -and $response.Content -match "MetricBreak") {
                $ready = $true
                break
            }
        }
        catch {
            Start-Sleep -Milliseconds 300
        }
    }

    if (-not $ready) {
        if (-not $process.HasExited) {
            Stop-Process -Id $process.Id -Force
        }

        throw "MetricBreak did not respond on http://127.0.0.1:$Port/."
    }

    $url = "http://127.0.0.1:$Port/"
    Write-Host "MetricBreak is running at $url"
    Write-Host "Stop it with Ctrl+C."

    if (-not $NoBrowser) {
        Start-Process $url
    }

    try {
        Wait-Process -Id $process.Id
    }
    finally {
        if (-not $process.HasExited) {
            Stop-Process -Id $process.Id -Force
        }
    }
}

$repoRoot = Get-RepoRoot
$version = (Get-Content (Join-Path $repoRoot "src\MetricBreak.Web\package.json") -Raw | ConvertFrom-Json).version
$rid = Get-WindowsRid
$publishDir = Join-Path $repoRoot "artifacts\metricbreak-windows"
if ($ReleaseArchive) {
    if ($SkipBuild) { throw "-ReleaseArchive cannot be combined with -SkipBuild." }
    $releaseDir = Join-Path $repoRoot "artifacts\releases\$version"
    $publishDir = Join-Path $releaseDir "MetricBreak-$version-$rid"
}

$previousBuildId = $env:METRICBREAK_BUILD_ID
try {
    if (-not $SkipBuild) {
        if (-not $env:METRICBREAK_BUILD_ID) {
            Push-Location $repoRoot
            try {
                $env:METRICBREAK_BUILD_ID = (& git rev-parse HEAD).Trim()
                if ($LASTEXITCODE -ne 0) { throw "Cannot determine the build revision. Set METRICBREAK_BUILD_ID explicitly." }
                $changes = & git status --porcelain
                if ($LASTEXITCODE -ne 0) { throw "Cannot determine whether the build revision has uncommitted changes." }
                if ($changes) { $env:METRICBREAK_BUILD_ID += "-dirty" }
            }
            finally { Pop-Location }
        }
        if ($ReleaseArchive -and $env:METRICBREAK_BUILD_ID -eq "local") {
            throw "Release archives require an identifiable METRICBREAK_BUILD_ID, not 'local'."
        }
        Build-Package -RepoRoot $repoRoot -PublishDir $publishDir -Rid $rid
        Write-PackageLauncher -PublishDir $publishDir -Port $Port

        if ($ReleaseArchive) {
            $notes = Get-Content (Join-Path $repoRoot "RELEASE-NOTES.md") -Raw
            if (-not $notes.StartsWith("# MetricBreak v$version`n") -and -not $notes.StartsWith("# MetricBreak v$version`r`n")) {
                throw "Update RELEASE-NOTES.md to match product version $version."
            }
            $notes += "`n## Build`n`nVersion: $version`nBuild: $env:METRICBREAK_BUILD_ID`nRuntime: $rid`n"
            $notesPath = Join-Path $releaseDir "RELEASE-NOTES.md"
            Set-Content -Path $notesPath -Value $notes -Encoding UTF8
            Copy-Item $notesPath $publishDir -Force
            $archiveName = "MetricBreak-$version-$rid.zip"
            $archivePath = Join-Path $releaseDir $archiveName
            Compress-Archive -Path (Join-Path $publishDir "*") -DestinationPath $archivePath -Force
            $hash = (Get-FileHash $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
            Set-Content -Path (Join-Path $releaseDir "SHA256SUMS.txt") -Value "$hash  $archiveName" -Encoding ASCII
            Write-Host "Release ready: $archivePath"
            return
        }
    }

    if ($BuildOnly) {
        Write-Host "Package ready: $publishDir"
        return
    }

    Start-PackagedServer -PublishDir $publishDir -Port $Port -NoBrowser:$NoBrowser
}
finally {
    $env:METRICBREAK_BUILD_ID = $previousBuildId
}
