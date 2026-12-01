<#
.SYNOPSIS
  Remove o que o instalar.ps1 criou: atalhos, comando constancia, PATH e servidor.
.DESCRIPTION
  Pergunta se voce quer apagar a pasta de dados (o padrao e NAO apagar).
  -Simular   so mostra o que seria feito, sem alterar nada (nem consultar o servidor).
#>
param(
  [switch]$Simular
)
$ErrorActionPreference = 'Stop'

$raiz = $PSScriptRoot
$nome = 'Const' + [char]0x00E2 + 'ncia'
$pastaBin = Join-Path $env:LOCALAPPDATA 'Constancia\bin'
$pastaApp = Join-Path $env:LOCALAPPDATA 'Constancia'
$atalhos = @(
  (Join-Path ([Environment]::GetFolderPath('Startup')) "$nome (servidor).lnk"),
  (Join-Path ([Environment]::GetFolderPath('Startup')) 'painel-dev.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Programs')) "$nome.lnk")
)

function Say([string]$t) { if ($Simular) { Write-Host "[Simulacao] $t" } else { Write-Host $t } }

function Set-PathUsuario([string]$valor) {
  # Mantem o tipo do valor (REG_SZ ou REG_EXPAND_SZ) e avisa o Windows da mudanca.
  $tipo = 'ExpandString'
  try { if ((Get-Item 'HKCU:\Environment').GetValueKind('Path') -eq 'String') { $tipo = 'String' } } catch { }
  Set-ItemProperty -Path 'HKCU:\Environment' -Name 'Path' -Value $valor -Type $tipo
  try {
    Add-Type -Namespace Constancia -Name Nativo -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll", SetLastError=true, CharSet=System.Runtime.InteropServices.CharSet.Auto)] public static extern System.IntPtr SendMessageTimeout(System.IntPtr hWnd, uint Msg, System.UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out System.UIntPtr lpdwResult);' -ErrorAction Stop
    $r = [UIntPtr]::Zero
    [void][Constancia.Nativo]::SendMessageTimeout([IntPtr]0xffff, 0x1A, [UIntPtr]::Zero, 'Environment', 2, 3000, [ref]$r)
  } catch { }
}

function Perguntar([string]$pergunta) {
  try { return ((Read-Host "$pergunta (s/n)") -match '^\s*[sSyY]') } catch { return $false }
}

$cfg = $null
$arqCfg = Join-Path $raiz 'config.json'
if (Test-Path -LiteralPath $arqCfg) {
  try { $cfg = Get-Content -LiteralPath $arqCfg -Raw -Encoding UTF8 | ConvertFrom-Json } catch { }
}
$porta = 3000
if ($env:PAINEL_PORT -and [int]::TryParse($env:PAINEL_PORT, [ref]$null) -and [int]$env:PAINEL_PORT -gt 0 -and [int]$env:PAINEL_PORT -lt 65536) { $porta = [int]$env:PAINEL_PORT }
elseif ($cfg -and $cfg.port -and [int]$cfg.port -gt 0 -and [int]$cfg.port -lt 65536) { $porta = [int]$cfg.port }

Write-Host "== Desinstalando o $nome =="

# 1. Atalhos
foreach ($a in $atalhos) {
  if (Test-Path -LiteralPath $a) {
    Say "Removeria o atalho: $a"
    if (-not $Simular) { Remove-Item -LiteralPath $a -Force; Write-Host "Atalho removido: $a" }
  } else { Write-Host "Nao existe (ok): $a" }
}

# 2. Comando e PATH
$pathUsuario = (Get-Item 'HKCU:\Environment').GetValue('Path', '', 'DoNotExpandEnvironmentNames')
$partes = @()
$tinha = $false
if ($pathUsuario) {
  foreach ($p in ($pathUsuario -split ';')) {
    if ($p -eq '') { continue }
    if ($p.TrimEnd('\') -ieq $pastaBin.TrimEnd('\')) { $tinha = $true } else { $partes += $p }
  }
}
if ($tinha) {
  Say "Tiraria $pastaBin do PATH do usuario"
  if (-not $Simular) { Set-PathUsuario ($partes -join ';'); Write-Host 'PATH do usuario atualizado.' }
} else { Write-Host 'A pasta do comando nao estava no PATH (ok).' }
if (Test-Path -LiteralPath $pastaApp) {
  Say "Apagaria a pasta do comando: $pastaApp"
  if (-not $Simular) { Remove-Item -LiteralPath $pastaApp -Recurse -Force; Write-Host "Pasta removida: $pastaApp" }
}

# 3. Servidor
if ($Simular) {
  Say "Pararia o servidor que responde em http://127.0.0.1:$porta/api/saude (se estiver rodando)"
} else {
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$porta/api/saude" -UseBasicParsing -TimeoutSec 2
    if ($r.StatusCode -eq 200) {
      foreach ($c in (Get-NetTCPConnection -LocalPort $porta -State Listen -ErrorAction SilentlyContinue)) { Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue }
      Write-Host "Servidor parado (porta $porta)."
    }
  } catch { Write-Host 'O servidor nao estava rodando (ok).' }
}

# 4. Dados
$dados = $null
if ($env:PAINEL_DATA_DIR) { $dados = $env:PAINEL_DATA_DIR }
elseif ($cfg -and $cfg.dataDir) { $dados = [string]$cfg.dataDir }
if ($dados -and (Test-Path -LiteralPath $dados)) {
  Write-Host ''
  Write-Host "Seus dados ficam em: $dados"
  if ($Simular) {
    Say 'Perguntaria se quer apagar essa pasta (padrao: nao). Nada sera apagado.'
  } elseif (Perguntar 'Quer APAGAR a pasta de dados? Isso nao tem volta') {
    $conf = Read-Host 'Para confirmar, digite APAGAR'
    if ($conf -ceq 'APAGAR') { Remove-Item -LiteralPath $dados -Recurse -Force; Write-Host 'Pasta de dados apagada.' }
    else { Write-Host 'Confirmacao nao bateu: os dados foram mantidos.' }
  } else { Write-Host 'Dados mantidos.' }
} else {
  Write-Host 'Pasta de dados nao localizada pelo config.json: nada a apagar.'
}

Write-Host ''
if ($Simular) { Write-Host '[Simulacao] Nada foi alterado.' }
else { Write-Host "Pronto. A pasta do codigo ($raiz) nao foi apagada; pode remove-la se quiser." }
