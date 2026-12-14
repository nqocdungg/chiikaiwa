param([switch]$Smoke)

$ErrorActionPreference='Stop'
function Invoke-BenchmarkCompose {
    docker compose --env-file "$PSScriptRoot/../../.env.example" -f "$PSScriptRoot/../../compose.performance.yaml" @args
    if ($LASTEXITCODE) { throw 'Docker Compose failed' }
}
if ((docker network inspect chiikaiwa-bench_default --format '{{.Internal}}') -ne 'true') { throw 'Internal network required' }
$failed = @()
$levels = @(@(10,'1m'),@(25,'2m'),@(50,'3m'))
if ($Smoke) { $levels = ,@(2,'5s') }
foreach ($mode in 'direct','balanced') {
    foreach ($level in $levels) {
        $users,$duration=$level
        Write-Output "$mode $users $duration"
        $id=Invoke-BenchmarkCompose run -d k6 run -q -e MODE=$mode --vus $users --duration $duration /bench/load.js
        if ($id -notmatch '^[a-f0-9]{64}$') { throw 'Unexpected k6 container ID' }
        if (!$Smoke) {
            Start-Sleep -Seconds 25
            docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' chiikaiwa-bench-api1-1 chiikaiwa-bench-api2-1 chiikaiwa-bench-proxy-1
        }
        $result=docker wait $id
        docker logs $id 2>&1 | Select-String 'api1\.|api2\.|errors\.|wrong_account\.|http_req_duration\.|http_reqs\.|WARN'
        docker rm $id | Out-Null
        if ($result -ne '0') { $failed += "$mode $users" }
    }
}
if ($failed.Count) { throw "Failed: $($failed -join ', ')" }
