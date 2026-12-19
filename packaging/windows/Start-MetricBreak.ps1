# Copied into the offline Windows package alongside the shared startup helper.
param(
    [switch] $NoBrowser,
    [ValidateRange(1, 65535)]
    [int] $Port = $(if ($env:METRICBREAK_PACKAGE_PORT) { [int] $env:METRICBREAK_PACKAGE_PORT } else { 5069 })
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'MetricBreak-Startup.ps1')
$mutex = $null
try {
    $mutex = Enter-PackageLaunch -PublishDir $PSScriptRoot
    $version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot "MetricBreak.version") -Raw).Trim()
    if ([string]::IsNullOrWhiteSpace($version)) { throw 'MetricBreak product version is missing.' }
    $null = Start-MetricBreakServer -PublishDir $PSScriptRoot -Port $Port -Version $version -WorkspaceIdentity (Get-WorkspaceIdentity) -NoBrowser:$NoBrowser -Detached
}
catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
finally {
    if ($mutex) { Exit-PackageLaunch $mutex }
}
