@echo off
setlocal

for /f "delims=" %%V in ('powershell -NoProfile -Command "(Get-Content 'src\MetricBreak.Web\package.json' -Raw | ConvertFrom-Json).version"') do set "METRICBREAK_VERSION=%%V"

for /f "delims=" %%B in ('git rev-parse HEAD') do set "METRICBREAK_BUILD_ID=%%B"

if not defined METRICBREAK_VERSION (
    echo Failed to determine METRICBREAK_VERSION.
    exit /b 1
)

if not defined METRICBREAK_BUILD_ID (
    echo Failed to determine METRICBREAK_BUILD_ID.
    exit /b 1
)

echo METRICBREAK_VERSION=%METRICBREAK_VERSION%
echo METRICBREAK_BUILD_ID=%METRICBREAK_BUILD_ID%

docker compose up --build -d
if errorlevel 1 (
    echo Docker Compose failed.
    exit /b %errorlevel%
)

endlocal
