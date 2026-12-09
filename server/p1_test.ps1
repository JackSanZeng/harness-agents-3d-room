# P1 verification: capabilities, ordering, dir validation. ASCII only.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$token = (Get-Content (Join-Path $root 'server\data\token.txt') -Raw).Trim()
$h = @{ 'x-ai-house-token' = $token }
$j = 'application/json; charset=utf-8'
$base = 'http://127.0.0.1:8787'

$state = Invoke-RestMethod -Uri "$base/api/state" -Headers $h
'caps hp1 writable (codex): ' + $state.caps.hp1.writable
'caps hp6 writable (openclaw): ' + $state.caps.hp6.writable
'caps hp7 writable (hermes): ' + $state.caps.hp7.writable

function New-Task($title, $prompt, $dir) {
  $body = @{ task = @{ title = $title; prompt = $prompt; agent = 'hp8'; priority = 'normal'; dir = $dir } } | ConvertTo-Json -Depth 5
  $r = Invoke-RestMethod -Uri "$base/api/task" -Method Post -Headers $h -ContentType $j -Body ([Text.Encoding]::UTF8.GetBytes($body))
  return $r.task.id
}

$ida = New-Task 'P1 test A' 'test A' ''
$idb = New-Task 'P1 test B' 'test B' ''
Invoke-RestMethod -Uri "$base/api/task/move" -Method Post -Headers $h -ContentType $j -Body (@{ id = $ida; dir = -1 } | ConvertTo-Json) | Out-Null
$state = Invoke-RestMethod -Uri "$base/api/state" -Headers $h
$ta = $state.tasks | Where-Object { $_.id -eq $ida }
$tb = $state.tasks | Where-Object { $_.id -eq $idb }
'after move-up, order A=' + $ta.order + '  B=' + $tb.order + '  (A < B expected)'

# dir / length validation happens at dispatch time (before any process is spawned)
$iddir = New-Task 'bad dir' 'x' 'C:\not-exist-dir-xyz'
try {
  Invoke-RestMethod -Uri "$base/api/dispatch" -Method Post -Headers $h -ContentType $j -Body (@{ id = $iddir } | ConvertTo-Json) | Out-Null
  'bad dir dispatch: ALLOWED (BAD)'
} catch {
  'bad dir dispatch: REJECTED ' + $_.Exception.Response.StatusCode.value__
}
Invoke-RestMethod -Uri "$base/api/task/delete" -Method Post -Headers $h -ContentType $j -Body (@{ id = $iddir } | ConvertTo-Json) | Out-Null

$idlong = New-Task 'too long' ('x' * 30001) ''
try {
  Invoke-RestMethod -Uri "$base/api/dispatch" -Method Post -Headers $h -ContentType $j -Body (@{ id = $idlong } | ConvertTo-Json) | Out-Null
  'long prompt dispatch: ALLOWED (BAD)'
} catch {
  'long prompt dispatch: REJECTED ' + $_.Exception.Response.StatusCode.value__
}
Invoke-RestMethod -Uri "$base/api/task/delete" -Method Post -Headers $h -ContentType $j -Body (@{ id = $idlong } | ConvertTo-Json) | Out-Null
'done'
