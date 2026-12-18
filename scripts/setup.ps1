$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if (!(Test-Path -LiteralPath .env)) {
    $token = '11' + [Guid]::NewGuid().ToString('N')
    $password = [Guid]::NewGuid().ToString('N')
    $ports = [System.Collections.Generic.HashSet[int]]::new()
    function Get-LocalPort($Preferred) {
        foreach ($port in $Preferred..($Preferred + 200)) {
            if ($ports.Contains($port)) { continue }
            $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
            try { $listener.Start(); [void]$ports.Add($port); return $port }
            catch [System.Net.Sockets.SocketException] { continue }
            finally { $listener.Stop() }
        }
        throw "No available port near $Preferred"
    }
    $studioPort = Get-LocalPort 8085
    $jenkinsPort = Get-LocalPort 8080
    @("LAB_TOKEN=$token", "LAB_PASSWORD=$password", "STUDIO_PORT=$studioPort", "JENKINS_PORT=$jenkinsPort") | Set-Content -LiteralPath .env -Encoding ascii
}
