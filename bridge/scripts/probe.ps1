<#
.SYNOPSIS
Zero-dependency Windows PowerShell probe for Antigravity Desktop ConnectRPC Language Server.
Discovers PID, --csrf_token, listening loopback ports, and tests GetAllCascadeTrajectories.
#>

$ErrorActionPreference = 'SilentlyContinue'

Write-Host "=== Antigravity Windows ConnectRPC Quick Probe ===" -ForegroundColor Cyan

# Allow self-signed localhost TLS certificates on PowerShell 5.1 & 7+
if ($PSVersionTable.PSVersion.Major -lt 6) {
    add-type @"
using System.Net;
using System.Security.Cryptography.X509Certificates;
public class TrustAllCertsPolicy : ICertificatePolicy {
    public bool CheckValidationResult(ServicePoint srvPoint, X509Certificate certificate, WebRequest request, int certificateProblem) { return true; }
}
"@
    [System.Net.ServicePointManager]::CertificatePolicy = New-Object TrustAllCertsPolicy
}

$service = "exa.language_server_pb.LanguageServerService"
$methods = @("GetAllCascadeTrajectories", "Heartbeat", "RetrieveUserQuotaSummary")

function Test-ConnectRpcEndpoint {
    param(
        [string]$Proto,
        [int]$Port,
        [string]$Token
    )
    foreach ($method in $methods) {
        $uri = "${Proto}://127.0.0.1:${Port}/${service}/${method}"
        $headers = @{
            "Content-Type" = "application/json"
            "Connect-Protocol-Version" = "1"
            "x-antigravity-csrf-token" = $Token
            "x-codeium-csrf-token" = $Token
        }
        try {
            if ($PSVersionTable.PSVersion.Major -ge 6) {
                $resp = Invoke-RestMethod -Uri $uri -Method Post -Headers $headers -Body "{}" -TimeoutSec 2 -SkipCertificateCheck
            } else {
                $resp = Invoke-RestMethod -Uri $uri -Method Post -Headers $headers -Body "{}" -TimeoutSec 2
            }
            Write-Host "  [OK] $uri responded!" -ForegroundColor Green
            if ($method -eq "GetAllCascadeTrajectories" -and $resp.trajectorySummaries) {
                $count = ($resp.trajectorySummaries | Get-Member -MemberType NoteProperty).Count
                Write-Host "       Active/saved conversations visible: $count" -ForegroundColor Green
            }
            return $true
        } catch {
            # Try next method
        }
    }
    return $false
}

# 1. Antigravity 2.x daemon discovery files (%USERPROFILE%\.gemini\antigravity\daemon\*.json)
$daemonDir = Join-Path $env:USERPROFILE ".gemini\antigravity\daemon"
if (Test-Path $daemonDir) {
    $daemonFiles = Get-ChildItem -Path $daemonDir -Filter "*.json" | Sort-Object LastWriteTime -Descending
    foreach ($file in $daemonFiles) {
        $meta = Get-Content -Path $file.FullName -Raw | ConvertFrom-Json
        if (-not $meta -or -not $meta.csrfToken -or -not $meta.pid) { continue }
        $proc = Get-Process -Id ([int]$meta.pid) -ErrorAction SilentlyContinue
        if (-not $proc) { continue }

        Write-Host "`nDaemon file: $($file.Name) (PID $($meta.pid), v$($meta.lsVersion))" -ForegroundColor Yellow
        if ($meta.httpPort) {
            if (Test-ConnectRpcEndpoint -Proto "http" -Port ([int]$meta.httpPort) -Token ([string]$meta.csrfToken)) {
                exit 0
            }
        }
        if ($meta.httpsPort) {
            if (Test-ConnectRpcEndpoint -Proto "https" -Port ([int]$meta.httpsPort) -Token ([string]$meta.csrfToken)) {
                exit 0
            }
        }
    }
}

# 2. Legacy Windows process scan (--csrf_token on CLI)
$procs = Get-CimInstance Win32_Process | Where-Object {
    ($_.Name -match 'language_server|agy|antigravity') -and
    ($_.CommandLine -match '--csrf_token|--extension_server_port|--server_port|--hub')
}

if (-not $procs) {
    Write-Host "[FAIL] No running Antigravity Language Server processes or active daemon files found. Is Antigravity Desktop open?" -ForegroundColor Red
    exit 1
}

foreach ($p in $procs) {
    $cmd = [string]$p.CommandLine
    $token = $null
    if ($cmd -match '--csrf_token(?:=|\s+)(?:"([^"]+)"|''([^'']+)''|([^\s"''`]+))') {
        $token = if ($matches[1]) { $matches[1] } elseif ($matches[2]) { $matches[2] } else { $matches[3] }
    }
    $ports = Get-NetTCPConnection -OwningProcess $p.ProcessId -State Listen | Select-Object -ExpandProperty LocalPort -Unique

    Write-Host "`nProcess: $($p.Name) (PID $($p.ProcessId))" -ForegroundColor Yellow
    Write-Host "  CSRF Token found: $([bool]$token)"
    Write-Host "  Listening ports:  $($ports -join ', ')"

    if (-not $token -or -not $ports) { continue }

    foreach ($port in $ports) {
        foreach ($proto in @("https", "http")) {
            if (Test-ConnectRpcEndpoint -Proto $proto -Port ([int]$port) -Token $token) {
                break
            }
        }
    }
}
