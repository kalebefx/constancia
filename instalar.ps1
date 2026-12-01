<#
.SYNOPSIS
  Instala o Constancia: inicializacao com o Windows, atalho Ctrl+Alt+P, comando "constancia".
.DESCRIPTION
  Sem parametros: confere o Node, cria o atalho de inicializacao, o atalho do painel
  (Ctrl+Alt+P), o comando constancia (pergunta antes de mexer no PATH), sobe o servidor
  e abre o painel.
  -Simular   so mostra o que seria feito, sem alterar nada (nem consultar o servidor).
  -Remover   desfaz tudo (chama o desinstalar.ps1).
  -SemPath   nao oferece colocar o comando constancia no PATH.
#>
param(
  [switch]$Simular,
  [switch]$Remover,
  [switch]$SemPath
)
$ErrorActionPreference = 'Stop'

$raiz = $PSScriptRoot
$nome = 'Const' + [char]0x00E2 + 'ncia'
$vbs = Join-Path $raiz 'scripts\iniciar-oculto.vbs'
$pastaBin = Join-Path $env:LOCALAPPDATA 'Constancia\bin'
$cmdDestino = Join-Path $pastaBin 'constancia.cmd'
$atalhoInicio = Join-Path ([Environment]::GetFolderPath('Startup')) "$nome (servidor).lnk"
$atalhoAntigo = Join-Path ([Environment]::GetFolderPath('Startup')) 'painel-dev.lnk'
$atalhoPainel = Join-Path ([Environment]::GetFolderPath('Programs')) "$nome.lnk"

function Say([string]$t) { if ($Simular) { Write-Host "[Simulacao] $t" } else { Write-Host $t } }

function Get-PortaPainel {
  if ($env:PAINEL_PORT -and [int]::TryParse($env:PAINEL_PORT, [ref]$null)) {
    $p = [int]$env:PAINEL_PORT
    if ($p -gt 0 -and $p -lt 65536) { return $p }
  }
  $arq = Join-Path $raiz 'config.json'
  if (Test-Path -LiteralPath $arq) {
    try {
      $cfg = Get-Content -LiteralPath $arq -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($cfg.port -and [int]$cfg.port -gt 0 -and [int]$cfg.port -lt 65536) { return [int]$cfg.port }
    } catch { Write-Host 'Aviso: config.json ilegivel, usando a porta 3000.' }
  }
  return 3000
}

function Perguntar([string]$pergunta) {
  # Devolve $true so com "s". Sem terminal interativo, a resposta e "nao".
  try {
    $r = Read-Host "$pergunta (s/n)"
    return ($r -match '^\s*[sSyY]')
  } catch { return $false }
}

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

function Get-Edge {
  $cands = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
  )
  foreach ($c in $cands) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
  return $null
}

if ($Remover) {
  $repasse = @{}
  if ($Simular) { $repasse['Simular'] = $true }
  & (Join-Path $raiz 'desinstalar.ps1') @repasse
  exit $LASTEXITCODE
}

$porta = Get-PortaPainel
$urlPainel = "http://127.0.0.1:$porta/painel/"

Write-Host "== Instalando o $nome =="
Write-Host "Pasta do codigo: $raiz"
Write-Host "Porta do servidor: $porta"
Write-Host ''

# 1. Node
Write-Host '[1/6] Conferindo o Node.js (versao 22 ou mais nova)'
$nodeOk = $false
try {
  $v = (& node --version) 2>$null
  if ($v -match '^v(\d+)\.') {
    if ([int]$Matches[1] -ge 22) { $nodeOk = $true; Write-Host "  Node $v encontrado." }
    else { Write-Host "  Node $v e antigo demais (precisa de 22 ou mais)." }
  }
} catch { Write-Host '  Node.js nao encontrado.' }
if (-not $nodeOk) {
  Write-Host '  O Constancia precisa do Node.js 22 ou mais novo (https://nodejs.org).'
  if ($Simular) {
    Say 'Perguntaria se pode rodar: winget install OpenJS.NodeJS.LTS'
  } elseif ((Get-Command winget -ErrorAction SilentlyContinue) -and (Perguntar '  Posso instalar com o winget (OpenJS.NodeJS.LTS)?')) {
    & winget install OpenJS.NodeJS.LTS
    Write-Host '  Feche e abra este terminal e rode o instalar.ps1 de novo, para o Windows enxergar o Node.'
    exit 0
  } else {
    Write-Host '  Instale o Node.js e rode o instalar.ps1 de novo.'
    exit 1
  }
}

if (-not (Test-Path -LiteralPath $vbs)) { Write-Host "Erro: nao achei $vbs"; exit 1 }

# 2. Inicializacao
Write-Host '[2/6] Atalho de inicializacao com o Windows'
Say "Criaria o atalho: $atalhoInicio"
Say "Destino: wscript.exe `"$vbs`" (pasta de trabalho: $raiz)"
if (Test-Path -LiteralPath $atalhoAntigo) { Say "Removeria o atalho antigo: $atalhoAntigo" }
if (-not $Simular) {
  $sh = New-Object -ComObject WScript.Shell
  $lnk = $sh.CreateShortcut($atalhoInicio)
  $lnk.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
  $lnk.Arguments = "`"$vbs`""
  $lnk.WorkingDirectory = $raiz
  $lnk.WindowStyle = 7
  $lnk.Description = "$nome (servidor)"
  $lnk.Save()
  Write-Host "  Criado: $atalhoInicio"
  if (Test-Path -LiteralPath $atalhoAntigo) { Remove-Item -LiteralPath $atalhoAntigo -Force; Write-Host '  Atalho antigo (painel-dev.lnk) removido.' }
}

# 3. Atalho do painel
Write-Host '[3/6] Atalho do painel (Ctrl+Alt+P)'
$edge = Get-Edge
if ($edge) { $destinoPainel = $edge; $argsPainel = "--app=$urlPainel" }
else { $destinoPainel = Join-Path $env:WINDIR 'explorer.exe'; $argsPainel = $urlPainel }
Say "Criaria o atalho: $atalhoPainel (tecla de atalho Ctrl+Alt+P)"
if ($edge) { Say "Abre o painel numa janela de app do Edge: $argsPainel" }
else { Say "Edge nao encontrado: abriria no navegador padrao: $urlPainel" }
if (-not $Simular) {
  $sh = New-Object -ComObject WScript.Shell
  $lnk = $sh.CreateShortcut($atalhoPainel)
  $lnk.TargetPath = $destinoPainel
  $lnk.Arguments = $argsPainel
  $lnk.Hotkey = 'CTRL+ALT+P'
  $lnk.Description = "Abre o painel do $nome"
  $lnk.Save()
  Write-Host "  Criado: $atalhoPainel"
}

# 4. Comando constancia
Write-Host '[4/6] Comando "constancia" no terminal'
# Gerado a partir do modelo scripts\constancia.cmd (so troca o caminho relativo pelo absoluto).
$modelo = [System.IO.File]::ReadAllText((Join-Path $raiz 'scripts\constancia.cmd'))
$conteudoCmd = $modelo.Replace('%~dp0constancia.js', "$raiz\scripts\constancia.js")
if ($conteudoCmd -eq $modelo) { throw 'O modelo scripts\constancia.cmd mudou: nao achei %~dp0constancia.js para trocar.' }
# O cmd.exe precisa de CRLF.
$conteudoCmd = ($conteudoCmd -replace "`r?`n", "`r`n")
Say "Criaria o comando: $cmdDestino (chama node `"$raiz\scripts\constancia.js`")"
if (-not $Simular) {
  New-Item -ItemType Directory -Force -Path $pastaBin | Out-Null
  # O cmd.exe le o .cmd na pagina de codigo OEM: acentos no caminho exigem essa codificacao.
  $oem = [System.Text.Encoding]::GetEncoding([Globalization.CultureInfo]::CurrentCulture.TextInfo.OEMCodePage)
  [System.IO.File]::WriteAllText($cmdDestino, $conteudoCmd, $oem)
  Write-Host "  Criado: $cmdDestino"
}
if ($SemPath) {
  Write-Host "  -SemPath: o PATH nao sera alterado. Chame o comando por $cmdDestino."
} else {
  $pathUsuario = (Get-Item 'HKCU:\Environment').GetValue('Path', '', 'DoNotExpandEnvironmentNames')
  $jaTem = $false
  if ($pathUsuario) { foreach ($p in ($pathUsuario -split ';')) { if ($p.TrimEnd('\') -ieq $pastaBin.TrimEnd('\')) { $jaTem = $true } } }
  if ($jaTem) { Write-Host '  A pasta do comando ja esta no PATH.' }
  elseif ($Simular) { Say "Perguntaria (s/n) se pode acrescentar ao PATH do usuario: $pastaBin" }
  elseif (Perguntar "  Posso acrescentar $pastaBin ao PATH do seu usuario? Assim 'constancia' funciona em qualquer terminal novo.") {
    if ($pathUsuario) { $novo = $pathUsuario.TrimEnd(';') + ';' + $pastaBin } else { $novo = $pastaBin }
    Set-PathUsuario $novo
    Write-Host '  PATH atualizado. Abra um terminal novo para usar "constancia" (se nao funcionar, saia e entre de novo no Windows).'
  } else { Write-Host '  PATH nao alterado.' }
}

# 5. Servidor
Write-Host '[5/6] Iniciando o servidor e abrindo o painel'
if ($Simular) {
  Say "Reiniciaria o servidor se ja estiver rodando, iniciaria (oculto), esperaria responder em http://127.0.0.1:$porta/api/saude e abriria $urlPainel"
} else {
  $url = "http://127.0.0.1:$porta/api/saude"
  # Se ja ha um servidor (talvez de versao antiga) nessa porta, para antes de subir o novo.
  try {
    if ((Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200) {
      foreach ($c in (Get-NetTCPConnection -LocalPort $porta -State Listen -ErrorAction SilentlyContinue)) { Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue }
      Start-Sleep -Seconds 1
    }
  } catch { }
  Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList "`"$vbs`""
  $ok = $false
  for ($i = 0; $i -lt 15 -and -not $ok; $i++) {
    Start-Sleep -Seconds 1
    try { if ((Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200) { $ok = $true } } catch { }
  }
  if ($ok) {
    Write-Host "  O servidor respondeu em $url"
    Start-Process -FilePath $destinoPainel -ArgumentList $argsPainel
    Write-Host '  Painel aberto: o assistente de boas-vindas vai te guiar no primeiro uso.'
  } else {
    Write-Host '  O servidor nao respondeu em 15 s. Veja o log em .constancia\logs\constancia.log na sua pasta de dados.'
    exit 1
  }
}

# 6. Lively
Write-Host '[6/6] Falta so o papel de parede (Lively Wallpaper)'
Write-Host '  1. Instale o Lively Wallpaper (Microsoft Store ou GitHub do projeto).'
Write-Host '  2. No Lively, clique no "+" (Adicionar papel de parede) e escolha este arquivo:'
Write-Host "       $raiz\scripts\lively\wallpaper-local.html"
Write-Host '  3. Escolha o monitor principal.'
Write-Host '  4. Para o bloco "Tocando agora" aparecer, ligue a entrada do mouse para papeis de parede'
Write-Host '     (Configuracoes do Lively > Papel de parede > Entrada: Mouse).'
Write-Host ''
if ($Simular) { Write-Host '[Simulacao] Nada foi alterado.' } else { Write-Host 'Pronto! Atalho do painel: Ctrl+Alt+P.' }
