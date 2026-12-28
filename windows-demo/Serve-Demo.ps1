param(
    [int]$Port = 4173,
    [switch]$NoBrowser,
    [switch]$PreferApp
)
$ErrorActionPreference = 'Stop'

$appRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'app'))
$appIndex = Join-Path $appRoot 'index.html'
$singleIndex = Join-Path $PSScriptRoot 'index.html'
# A stale legacy app folder must never shadow a freshly packaged page.
$hasSingleIndex = Test-Path -LiteralPath $singleIndex -PathType Leaf
$useAppDir = ($PreferApp -or -not $hasSingleIndex) -and (Test-Path -LiteralPath $appIndex -PathType Leaf)

if (-not $useAppDir -and -not $hasSingleIndex) {
    throw 'The prebuilt app (app/index.html or index.html) is missing. Extract the complete Windows demo ZIP first.'
}

$page = if (-not $useAppDir) { [System.IO.File]::ReadAllBytes($singleIndex) } else { $null }
$mimeTypes = @{
    '.html'  = 'text/html; charset=utf-8'
    '.js'    = 'application/javascript; charset=utf-8'
    '.css'   = 'text/css; charset=utf-8'
    '.json'  = 'application/json; charset=utf-8'
    '.svg'   = 'image/svg+xml'
    '.png'   = 'image/png'
    '.ico'   = 'image/x-icon'
    '.woff2' = 'font/woff2'
}

$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
try {
    $listener.Start()
} catch {
    throw "Cannot open localhost port $Port. Close any other Sig-Assist preview and try again. $($_.Exception.Message)"
}

try {
    $url = "http://127.0.0.1:$Port/"
    Write-Host "Sig-Assist is ready: $url"
    Write-Host 'Keep this window open during the demo. Close it to stop the app.'
    Write-Host 'No Iguana connection is made. Click Load demo queue to begin.'
    if (-not $NoBrowser) { Start-Process $url }
    while ($true) {
        $client = $listener.AcceptTcpClient()
        $reader = $null
        try {
            $stream = $client.GetStream()
            $stream.ReadTimeout = 3000
            $stream.WriteTimeout = 10000
            $reader = [System.IO.StreamReader]::new($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)
            $request = $reader.ReadLine()
            if (-not $request) { continue }
            $parts = $request.Split(' ')
            if ($parts.Length -lt 2) { continue }

            # Drain headers so clients receive the entire response before disconnect.
            $headerCount = 0
            $headerLength = $request.Length
            while ($true) {
                $headerLine = $reader.ReadLine()
                if (-not $headerLine) { break }
                $headerCount++
                $headerLength += $headerLine.Length
                if ($headerCount -gt 100 -or $headerLength -gt 16384) {
                    throw 'Request headers exceed safety limits.'
                }
            }

            $method = $parts[0]
            $rawPath = ($parts[1] -split '\?')[0]
            $decodedPath = [System.Uri]::UnescapeDataString($rawPath)

            $status = '200 OK'
            $mime = 'text/plain; charset=utf-8'
            $body = [System.Text.Encoding]::UTF8.GetBytes('Not found')

            if ($method -ne 'GET' -and $method -ne 'HEAD') {
                $status = '405 Method Not Allowed'
                $body = [System.Text.Encoding]::UTF8.GetBytes('Only GET and HEAD are supported.')
            } elseif ($decodedPath -eq '/__health') {
                $mime = 'text/plain; charset=utf-8'
                $body = [System.Text.Encoding]::UTF8.GetBytes('Sig-Assist ready')
            } elseif ($useAppDir) {
                $relative = $decodedPath.TrimStart('/')
                if (-not $relative) { $relative = 'index.html' }
                $file = [System.IO.Path]::GetFullPath((Join-Path $appRoot $relative))
                $insideRoot = $file.StartsWith($appRoot + [System.IO.Path]::DirectorySeparatorChar, [System.StringComparison]::OrdinalIgnoreCase)
                if ($insideRoot -and (Test-Path -LiteralPath $file -PathType Leaf)) {
                    $body = [System.IO.File]::ReadAllBytes($file)
                    $ext = [System.IO.Path]::GetExtension($file).ToLowerInvariant()
                    $mime = $mimeTypes[$ext]
                    if (-not $mime) { $mime = 'application/octet-stream' }
                } elseif ($decodedPath -eq '/favicon.ico') {
                    $status = '204 No Content'
                    $mime = 'image/x-icon'
                    $body = [byte[]]@()
                } else {
                    $status = '404 Not Found'
                }
            } elseif ($decodedPath -eq '/favicon.ico') {
                $status = '204 No Content'
                $mime = 'image/x-icon'
                $body = [byte[]]@()
            } elseif ($decodedPath -eq '/' -or $decodedPath -eq '/index.html') {
                $mime = 'text/html; charset=utf-8'
                $body = $page
            } else {
                $status = '404 Not Found'
            }

            $header = "HTTP/1.1 $status`r`nContent-Type: $mime`r`nContent-Length: $($body.Length)`r`nConnection: close`r`nCache-Control: no-store`r`n`r`n"
            $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
            $stream.Write($headerBytes, 0, $headerBytes.Length)
            if ($method -ne 'HEAD' -and $body.Length -gt 0) {
                $stream.Write($body, 0, $body.Length)
            }
            $stream.Flush()
        } catch {
            # Browsers may close an idle preconnection; continue accepting requests.
            Write-Warning "Request ended: $($_.Exception.Message)"
        } finally {
            if ($reader) { $reader.Dispose() }
            $client.Dispose()
        }
    }
} finally {
    $listener.Stop()
}
