param([ValidateSet(1,10,40,60,100)][int]$Treatments = 1)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$web = Join-Path $root 'src/MetricBreak.Web'
if (Get-NetTCPConnection -LocalPort 5169,5273 -State Listen -ErrorAction SilentlyContinue) {
    throw 'Benchmark ports 5169/5273 must be free. No existing process will be stopped.'
}
$results = Join-Path $root ('artifacts/benchmarks/' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $results | Out-Null
$oldCount = $env:METRICBREAK_BENCH_TREATMENTS
$job = $null
Push-Location $web
try {
    dotnet build ../MetricBreak.Api
    if ($LASTEXITCODE -ne 0) { throw 'API build failed' }
    $env:METRICBREAK_BENCH_TREATMENTS = "$Treatments"
    $job = Start-Job -ArgumentList (Join-Path $results 'backend-memory.csv') -ScriptBlock {
        param($file)
        'utc,pid,workingSetBytes,privateBytes' | Set-Content $file
        while ($true) {
            $listeners = Get-NetTCPConnection -LocalPort 5169 -State Listen -ErrorAction SilentlyContinue
            foreach ($id in @($listeners.OwningProcess | Sort-Object -Unique)) {
                if ($id) {
                    $p = Get-Process -Id $id -ErrorAction SilentlyContinue
                    if ($p) { '{0},{1},{2},{3}' -f [DateTime]::UtcNow.ToString('o'),$p.Id,$p.WorkingSet64,$p.PrivateMemorySize64 | Add-Content $file }
                }
            }
            Start-Sleep -Milliseconds 500
        }
    }
    npx playwright test --config playwright.commercial.config.ts --workers=1
    $exitCode = $LASTEXITCODE
    if (Test-Path 'test-results/commercial') { Copy-Item 'test-results/commercial' $results -Recurse }
    Write-Host "Results: $results"
    if ($exitCode -ne 0) { throw "Benchmark failed ($exitCode). Inspect results." }
} finally {
    if ($job) { Stop-Job $job; Remove-Job $job -Force }
    $env:METRICBREAK_BENCH_TREATMENTS = $oldCount
    Pop-Location
}
