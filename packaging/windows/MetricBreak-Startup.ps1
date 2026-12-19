# Shared by the source launcher and the offline package. Windows PowerShell 5.1.
Add-Type -AssemblyName System.Net.Http

function Get-PathIdentity {
    param([string] $Path)
    $full = [IO.Path]::GetFullPath($Path)
    $root = [IO.Path]::GetPathRoot($full)
    if ($full.Length -gt $root.Length) { $full = $full.TrimEnd([char[]] @('\', '/')) }
    $sha = [Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [Text.Encoding]::UTF8.GetBytes($full.ToUpperInvariant())
        return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '')
    }
    finally { $sha.Dispose() }
}

function Get-LocalDataRoot {
    $root = $env:METRICBREAK_DATA_DIR
    if ([string]::IsNullOrWhiteSpace($root)) {
        $root = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'MetricBreak'
    }
    else {
        # Resolve relative overrides before the child changes working directory.
        $root = [IO.Path]::GetFullPath($root)
        $env:METRICBREAK_DATA_DIR = $root
    }
    return $root
}

function Get-WorkspaceIdentity {
    Get-PathIdentity (Get-LocalDataRoot)
}

function Assert-WorkspaceAvailable {
    $lockPath = Join-Path (Get-LocalDataRoot) '.metricbreak-host.lock'
    if (-not (Test-Path $lockPath -PathType Leaf)) { return }
    try {
        $handle = [IO.File]::Open($lockPath, [IO.FileMode]::Open, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None)
        $handle.Dispose()
    }
    catch [IO.IOException] {
        throw "MetricBreak's local data directory is in use by another backend or is unavailable. Save and close that instance before launching again. Changing the port does not change the data directory."
    }
    # Advisory preflight only; the backend acquires and holds the actual lease.
}

# Serialize starts and rebuilds of the same package. The API additionally owns
# the local data directory across packages, ports and operating-system processes.
function Enter-PackageLaunch {
    param([string] $PublishDir)
    $mutex = [Threading.Mutex]::new($false, ('Local\MetricBreak.Launch.' + (Get-PathIdentity $PublishDir)))
    try {
        try { $acquired = $mutex.WaitOne([TimeSpan]::FromMinutes(3)) }
        catch [Threading.AbandonedMutexException] { $acquired = $true }
        if (-not $acquired) {
            throw 'Another MetricBreak launch or package build is still in progress. Wait for it to finish and retry.'
        }
        return $mutex
    }
    catch {
        $mutex.Dispose()
        throw
    }
}

function Exit-PackageLaunch {
    param([Threading.Mutex] $Mutex)
    try { $Mutex.ReleaseMutex() }
    finally { $Mutex.Dispose() }
}

function Get-PortListeners {
    param([int] $Port)
    # The wildcard foreign endpoint and numeric PID are language-independent;
    # do not depend on the localized LISTENING state string.
    $lines = @(netstat.exe -ano)
    if ($LASTEXITCODE -ne 0) { throw 'Unable to inspect local TCP listeners. Retry from a Windows command prompt.' }
    foreach ($line in $lines) {
        if ($line -match "^\s*TCP\s+\S+:${Port}\s+(?:0\.0\.0\.0:0|\[::\]:0)\s+\S+\s+(\d+)\s*$") {
            [int] $Matches[1]
        }
    }
}

function Get-ServerStatus {
    param([int] $Port, [string] $Version, [string] $WorkspaceIdentity)

    $listeners = @(Get-PortListeners $Port)
    if ($listeners.Count -eq 0) { return @{ State = 'Free' } }

    # No proxy, no redirects, no arbitrary external requests. A bounded
    # response prevents non-HTTP/unresponsive listeners from hanging startup.
    $handler = [Net.Http.HttpClientHandler]::new()
    $handler.UseProxy = $false
    $handler.AllowAutoRedirect = $false
    $client = [Net.Http.HttpClient]::new($handler)
    $client.Timeout = [TimeSpan]::FromSeconds(2)
    $client.MaxResponseContentBufferSize = 65536
    try {
        $response = $client.GetAsync("http://127.0.0.1:$Port/api/about").GetAwaiter().GetResult()
        try {
            if (-not $response.IsSuccessStatusCode) {
                return @{ State = 'Incompatible' }
            }
            $about = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult() | ConvertFrom-Json -ErrorAction Stop
            if ($about.productName -cne 'MetricBreak' -or $about.startupProtocol -ne 1 -or
                $about.version -cne $Version -or $about.bundledUi -ne $true -or
                $about.workspaceIdentity -cne $WorkspaceIdentity -or
                $listeners -notcontains $about.processId) {
                return @{ State = 'Incompatible' }
            }
            $owner = Get-Process -Id $about.processId -ErrorAction SilentlyContinue
            # Only reuse a local packaged API, not an unrelated HTTP service or
            # a Docker proxy/development API lacking the bundled application.
            if (-not $owner -or $owner.ProcessName -ne 'MetricBreak.Api') {
                return @{ State = 'Incompatible' }
            }
            return @{ State = 'Compatible'; ProcessId = [int] $about.processId }
        }
        finally { $response.Dispose() }
    }
    catch { return @{ State = 'Waiting' } }
    finally { $client.Dispose() }
}

function Open-MetricBreakBrowser {
    param([int] $Port, [switch] $NoBrowser)
    if (-not $NoBrowser) {
        try { Start-Process "http://127.0.0.1:$Port/" }
        catch { Write-Warning "Open http://127.0.0.1:$Port/ in your browser." }
    }
}

function Use-ExistingMetricBreak {
    param([int] $Port, [string] $Version, [string] $WorkspaceIdentity, [switch] $NoBrowser)
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    do {
        $status = Get-ServerStatus -Port $Port -Version $Version -WorkspaceIdentity $WorkspaceIdentity
        if ($status.State -eq 'Free') { return $false }
        if ($status.State -eq 'Compatible') {
            Write-Host "MetricBreak is already running at http://127.0.0.1:$Port/. Reusing it."
            Open-MetricBreakBrowser -Port $Port -NoBrowser:$NoBrowser
            return $true
        }
        if ($status.State -eq 'Incompatible') { break }
        Start-Sleep -Milliseconds 300
    } while ([DateTime]::UtcNow -lt $deadline)

    $alternative = if ($Port -eq 5071) { 5072 } else { 5071 }
    throw "Port $Port is in use by an incompatible or unresponsive service. Close it safely (save any investigation first) or pass -Port $alternative. No existing process was stopped."
}

function Assert-PackageNotRunning {
    param([string] $PublishDir)
    $exe = Join-Path $PublishDir 'MetricBreak.Api.exe'
    foreach ($process in (Get-Process -Name 'MetricBreak.Api' -ErrorAction SilentlyContinue)) {
        $path = $null
        try { $path = $process.Path } catch {}
        if (-not $path -or [string]::Equals($path, $exe, [StringComparison]::OrdinalIgnoreCase)) {
            throw 'Cannot rebuild a running MetricBreak package. Save your investigation, close the existing server, and retry.'
        }
    }
}

function Start-MetricBreakServer {
    param(
        [string] $PublishDir, [int] $Port, [string] $Version,
        [string] $WorkspaceIdentity, [switch] $NoBrowser, [switch] $Detached
    )
    if (Use-ExistingMetricBreak -Port $Port -Version $Version -WorkspaceIdentity $WorkspaceIdentity -NoBrowser:$NoBrowser) {
        return
    }
    # Fail before spawning a candidate when another port already owns the
    # workspace. The backend lease still protects against preflight races.
    Assert-WorkspaceAvailable
    $exe = Join-Path $PublishDir 'MetricBreak.Api.exe'
    if (-not (Test-Path $exe -PathType Leaf)) {
        throw "Package not found at $exe. Run Launch-MetricBreak.cmd without -SkipBuild."
    }

    $env:ASPNETCORE_ENVIRONMENT = 'Production'
    $env:ASPNETCORE_URLS = "http://127.0.0.1:$Port"
    $options = @{
        FilePath = $exe
        WorkingDirectory = $PublishDir
        PassThru = $true
    }
    if ($Detached) { $options.WindowStyle = 'Minimized' }
    else { $options.NoNewWindow = $true }
    $process = Start-Process @options
    $ready = $false
    try {
        $deadline = [DateTime]::UtcNow.AddSeconds(40)
        do {
            $status = Get-ServerStatus -Port $Port -Version $Version -WorkspaceIdentity $WorkspaceIdentity
            if ($status.State -eq 'Compatible') {
                if ($status.ProcessId -eq $process.Id -and -not $process.HasExited) {
                    $ready = $true
                    Write-Host "MetricBreak is running at http://127.0.0.1:$Port/."
                    if ($Detached) { Write-Host 'Close the minimized MetricBreak window to stop it.' }
                    else { Write-Host 'Stop it with Ctrl+C.' }
                    Open-MetricBreakBrowser -Port $Port -NoBrowser:$NoBrowser
                    return $process
                }
                # A different compatible launcher won a startup race. Never
                # terminate the winner; clean up only our unsuccessful child.
                Write-Host "MetricBreak is already running at http://127.0.0.1:$Port/. Reusing it."
                Open-MetricBreakBrowser -Port $Port -NoBrowser:$NoBrowser
                return
            }
            if ($process.HasExited) {
                throw "MetricBreak exited with code $($process.ExitCode) before startup. Check whether port $Port or its local data directory is already in use. Save and close the other instance before retrying."
            }
            Start-Sleep -Milliseconds 300
        } while ([DateTime]::UtcNow -lt $deadline)

        throw "MetricBreak did not become ready on port $Port. Check for port conflicts and workspace ownership, then retry."
    }
    finally {
        if (-not $ready -and -not $process.HasExited) {
            Stop-Process -InputObject $process -Force -ErrorAction SilentlyContinue
            $process.WaitForExit(5000) | Out-Null
        }
    }
}
