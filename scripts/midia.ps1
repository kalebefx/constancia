# Ajudante de midia (Windows): le a sessao de midia atual (SMTC) e aceita comandos.
# Protocolo: uma linha JSON por mensagem. Saida: {"tipo":"estado",...} | {"tipo":"ok"|"erro","msg":...}
# Entrada: {"cmd":"tocarPausar"|"proxima"|"anterior","id":N}. Encerra quando a entrada padrao fecha.
# Somente ASCII neste arquivo; textos nao ASCII saem como \uXXXX.
$ErrorActionPreference = 'Stop'
$MaxCapa = 300KB

function Out-Linha($obj) {
  $json = ConvertTo-Json -InputObject $obj -Compress -Depth 4
  $json = [regex]::Replace($json, '[^\x00-\x7F]', { param($m) '\u{0:x4}' -f [int][char]$m.Value })
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}

try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  $null = [Windows.Storage.Streams.IRandomAccessStreamReference, Windows.Storage.Streams, ContentType = WindowsRuntime]
  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]
} catch {
  Out-Linha @{ tipo = 'erro'; msg = 'WinRT indisponivel' }
  exit 1
}

function Await($op, [Type]$tipo) {
  $t = $asTask.MakeGenericMethod($tipo).Invoke($null, @($op))
  if (-not $t.Wait(5000)) { throw 'tempo esgotado' }
  return $t.Result
}

try {
  $gerente = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
} catch {
  Out-Linha @{ tipo = 'erro'; msg = 'sem gerenciador de midia' }
  exit 1
}

function Ler-Capa($props) {
  try {
    if ($null -eq $props.Thumbnail) { return $null }
    $flux = Await ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    try {
      if ($flux.Size -le 0 -or $flux.Size -gt $MaxCapa) { return $null }
      $ler = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($flux)
      $ms = New-Object System.IO.MemoryStream
      $ler.CopyTo($ms)
      return [Convert]::ToBase64String($ms.ToArray())
    } finally { $flux.Dispose() }
  } catch { return $null }
}

$ultimaChave = $null
$ultimaFaixa = $null
$ultimoPos = 0.0
$ultimoEm = [DateTime]::UtcNow
$ultimoTocando = $false
$tentativasCapa = 0
$primeira = $true

function Montar-Estado() {
  $s = $gerente.GetCurrentSession()
  if ($null -eq $s) { return @{ vazio = $true } }
  $props = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  $pb = $s.GetPlaybackInfo()
  $tl = $s.GetTimelineProperties()
  $tocando = ($pb.PlaybackStatus -eq [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionPlaybackStatus]::Playing)
  $dur = [Math]::Max(0.0, ($tl.EndTime - $tl.StartTime).TotalSeconds)
  $pos = ($tl.Position - $tl.StartTime).TotalSeconds
  if ($tocando -and $tl.LastUpdatedTime.Year -ge 2000) {
    $delta = ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime).TotalSeconds
    if ($delta -gt 0) { $pos += $delta }
  }
  if ($pos -lt 0) { $pos = 0.0 }
  if ($dur -gt 0 -and $pos -gt $dur) { $pos = $dur }
  return @{ vazio = $false; sessao = $s; props = $props; app = [string]$s.SourceAppUserModelId; titulo = [string]$props.Title; artista = [string]$props.Artist; album = [string]$props.AlbumTitle; tocando = $tocando; pos = [Math]::Round($pos, 1); dur = [Math]::Round($dur, 1) }
}

function Verificar() {
  $e = Montar-Estado
  if ($e.vazio) {
    $chave = 'vazio'
    if ($chave -ne $script:ultimaChave) {
      $script:ultimaChave = $chave; $script:ultimaFaixa = $null; $script:tentativasCapa = 0
      Out-Linha @{ tipo = 'estado'; app = $null; titulo = $null; artista = $null; album = $null; tocando = $false; posicaoS = 0; duracaoS = 0; capa = $null }
    }
    return
  }
  $faixa = '{0}|{1}|{2}|{3}' -f $e.app, $e.titulo, $e.artista, $e.album
  $chave = '{0}|{1}|{2}' -f $faixa, $e.tocando, $e.dur
  $agora = [DateTime]::UtcNow
  $esperado = $script:ultimoPos
  if ($script:ultimoTocando) { $esperado += ($agora - $script:ultimoEm).TotalSeconds }
  $salto = [Math]::Abs($e.pos - $esperado) -gt 2.5
  $novaFaixa = ($faixa -ne $script:ultimaFaixa)
  $capa = $null
  $mandaCapa = $false
  if ($novaFaixa) { $script:tentativasCapa = 0 }
  if ($novaFaixa -or ($script:tentativasCapa -gt 0 -and $script:tentativasCapa -lt 4)) {
    $capa = Ler-Capa $e.props
    $script:tentativasCapa++
    if ($null -ne $capa) { $mandaCapa = $true; $script:tentativasCapa = 0 } elseif ($novaFaixa) { $mandaCapa = $true }
  }
  if ($chave -ne $script:ultimaChave -or $salto -or $mandaCapa) {
    $msg = @{ tipo = 'estado'; app = $e.app; titulo = $e.titulo; artista = $e.artista; album = $e.album; tocando = $e.tocando; posicaoS = $e.pos; duracaoS = $e.dur }
    if ($mandaCapa) { $msg.capa = $capa }
    Out-Linha $msg
    $script:ultimaChave = $chave; $script:ultimaFaixa = $faixa
    $script:ultimoPos = $e.pos; $script:ultimoEm = $agora; $script:ultimoTocando = $e.tocando
  }
}

function Comando($linha) {
  $id = $null
  try {
    $c = $linha | ConvertFrom-Json
    $id = $c.id
    $s = $gerente.GetCurrentSession()
    if ($null -eq $s) { Out-Linha @{ tipo = 'erro'; id = $id; msg = 'nada tocando' }; return }
    switch ([string]$c.cmd) {
      'tocarPausar' { $r = Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
      'proxima' { $r = Await ($s.TrySkipNextAsync()) ([bool]) }
      'anterior' { $r = Await ($s.TrySkipPreviousAsync()) ([bool]) }
      default { Out-Linha @{ tipo = 'erro'; id = $id; msg = 'comando desconhecido' }; return }
    }
    if ($r) { Out-Linha @{ tipo = 'ok'; id = $id; msg = 'feito' } } else { Out-Linha @{ tipo = 'erro'; id = $id; msg = 'o player recusou o comando' } }
    $script:ultimaChave = $null
  } catch {
    Out-Linha @{ tipo = 'erro'; id = $id; msg = 'falha ao executar o comando' }
  }
}

# Leitura da entrada padrao sem bloquear: ReadAsync em bytes, linhas montadas aqui.
$entrada = [Console]::OpenStandardInput()
$buf = New-Object byte[] 4096
$utf8 = New-Object System.Text.UTF8Encoding($false)
$acum = New-Object System.IO.MemoryStream
$leitor = $entrada.ReadAsync($buf, 0, $buf.Length)
$proximaChecagem = [DateTime]::UtcNow
$proximoVivo = [DateTime]::UtcNow.AddSeconds(20)
$fim = $false
while (-not $fim) {
  if ($leitor.IsCompleted) {
    $n = 0
    if (-not $leitor.IsFaulted) { $n = $leitor.Result }
    if ($n -le 0) { break }
    for ($i = 0; $i -lt $n; $i++) {
      if ($buf[$i] -eq 10) {
        $linha = $utf8.GetString($acum.ToArray()).Trim()
        $acum.SetLength(0)
        if ($linha.Length -gt 0) { Comando $linha }
      } else { $acum.WriteByte($buf[$i]) }
    }
    $leitor = $entrada.ReadAsync($buf, 0, $buf.Length)
    continue
  }
  if ([DateTime]::UtcNow -ge $proximaChecagem) {
    try { Verificar } catch { if ($env:MIDIA_DEBUG) { [Console]::Error.WriteLine($_.ToString()) } }
    $proximaChecagem = [DateTime]::UtcNow.AddSeconds(1)
  }
  if ([DateTime]::UtcNow -ge $proximoVivo) {
    Out-Linha @{ tipo = 'vivo' }
    $proximoVivo = [DateTime]::UtcNow.AddSeconds(20)
  }
  Start-Sleep -Milliseconds 100
}
