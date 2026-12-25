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
    [ValidateRange(1, 65535)]
    [int] $Port = 5069
)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "MetricBreak-Startup.ps1")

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
        [int] $Port,
        [string] $Version
    )

    Set-Content -LiteralPath (Join-Path $PublishDir "MetricBreak.version") -Value $Version -Encoding Ascii
    Copy-Item (Join-Path $PSScriptRoot "MetricBreak-Startup.ps1") $PublishDir -Force
    Copy-Item (Join-Path $PSScriptRoot "Start-MetricBreak.ps1") $PublishDir -Force
    $launcher = @"
@echo off
setlocal
cd /d "%~dp0"
set "METRICBREAK_PACKAGE_PORT=$Port"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-MetricBreak.ps1" %*
set "LAUNCH_EXIT_CODE=%ERRORLEVEL%"
if not "%LAUNCH_EXIT_CODE%"=="0" if "%~1"=="" pause
exit /b %LAUNCH_EXIT_CODE%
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
    Assert-PackageNotRunning -PublishDir $PublishDir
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
$mutex = $null
$process = $null
try {
    $mutex = Enter-PackageLaunch -PublishDir $publishDir
    $workspaceIdentity = Get-WorkspaceIdentity
    if (-not ($BuildOnly -or $ReleaseArchive)) {
        # Check before a rebuild can remove the active package or its executable.
        if (Use-ExistingMetricBreak -Port $Port -Version $version -WorkspaceIdentity $workspaceIdentity -NoBrowser:$NoBrowser) {
            return
        }
        Assert-WorkspaceAvailable
    }
    if (-not $SkipBuild) {
        Assert-PackageNotRunning -PublishDir $publishDir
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
        Write-PackageLauncher -PublishDir $publishDir -Port $Port -Version $version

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
            $sha256 = [Security.Cryptography.SHA256]::Create()
            try {
                $stream = [IO.File]::OpenRead($archivePath)
                try {
                    $hashBytes = $sha256.ComputeHash($stream)
                }
                finally { $stream.Dispose() }
                $hash = [BitConverter]::ToString($hashBytes).Replace("-", "").ToLowerInvariant()
            }
            finally { $sha256.Dispose() }
            Set-Content -Path (Join-Path $releaseDir "SHA256SUMS.txt") -Value "$hash  $archiveName" -Encoding ASCII
            Write-Host "Release ready: $archivePath"
            return
        }
    }

    if ($BuildOnly) {
        Write-Host "Package ready: $publishDir"
        return
    }

    $process = Start-MetricBreakServer -PublishDir $publishDir -Port $Port -Version $version -WorkspaceIdentity $workspaceIdentity -NoBrowser:$NoBrowser
}
finally {
    if ($mutex) { Exit-PackageLaunch $mutex }
    $env:METRICBREAK_BUILD_ID = $previousBuildId
}

# Only wait for and stop a child this invocation actually launched. Reusing an
# existing instance returns immediately, leaving its original owner untouched.
if ($process) {
    try { Wait-Process -Id $process.Id }
    finally {
        if (-not $process.HasExited) {
            Stop-Process -InputObject $process -Force
        }
    }
}
