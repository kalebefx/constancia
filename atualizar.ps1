<#
.SYNOPSIS
  Atualiza o Constancia para a ultima versao e reinicia o servidor.
.DESCRIPTION
  Se a pasta for um clone git, faz "git pull". Senao, baixa o zip da ultima versao
  do GitHub e copia por cima do codigo. Seus dados ficam fora da pasta do codigo
  (e o config.json e preservado), entao nada se perde.
  -Simular      so mostra o que seria feito, sem alterar nada.
  -Repositorio  "dono/nome" no GitHub (padrao: o campo repository do package.json).
#>
param(
  [switch]$Simular,
  [string]$Repositorio = ''
)
$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }

$raiz = $PSScriptRoot
$vbs = Join-Path $raiz 'scripts\iniciar-oculto.vbs'

function Say([string]$t) { if ($Simular) { Write-Host "[Simulacao] $t" } else { Write-Host $t } }

$porta = 3000
if ($env:PAINEL_PORT -and [int]::TryParse($env:PAINEL_PORT, [ref]$null) -and [int]$env:PAINEL_PORT -gt 0 -and [int]$env:PAINEL_PORT -lt 65536) { $porta = [int]$env:PAINEL_PORT }
else {
  $arq = Join-Path $raiz 'config.json'
  if (Test-Path -LiteralPath $arq) {
    try {
      $c = Get-Content -LiteralPath $arq -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($c.port -and [int]$c.port -gt 0 -and [int]$c.port -lt 65536) { $porta = [int]$c.port }
    } catch { }
  }
}

function Stop-Servidor {
  if ($Simular) { return }
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$porta/api/saude" -UseBasicParsing -TimeoutSec 2
    if ($r.StatusCode -eq 200) {
      foreach ($c in (Get-NetTCPConnection -LocalPort $porta -State Listen -ErrorAction SilentlyContinue)) { Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue }
      Start-Sleep -Seconds 1
    }
  } catch { }
}

Write-Host '== Atualizando o Constancia =='
$ehGit = Test-Path -LiteralPath (Join-Path $raiz '.git')

if ($ehGit) {
  Write-Host 'Clone git detectado: usando git pull.'
  if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Write-Host 'Erro: o git nao esta instalado.'; exit 1 }
  Say "Rodaria: git -C `"$raiz`" pull --ff-only"
  Say 'Pararia o servidor antes e o iniciaria de novo depois.'
  if (-not $Simular) {
    Stop-Servidor
    & git -C $raiz pull --ff-only
    $codigo = $LASTEXITCODE
    Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList "`"$vbs`""
    if ($codigo -ne 0) { Write-Host 'O git pull falhou (alteracoes locais ou sem internet?). O servidor foi reiniciado com o codigo atual.'; exit $codigo }
  }
} else {
  if (-not $Repositorio) {
    try {
      $pkg = Get-Content -LiteralPath (Join-Path $raiz 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($pkg.repository -is [string]) { $u = $pkg.repository } else { $u = [string]$pkg.repository.url }
      if ($u -match 'github\.com[/:]([^/]+/[^/]+?)(?:\.git)?/?$') { $Repositorio = $Matches[1] }
    } catch { }
  }
  if (-not $Repositorio -or $Repositorio -match '^OWNER/') {
    Write-Host 'Erro: nao sei de qual repositorio baixar. Use: .\atualizar.ps1 -Repositorio dono/nome'
    exit 1
  }
  $zipUrl = "https://github.com/$Repositorio/archive/refs/heads/main.zip"
  Write-Host 'Pasta sem git: baixando a ultima versao.'
  Say "Baixaria $zipUrl"
  Say "Copiaria por cima de $raiz (sem mexer em config.json, .git e node_modules)"
  Say 'Pararia o servidor antes e o iniciaria de novo depois.'
  if (-not $Simular) {
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ('constancia-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null
    try {
      $zip = Join-Path $tmp 'novo.zip'
      Invoke-WebRequest -Uri $zipUrl -OutFile $zip -UseBasicParsing
      $extraido = Join-Path $tmp 'x'
      Expand-Archive -LiteralPath $zip -DestinationPath $extraido -Force
      $origem = Get-ChildItem -LiteralPath $extraido -Directory | Select-Object -First 1
      if (-not $origem -or -not (Test-Path -LiteralPath (Join-Path $origem.FullName 'src\server.js'))) { throw 'O zip baixado nao parece o Constancia.' }
      Stop-Servidor
      # 1) Copia tudo por cima. Se falhar, o erro para o script aqui e nada foi apagado.
      foreach ($item in (Get-ChildItem -LiteralPath $origem.FullName -Force)) {
        if ($item.Name -in @('config.json', '.git', 'node_modules')) { continue }
        Copy-Item -LiteralPath $item.FullName -Destination $raiz -Recurse -Force
      }
      # 2) So depois da copia: apaga arquivos que existem aqui em src/public/scripts mas nao na versao nova.
      foreach ($sub in @('src', 'public', 'scripts')) {
        $velha = Join-Path $raiz $sub
        $nova = Join-Path $origem.FullName $sub
        if (-not ((Test-Path -LiteralPath $velha) -and (Test-Path -LiteralPath $nova))) { continue }
        $baseVelha = (Get-Item -LiteralPath $velha).FullName.TrimEnd('\')
        foreach ($arq in (Get-ChildItem -LiteralPath $velha -Recurse -File -Force)) {
          $rel = $arq.FullName.Substring($baseVelha.Length).TrimStart('\')
          if (-not (Test-Path -LiteralPath (Join-Path $nova $rel))) { Remove-Item -LiteralPath $arq.FullName -Force; Write-Host "  Removido (nao existe mais na nova versao): $sub\$rel" }
        }
      }
    } finally { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
    Start-Process -FilePath (Join-Path $env:WINDIR 'System32\wscript.exe') -ArgumentList "`"$vbs`""
  }
}

if ($Simular) { Write-Host '[Simulacao] Nada foi alterado.' }
else { Write-Host 'Pronto. O servidor foi reiniciado; seus dados continuam como estavam.' }
