# Tests for the control service. Start the service first (node server\server.mjs), then run:
#   powershell -File server\apitest.ps1             read access + rejection of requests without a valid token
#   powershell -File server\apitest.ps1 -Dispatch   additionally dispatch one tiny real task (default agent: hp5 = Claude CLI)
# ASCII only on purpose: Windows PowerShell 5.1 misreads UTF-8 scripts without BOM.
param([switch]$Dispatch, [string]$Agent = 'hp5')
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$token = (Get-Content (Join-Path $root 'server\data\token.txt') -Raw).Trim()
$base = 'http://127.0.0.1:8787'
$auth = @{ 'x-ai-house-token' = $token }
$json = 'application/json; charset=utf-8'

function Try-State($headers, $origin) {
  $h = @{} + $headers
  if ($origin) { $h['Origin'] = $origin }
  try {
    $r = Invoke-WebRequest -UseBasicParsing -Uri "$base/api/state" -Headers $h
    if ($r.StatusCode -eq 200) { return "ALLOWED ($($r.Content.Length) bytes)" }
    return "status $($r.StatusCode)"
  } catch {
    return "REJECTED $($_.Exception.Response.StatusCode.value__)"
  }
}

'no token        : ' + (Try-State @{} $null)
'wrong token     : ' + (Try-State @{ 'x-ai-house-token' = 'wrong' } $null)
'foreign origin  : ' + (Try-State $auth 'http://evil.example')
'valid token     : ' + (Try-State $auth $null)
'no such agent   : ' + $(try {
  Invoke-RestMethod -Uri "$base/api/open" -Method Post -Headers $auth -ContentType $json -Body '{"agent":"nobody"}'
  'ALLOWED (should not happen)'
} catch { 'REJECTED ' + $_.Exception.Response.StatusCode.value__ })

if (-not $Dispatch) { return }

$body = @{ task = @{ title = 'API test'; prompt = 'This is a test message from the AI House control service. Reply with exactly: OK'; agent = $Agent } } | ConvertTo-Json -Depth 5
$created = Invoke-RestMethod -Uri "$base/api/task" -Method Post -Headers $auth -ContentType $json -Body ([Text.Encoding]::UTF8.GetBytes($body))
$id = $created.task.id
Invoke-RestMethod -Uri "$base/api/dispatch" -Method Post -Headers $auth -ContentType $json -Body (@{ id = $id } | ConvertTo-Json) | Out-Null
'dispatched task ' + $id + ' to ' + $Agent
$task = $null
for ($i = 0; $i -lt 90; $i++) {
  Start-Sleep -Seconds 2
  $state = Invoke-RestMethod -Uri "$base/api/state" -Headers $auth
  $task = $state.tasks | Where-Object { $_.id -eq $id }
  if (-not $task.running) { break }
}
if ($task.running) { 'still running after 3 minutes'; return }
$result = $task.history[0]
'result  : ' + $result.status + ' ' + $result.note
'output  : ' + $result.output
Invoke-RestMethod -Uri "$base/api/task/delete" -Method Post -Headers $auth -ContentType $json -Body (@{ id = $id } | ConvertTo-Json) | Out-Null
'test task removed'
