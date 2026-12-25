# Windows package smoke test. Build with Launch-MetricBreak.cmd -BuildOnly first.
# Uses only temporary data and available loopback ports; never stops user sessions.
param([Parameter(Mandatory=$true)][string] $PackageDir)
$ErrorActionPreference = 'Stop'
$PackageDir = (Resolve-Path $PackageDir).Path
$launch = Join-Path $PackageDir 'Launch.cmd'
$exe = Join-Path $PackageDir 'MetricBreak.Api.exe'
. (Join-Path $PackageDir 'MetricBreak-Startup.ps1')
$previousData = $env:METRICBREAK_DATA_DIR
$previousProjects = $env:METRICBREAK_WORKSPACE_DIR
$previousUrls = $env:ASPNETCORE_URLS
$previousEnvironment = $env:ASPNETCORE_ENVIRONMENT
$temp = Join-Path ([IO.Path]::GetTempPath()) ('metricbreak-startup-' + [Guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $temp
$env:METRICBREAK_DATA_DIR = Join-Path $temp 'data'
$env:METRICBREAK_WORKSPACE_DIR = Join-Path $temp 'projects'
$ownedProcesses = @()
$fakeHttpJob = $null

function Assert-True([bool] $Value, [string] $Message) {
    if (-not $Value) { throw $Message }
}

function Get-FreePort {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    try {
        $listener.Start()
        return $listener.LocalEndpoint.Port
    }
    finally { $listener.Stop() }
}

function Invoke-Launch([int] $Port) {
    & $launch -NoBrowser -Port $Port | Out-Host
    return $LASTEXITCODE
}

function Get-About([int] $Port) {
    $json = & curl.exe --noproxy '*' --max-time 5 -fsS "http://127.0.0.1:$Port/api/about"
    Assert-True ($LASTEXITCODE -eq 0) "Port $Port did not return /api/about."
    return ($json | ConvertFrom-Json)
}

function Get-OwnedBackend([int] $Port) {
    $about = Get-About $Port
    Assert-True ($about.productName -eq 'MetricBreak' -and $about.bundledUi) 'Not a bundled MetricBreak API.'
    # Confirm the reported workspace before registering the process for cleanup.
    Assert-True ($about.workspaceIdentity -ceq (Get-WorkspaceIdentity)) 'Wrong smoke-test workspace!'
    $owner = Get-Process -Id $about.processId
    Assert-True ($owner.ProcessName -eq 'MetricBreak.Api' -and $owner.Path -eq $exe) 'Wrong smoke-test process!'
    return $owner
}

try {
    $port = Get-FreePort
    Assert-True ((Invoke-Launch $port) -eq 0) 'First packaged launch failed.'
    $first = Get-OwnedBackend $port
    $ownedProcesses += $first

    # Create a live replay session and confirm a repeat launch keeps it.
    $csv = Join-Path $temp 'sample.csv'
    Set-Content $csv -Encoding Ascii -Value @(
        'Timestamp,Pressure,Rate',
        '2026-11-08T10:00:00Z,8500,40',
        '2026-11-08T10:00:01Z,8700,42'
    )
    $session = (& curl.exe --noproxy '*' --max-time 10 -fsS -F "file=@$csv;type=text/csv" "http://127.0.0.1:$port/api/sessions" | ConvertFrom-Json)
    Assert-True ([bool] $session.sessionId) 'Cannot create replay session.'
    Assert-True ((Invoke-Launch $port) -eq 0) 'Repeat launch failed.'
    Assert-True ((Get-About $port).processId -eq $first.Id) 'Repeat launch replaced the server.'
    & curl.exe --noproxy '*' --max-time 5 -fsS "http://127.0.0.1:$port/api/sessions/$($session.sessionId)" | Out-Null
    Assert-True ($LASTEXITCODE -eq 0) 'Repeat launch lost the replay session.'

    # Direct backend launch on another port must not bypass workspace ownership.
    $secondPort = Get-FreePort
    $env:ASPNETCORE_URLS = "http://127.0.0.1:$secondPort"
    $env:ASPNETCORE_ENVIRONMENT = 'Production'
    $rejected = Start-Process -FilePath $exe -WorkingDirectory $PackageDir -PassThru -NoNewWindow
    $ownedProcesses += $rejected
    Assert-True ($rejected.WaitForExit(15000)) 'Second backend did not exit.'
    Assert-True ($rejected.ExitCode -ne 0) 'Second backend acquired the same workspace.'
    Assert-True ((Get-About $port).processId -eq $first.Id) 'Workspace rejection disturbed existing instance.'

    # Non-HTTP port owner stays alive and is never treated as MetricBreak.
    $blocker = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    try {
        $blocker.Start()
        $blockedPort = $blocker.LocalEndpoint.Port
        Assert-True ((Invoke-Launch $blockedPort) -ne 0) 'Port conflict incorrectly succeeded.'
        Assert-True ($blocker.Server.IsBound) 'Port owner was disturbed.'
    }
    finally { $blocker.Stop() }

    # A different process must not be accepted merely because its HTTP response
    # copies a real MetricBreak /api/about payload (including the real PID).
    $readyFile = Join-Path $temp 'fake-http-port.txt'
    $copiedAbout = Get-About $port | ConvertTo-Json -Compress
    $fakeHttpJob = Start-Job -ArgumentList $readyFile, $copiedAbout -ScriptBlock {
        param($ReadyFile, $Json)
        $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
        try {
            $listener.Start()
            [IO.File]::WriteAllText("$ReadyFile.tmp", [string] $listener.LocalEndpoint.Port)
            [IO.File]::Move("$ReadyFile.tmp", $ReadyFile)
            $body = [Text.Encoding]::UTF8.GetBytes($Json)
            $headers = [Text.Encoding]::ASCII.GetBytes(
                "HTTP/1.1 200 OK`r`nContent-Type: application/json`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n")
            while ($true) {
                $connection = $listener.AcceptTcpClient()
                try {
                    $stream = $connection.GetStream()
                    $stream.ReadTimeout = 3000
                    $reader = [IO.StreamReader]::new($stream)
                    while ($line = $reader.ReadLine()) {}
                    $stream.Write($headers, 0, $headers.Length)
                    $stream.Write($body, 0, $body.Length)
                    $stream.Flush()
                }
                catch {}
                finally { $connection.Dispose() }
            }
        }
        finally { $listener.Stop() }
    }
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while (-not (Test-Path $readyFile) -and [DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 100
    }
    Assert-True (Test-Path $readyFile) 'Fake HTTP listener did not become ready.'
    $fakePort = [int] ([IO.File]::ReadAllText($readyFile))
    $fakeAbout = Get-About $fakePort
    Assert-True ($fakeAbout.productName -ceq 'MetricBreak' -and $fakeAbout.processId -eq $first.Id) 'Fake service did not return copied identity.'
    $status = Get-ServerStatus -Port $fakePort -Version $fakeAbout.version -WorkspaceIdentity (Get-WorkspaceIdentity)
    Assert-True ($status.State -eq 'Incompatible') 'Listener PID verification failed.'
    Assert-True ((Invoke-Launch $fakePort) -ne 0) 'Unrelated HTTP service was incorrectly reused.'
    Assert-True ($fakeHttpJob.State -eq 'Running') 'Unrelated HTTP service was stopped.'
    Stop-Job $fakeHttpJob
    Remove-Job $fakeHttpJob
    $fakeHttpJob = $null

    # A genuinely separate local data and project root can use another port.
    $firstRoot = $env:METRICBREAK_DATA_DIR
    $env:METRICBREAK_DATA_DIR = Join-Path $temp 'independent-data'
    $env:METRICBREAK_WORKSPACE_DIR = Join-Path $temp 'independent-projects'
    Assert-True ((Invoke-Launch $secondPort) -eq 0) 'Independent workspace failed.'
    $independent = Get-OwnedBackend $secondPort
    $ownedProcesses += $independent
    Assert-True ($independent.Id -ne $first.Id) 'Independent workspace reused wrong process.'
    $env:METRICBREAK_DATA_DIR = $firstRoot
    $env:METRICBREAK_WORKSPACE_DIR = Join-Path $temp 'projects'

    # Crash recovery: a leftover lock file is not an active ownership lease.
    Stop-Process -InputObject $first -Force
    Assert-True ($first.WaitForExit(10000)) 'Could not terminate test backend.'
    # Two simultaneous offline launches must serialize and reuse a single
    # replacement after the crash. Both launchers should exit successfully.
    $launchScript = Join-Path $PackageDir 'Start-MetricBreak.ps1'
    $parallelLaunchers = @(1..2 | ForEach-Object {
        Start-Process -FilePath 'powershell.exe' -PassThru -NoNewWindow -ArgumentList @(
            '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
            ('"' + $launchScript + '"'), '-NoBrowser', '-Port', $port
        )
    })
    $ownedProcesses += $parallelLaunchers
    foreach ($launcher in $parallelLaunchers) {
        Assert-True ($launcher.WaitForExit(90000)) 'Simultaneous launch timed out.'
    }
    $replacement = Get-OwnedBackend $port
    $ownedProcesses += $replacement
    foreach ($launcher in $parallelLaunchers) {
        $launcher.Refresh()
        Assert-True $launcher.HasExited 'Simultaneous launch did not exit.'
    }
    Assert-True ($replacement.Id -ne $first.Id) 'Restart did not create a new process.'
    Assert-True ((Invoke-Launch $port) -eq 0) 'Post-crash repeat launch failed.'
    Assert-True ((Get-About $port).processId -eq $replacement.Id) 'Post-crash repeat replaced the server.'

    Write-Host 'Packaged startup smoke test passed.'
}
finally {
    if ($fakeHttpJob) {
        Stop-Job $fakeHttpJob -ErrorAction SilentlyContinue
        Remove-Job $fakeHttpJob -Force -ErrorAction SilentlyContinue
    }
    foreach ($process in $ownedProcesses) {
        if (-not $process.HasExited) {
            Stop-Process -InputObject $process -Force -ErrorAction SilentlyContinue
            $process.WaitForExit(10000) | Out-Null
        }
    }
    $env:METRICBREAK_DATA_DIR = $previousData
    $env:METRICBREAK_WORKSPACE_DIR = $previousProjects
    $env:ASPNETCORE_URLS = $previousUrls
    $env:ASPNETCORE_ENVIRONMENT = $previousEnvironment
    Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue
}
