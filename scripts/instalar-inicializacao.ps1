<#
.SYNOPSIS
  Compatibilidade: use o instalar.ps1 na raiz do projeto.
.DESCRIPTION
  Repassa -Simular e -Remover para o instalar.ps1 (que cria a inicializacao, o atalho e o comando).
#>
param(
  [switch]$Remover,
  [switch]$Simular,
  [switch]$IniciarAgora
)
$alvo = Join-Path (Split-Path -Parent $PSScriptRoot) 'instalar.ps1'
$repasse = @{}
if ($Remover) { $repasse['Remover'] = $true }
if ($Simular) { $repasse['Simular'] = $true }
& $alvo @repasse
exit $LASTEXITCODE
