<#
.SYNOPSIS
  Liga ou desliga o painel-dev junto com o Windows.
.DESCRIPTION
  Sem parametros: cria (ou recria) o atalho "painel-dev.lnk" na pasta Inicializar.
  -Remover       apaga o atalho.
  -Simular       so mostra o que seria feito, sem alterar nada.
  -IniciarAgora  roda o servidor agora (oculto) e confere se respondeu em /api/saude.
#>
param(
  [switch]$Remover,
  [switch]$Simular,
  [switch]$IniciarAgora
)
$ErrorActionPreference = 'Stop'

$raiz = Split-Path -Parent $PSScriptRoot
$vbs = Join-Path $PSScriptRoot 'iniciar-oculto.vbs'
$pastaInicio = [Environment]::GetFolderPath('Startup')
$atalho = Join-Path $pastaInicio 'painel-dev.lnk'

function Get-PortaPainel {
  $porta = 3000
  if ($env:PAINEL_PORT -and [int]::TryParse($env:PAINEL_PORT, [ref]$null) -and [int]$env:PAINEL_PORT -gt 0 -and [int]$env:PAINEL_PORT -lt 65536) { return [int]$env:PAINEL_PORT }
  $arq = Join-Path $raiz 'config.json'
  if (Test-Path -LiteralPath $arq) {
    try {
      $cfg = Get-Content -LiteralPath $arq -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($cfg.port -and [int]$cfg.port -gt 0 -and [int]$cfg.port -lt 65536) { $porta = [int]$cfg.port }
    } catch { Write-Host "Aviso: config.json ilegivel, usando a porta 3000." }
  }
  return $porta
}

if ($Remover) {
  if ($Simular) { Write-Host "[Simulacao] Removeria o atalho: $atalho"; exit 0 }
  if (Test-Path -LiteralPath $atalho) {
    Remove-Item -LiteralPath $atalho -Force
    Write-Host "Atalho removido: $atalho"
  } else {
    Write-Host "Nada a remover: o atalho nao existe ($atalho)."
  }
  exit 0
}

if (-not (Test-Path -LiteralPath $vbs)) { Write-Host "Erro: nao achei $vbs"; exit 1 }

if ($Simular) {
  Write-Host "[Simulacao] Criaria o atalho: $atalho"
  Write-Host "[Simulacao] Destino: wscript.exe `"$vbs`""
  Write-Host "[Simulacao] Pasta de trabalho: $raiz"
  if ($IniciarAgora) { Write-Host "[Simulacao] Iniciaria o servidor agora e testaria http://127.0.0.1:$(Get-PortaPainel)/api/saude" }
  exit 0
}

$sh = New-Object -ComObject WScript.Shell
$lnk = $sh.CreateShortcut($atalho)   # sobrescreve se ja existir
$lnk.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
$lnk.Arguments = "`"$vbs`""
$lnk.WorkingDirectory = $raiz
$lnk.WindowStyle = 7
$lnk.Description = 'Painel pessoal (painel-dev)'
$lnk.Save()
Write-Host "Atalho criado/atualizado: $atalho"
Write-Host "O painel vai iniciar sozinho no proximo login do Windows."

if ($IniciarAgora) {
  $porta = Get-PortaPainel
  $url = "http://127.0.0.1:$porta/api/saude"
  Write-Host "Iniciando o servidor agora..."
  Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList "`"$vbs`""
  $ok = $false
  for ($i = 0; $i -lt 10 -and -not $ok; $i++) {
    Start-Sleep -Seconds 1
    try {
      $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2
      if ($r.StatusCode -eq 200) { $ok = $true }
    } catch { }
  }
  if ($ok) { Write-Host "OK: o painel respondeu em $url" }
  else { Write-Host "Falha: sem resposta em $url apos 10 s. Veja painel-dev.log na pasta de dados."; exit 1 }
}
