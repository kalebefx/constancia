# Constância

Um painel pessoal e um papel de parede de desktop para quem programa. Roda **só no seu computador**, sem login, sem nuvem
e sem dependências (só o Node.js). Seus dados ficam numa pasta sua, em arquivos que você consegue abrir e ler.

![O painel](docs/img/painel.png)

![O wallpaper](docs/img/wallpaper.png)

## O que tem

- **Painel** (`/painel/`): Início, Hoje, Projetos, Prazos, Semana, Documentos e Aparência.
- **Wallpaper** (`/wallpaper/`): tela somente leitura, feita para o [Lively Wallpaper](https://rocksdanister.com/lively/). Mostra relógio, a grade de constância (suas contribuições no GitHub), os seus **sistemas** com status ao vivo, projetos, prazos e o que está **tocando agora**.
- **Captura rápida** (`Ctrl+K`): anote uma tarefa, prazo ou ideia em uma linha, em português, de qualquer aba.
- **Comando `constancia`**: faz o mesmo pelo terminal.
- **Revisão da semana**: o que você concluiu, o que ficou para trás e um relatório em Markdown.

## Instalação em 3 passos

Precisa de Windows 10 ou 11. O Node.js 22 ou mais novo é conferido pelo instalador (que oferece instalar pelo `winget`).

1. **Baixe** o projeto: `git clone https://github.com/kalebefx/wallpaper-Interativo.git` e depois `cd wallpaper-Interativo`, ou baixe o zip do GitHub (Code > Download ZIP) e extraia numa pasta que você não vá apagar (ex.: `C:\Programas\constancia`).
2. **Instale**: abra o PowerShell nessa pasta e rode

   ```
   powershell -ExecutionPolicy Bypass -File .\instalar.ps1
   ```

   Para só ver o que ele faria, sem mudar nada: acrescente `-Simular`.
3. **Responda o assistente de boas-vindas** que abre no navegador (veja "Primeiro uso").

O instalador:

- confere o Node (e oferece `winget install OpenJS.NodeJS.LTS`, perguntando antes);
- cria o atalho **Constância (servidor)** na inicialização do Windows, para o servidor subir sozinho e escondido;
- cria o atalho **Constância** no Menu Iniciar com a tecla global **`Ctrl+Alt+P`**, que abre o painel numa janela de app do Edge (ou no navegador padrão, se não houver Edge);
- cria o comando `constancia` em `$env:LOCALAPPDATA\Constancia\bin` e **pergunta** se pode pôr essa pasta no PATH do seu usuário (`-SemPath` pula essa pergunta);
- sobe o servidor, abre o painel e mostra os passos do Lively.

Opções: `-Simular` (só mostra), `-Remover` (desfaz tudo), `-SemPath`.

## Primeiro uso

Sem `config.json`, o servidor sobe em "modo configuração" e o painel abre um assistente de boas-vindas. Ele pergunta:

1. seu nome (para a saudação);
2. seu usuário do GitHub (opcional; é testado na hora e serve para a grade de constância);
3. a pasta de dados (padrão: `Documentos\Constância`);
4. se você quer começar **vazio** ou **com um exemplo** para conhecer o painel;
5. quais blocos aparecem no wallpaper.

Ao concluir, ele grava o `config.json`, cria a pasta de dados e leva você ao Início. Nenhum JSON para editar. Dá para refazer tudo depois em **Aparência > Configurações**.

## Lively Wallpaper

1. Instale o Lively (Microsoft Store ou GitHub do projeto).
2. No Lively, clique em **+** (Adicionar papel de parede) e escolha o arquivo `scripts\lively\wallpaper-local.html` desta pasta.
3. Escolha o monitor principal. No outro monitor, use uma imagem comum.
4. **Para o "Tocando agora" aparecer**, ligue a entrada do mouse nos papéis de parede do Lively (Configurações > Papel de parede > Entrada: Mouse). Sem isso o Lively não repassa os cliques e movimentos para a página, e os controles de mídia ficam sem resposta.

**Por que um arquivo e não o endereço?** No logon, o Lively costuma abrir antes do servidor. O `wallpaper-local.html` mostra um fundo escuro discreto enquanto espera, testa o servidor a cada 2 segundos e troca sozinho para o wallpaper de verdade quando ele responde. Se o servidor cair depois, o wallpaper continua na tela e se reconecta.

Se mudou a porta, acrescente `?porta=NUMERO` ao arquivo (ex.: `wallpaper-local.html?porta=3100`) ou troque o `3000` da linha `var porta = ...` no arquivo.

### Blocos do wallpaper

Em **Aparência > O que aparece no wallpaper** você liga ou desliga, com prévia ao vivo:

| Bloco | O que mostra |
| --- | --- |
| Relógio | Hora e data |
| Constância | Grade de contribuições do GitHub (precisa do usuário do GitHub) |
| Sistemas | Faixa com até 4 sistemas e o status de cada um |
| Projetos | Seus projetos e etapas |
| Prazos | Próximos prazos |

### Tocando agora

O bloco mostra a música ou o vídeo que está tocando, lido dos controles de mídia do Windows (os mesmos da tela de volume), então funciona com qualquer player que se registre ali, como navegadores e apps de música. Essa leitura é feita **no seu computador**, pelo servidor local, e não é enviada para lugar nenhum.

## Captura rápida (`Ctrl+K`)

Abra com `Ctrl+K` (ou `/`, fora de campos de texto) em qualquer aba, ou pelo botão **+** no topo. Escreva uma linha; enquanto digita, uma prévia mostra o que será criado. `Enter` confirma, `Esc` cancela. Depois de salvar, um aviso oferece **Desfazer**.

| Você escreve | O que cria |
| --- | --- |
| `comprar café` | tarefa para hoje |
| `revisar PR amanhã !` | tarefa para amanhã, prioridade alta |
| `estudar testes seg #meuapp` | tarefa na próxima segunda, ligada ao projeto `meuapp` |
| `prazo: lançar versão 1 15/03 #meuapp` | prazo (precisa de data e de projeto) |
| `etapa: configurar CI #meuapp` | etapa do projeto (a data, se houver, vira o prazo da etapa) |
| `ideia: app de receitas` | projeto novo com status "ideia" |
| `rotina: alongar todo dia` | tarefa recorrente (`todo dia`, `dias úteis` ou `seg qua sex`) |
| `nota: backend pronto, falta o deploy #meuapp` | substitui a nota (estado atual) do projeto |

Regras:

- **Datas**: `hoje`, `amanhã`, `depois de amanhã`, `seg` a `dom` (sempre o próximo), `dd/mm`, `dd/mm/aaaa`, `em N dias`. Sem diferenciar maiúsculas e acentos.
- **Projeto**: `#termo` casa com o id ou com o começo de uma palavra do nome. Se for ambíguo ou não existir, a prévia mostra as opções.
- **`!`** sozinho marca prioridade alta.
- O prefixo (`prazo:`, `etapa:`...) vale só no começo da linha; o resto vira o texto.
- Se faltar algo obrigatório, a prévia diz o que falta e não deixa salvar.

## Comando `constancia`

Fala com o servidor local, então tudo vai para o histórico e atualiza o painel e o wallpaper na hora. Com o servidor desligado, ele avisa e sai sem tocar em arquivo nenhum.

```
constancia "prazo: lançar versão 1 15/03 #meuapp"   captura (mesma sintaxe do Ctrl+K)
constancia hoje                                     tarefas de hoje e atrasadas
constancia prazos                                   próximos prazos
constancia projetos                                 projetos com id, status e progresso
constancia feito "café"                             conclui a tarefa que casa com o trecho
constancia feito --etapa "configurar CI" #meuapp    conclui uma etapa (ou --prazo)
constancia progresso #meuapp 40                     define o progresso (0 a 100, ou número de itens feitos)
constancia fechei #meuapp --resumo "login pronto" --progresso 40 --nota "falta o deploy"
```

- `--simular` mostra só como o texto seria interpretado, sem criar nada.
- `--json` troca a saída por JSON, para scripts e ferramentas.
- `constancia feito` nunca adivinha: se o trecho casar com zero ou mais de uma tarefa, ele lista os candidatos com o id e sai com erro.

Se você não pôs a pasta no PATH durante a instalação, chame pelo caminho completo (`& "$env:LOCALAPPDATA\Constancia\bin\constancia.cmd"` no PowerShell) ou rode a instalação de novo e responda `s`.

## Sistemas

Qualquer projeto pode ser um **sistema** (no detalhe do projeto, seção "Sistema"): descrição, fase (ideia, dev, beta, produção), endereços e repositório (`dono/nome`). Eles aparecem numa faixa discreta no wallpaper, logo abaixo da grade de constância:

- uma bolinha de status: verde (online ou local), amarela (em dev ou beta), vermelha (fora do ar);
- nome e descrição, e embaixo o detalhe: `online · 140 ms`, `em dev · S05 · commit há 1d`.

O servidor testa os endereços a cada 5 minutos (timeout de 8 s; "fora do ar" só depois de 2 falhas seguidas) e o último commit pelo GitHub a cada 30 minutos, sem token, respeitando o limite da API. Falhas de rede nunca travam o painel. Mostra até 4 sistemas e um "+N" para o resto.

## Prazos e Semana

- **Prazos** reúne as datas importantes dos seus projetos, com a lista de próximos prazos no Início e no wallpaper.
- **Semana** (a qualquer momento, em destaque no domingo) mostra o que foi concluído, tarefas adiadas 3 vezes ou mais, prazos atrasados e projetos sem nenhuma ação na semana. **Gerar relatório** cria `relatorios/AAAA-MM-DD.md` na sua pasta de dados, com o concluído por projeto, o que ficou para trás e espaços em branco para você completar. Nunca sobrescreve um relatório existente.

## Onde ficam os dados

Tudo fica na sua pasta de dados (escolhida no primeiro uso), nunca no repositório:

```
<pasta de dados>/
  dados.json            fonte de verdade (projetos, tarefas, prazos, aparência)
  registro.jsonl        histórico de ações
  LEIA-ME.md            explica a pasta (criado no primeiro uso)
  documentos/           notas .md (aba Documentos)
  relatorios/           relatórios da semana
  fotos/                galeria do wallpaper
  .constancia/          interno, não mexa
    cache/              github.json, sistemas.json
    logs/               constancia.log
    backups/            cópias antes de migrar ou de gravar sobre um arquivo quebrado
```

O `config.json` (na pasta do código, ignorado pelo git) guarda:

| Campo | Para que serve | Se ficar de fora |
| --- | --- | --- |
| `dataDir` | Pasta de dados | Definida pelo assistente de boas-vindas |
| `docsDir` | Pasta dos documentos `.md` da aba Documentos | `<dataDir>/documentos` |
| `port` | Porta do servidor | `3000` |
| `githubUser` | Usuário do GitHub (grade de constância e commits) | Vazio: nada é buscado no GitHub |
| `nome` | Como o painel te chama | Vazio: só "Boa tarde" |

As variáveis de ambiente `PAINEL_DATA_DIR` e `PAINEL_PORT` têm prioridade sobre o `config.json`.

## Privacidade

- O servidor escuta **apenas em `127.0.0.1`**: só o seu computador acessa. Não há conta, login nem telemetria.
- Requisições vindas de outros sites e tentativas de DNS rebinding são bloqueadas (checagem de Host, Origin e tipo de conteúdo).
- Seus projetos, tarefas, fotos e documentos ficam só na sua pasta de dados.
- A internet só é usada para o que **você liga**: a grade de contribuições e os commits (API pública do GitHub, sem token, só se você informar um usuário) e a checagem dos endereços dos seus sistemas. O "Tocando agora" lê o Windows localmente.
- O repositório não contém dados pessoais, e o `config.json` é ignorado pelo git.

## Atualizando

```
powershell -ExecutionPolicy Bypass -File .\atualizar.ps1
```

Se a pasta for um clone git, ele faz `git pull`; senão baixa a última versão do GitHub por cima do código (o `config.json` é preservado). Depois reinicia o servidor. Seus dados ficam fora da pasta do código e não são tocados. Use `-Simular` para só ver o que ele faria.

### Atualizando da v0.1

A v0.1 se chamava `painel-dev` e guardava tudo solto na pasta de dados (`github-cache.json`, `painel-dev.log`, `wallpaper/`, cópias `dados.json.invalido-*`). Basta atualizar e deixar o servidor subir: ele **migra sozinho** para o layout novo, sem perder nenhum arquivo, e rodar a migração de novo não faz nada. O instalador também troca o atalho antigo `painel-dev.lnk` pelo novo "Constância (servidor)".

## Desinstalando

```
powershell -ExecutionPolicy Bypass -File .\desinstalar.ps1
```

Remove os atalhos, o comando, a entrada do PATH e para o servidor. Pergunta se você quer apagar a pasta de dados (o padrão é **não**). Dá para ver antes com `-Simular`. A pasta do código não é apagada.

## Usando com o Claude Code (opcional)

Se você usa o Claude Code, dá para criar um "fechei por hoje": você diz a frase e o Claude registra o dia no painel pelo comando `constancia`. Modelo de `CLAUDE.md` pronto em [docs/claude-code.md](docs/claude-code.md).

## Problemas comuns

- **A porta 3000 está ocupada.** Se o Constância já está rodando, a segunda instância sai sozinha (normal). Se for outro programa, mude `port` no `config.json` (e use `?porta=` no arquivo do Lively). Para ver quem usa a porta: `Get-NetTCPConnection -LocalPort 3000`.
- **Banner "dados.json com erro".** O arquivo foi editado à mão e ficou com erro de sintaxe. O painel mostra os últimos dados válidos; corrija o JSON e o aviso some sozinho. Se você mudar algo antes, o arquivo quebrado é guardado em `.constancia/backups/` e nada se perde.
- **GitHub offline ou sem internet.** O wallpaper continua com relógio, projetos e prazos; a grade usa o último cache ou some. Nunca vira erro.
- **Wallpaper em branco.** Abra <http://127.0.0.1:3000/api/saude>: deve responder `{"ok":true,...}`. Confirme que o Lively aponta para o arquivo `wallpaper-local.html`, não para o endereço.
- **`Ctrl+Alt+P` não abre nada.** O atalho vem do Menu Iniciar; rode o `instalar.ps1` de novo. Alguns programas capturam essa combinação.
- **O comando `constancia` não é reconhecido.** Abra um terminal novo (o PATH só vale para terminais abertos depois) ou chame pelo caminho completo.
- **O PowerShell recusa rodar o script.** Use o comando completo com `-ExecutionPolicy Bypass`, como nos exemplos acima.

## Limitações

- Desfazer a captura de uma "ideia" arquiva o projeto criado (não o apaga): ele some das listas, mas continua no `dados.json`.

## Desenvolvimento e contribuições

`npm start` sobe o servidor, `npm test` roda os testes (`node --test`). Veja o [CONTRIBUTING.md](CONTRIBUTING.md) e o [CHANGELOG.md](CHANGELOG.md). Licença [MIT](LICENSE).
