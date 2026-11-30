# painel-dev

Um painel pessoal que roda só no seu computador, mais um papel de parede de desktop
que mostra o que importa (relógio, projetos, prazos, contribuições do GitHub).
Não tem dependências: só o Node.js.

## O que é

Um servidor local (`http://127.0.0.1:3000`) com duas telas:

- **Painel** (`/painel/`), com as abas: **Início**, **Hoje**, **Projetos**, **Metas**, **Documentos** e **Aparência**.
- **Wallpaper** (`/wallpaper/`): tela somente leitura, feita para ser exibida como papel de parede pelo Lively Wallpaper.

## Requisitos

- Windows 10 ou 11
- Node.js 24 ou mais novo (`node --version` para conferir)

## Configuração inicial

1. Copie `config.example.json` para `config.json` (ele não vai para o git) e ajuste:

   ```json
   {
     "dataDir": "C:\\Users\\SEU_USUARIO\\Desktop\\Assistente Pessoal",
     "port": 3000,
     "githubUser": "seu-usuario-github",
     "nome": "Seu nome"
   }
   ```

   | Campo | Para que serve | Se ficar de fora |
   | --- | --- | --- |
   | `dataDir` | Pasta onde ficam seus dados (veja "Onde ficam os dados"). | `Desktop\Assistente Pessoal` dentro da sua pasta de usuário. |
   | `port` | Porta do servidor. | `3000` |
   | `githubUser` | Seu usuário do GitHub, para a grade de contribuições do wallpaper. | Vazio: o bloco do GitHub fica desligado e nada é buscado na internet. |
   | `nome` | Como o painel te chama ("Boa tarde, Maria", marca `~/maria`). | Vazio: só "Boa tarde" e marca `~/painel`. |

   Em JSON, cada barra invertida precisa ser escrita duas vezes (`\\`); também funcionam barras normais (`C:/Users/SEU_USUARIO/...`).

2. Crie os dados iniciais (só se ainda não existir `dados.json`; o comando se recusa a sobrescrever):

   ```
   npm run seed
   ```

   Ele grava um **exemplo genérico** (um "Projeto Exemplo", "Estudos", um projeto aguardando, uma ideia,
   uma tarefa de hoje, uma recorrente e alguns prazos) só para você conhecer o painel. Edite ou apague à vontade.

3. Inicie o servidor:

   ```
   npm start
   ```

   Abra <http://127.0.0.1:3000/painel/> no navegador.

4. Para rodar os testes:

   ```
   npm test
   ```

## Iniciar junto com o Windows

O script `scripts/instalar-inicializacao.ps1` cria um atalho na pasta Inicializar do Windows
que roda o servidor escondido (sem janela). Rode no PowerShell, na pasta do projeto:

```
powershell -ExecutionPolicy Bypass -File scripts/instalar-inicializacao.ps1
```

Opções:

| Opção | O que faz |
| --- | --- |
| (nenhuma) | Cria o atalho `painel-dev.lnk` (se já existir, é recriado). |
| `-Remover` | Apaga o atalho. |
| `-Simular` | Só mostra o que faria, sem alterar nada. |
| `-IniciarAgora` | Além de criar o atalho, inicia o servidor agora e testa se ele respondeu (até 10 s). |

Para parar o servidor manualmente, rode no PowerShell (troque 3000 se mudou a porta):

```
Get-NetTCPConnection -LocalPort 3000 | ForEach-Object { Stop-Process -Id $_.OwningProcess }
```

Isso encerra só o processo que usa a porta do painel (e não todos os `node` abertos).

## Lively Wallpaper, passo a passo

1. Instale o **Lively Wallpaper** pela Microsoft Store (ou baixe no GitHub do projeto).
2. Abra o Lively e clique em **Adicionar papel de parede** (o botão "+").
3. Escolha **arquivo** e selecione `scripts\lively\wallpaper-local.html` (dentro da pasta deste projeto).
4. Escolha o **monitor principal** quando o Lively perguntar onde aplicar.
5. No segundo monitor, use uma imagem comum (papel de parede normal do Windows ou uma imagem no próprio Lively).

**Por que um arquivo e não o endereço?** No logon, o Lively costuma abrir antes de o servidor subir.
Com o endereço `http://127.0.0.1:3000/wallpaper/` direto, ele mostraria uma página de erro e ficaria assim.
O `wallpaper-local.html` funciona sem o servidor: mostra o mesmo fundo escuro (com um discreto
"aguardando o painel…") e testa o servidor a cada 2 segundos; quando ele responde, troca sozinho para o
wallpaper de verdade. Se o servidor cair depois, o wallpaper continua na tela e se reconecta sozinho
(tenta de novo com intervalos crescentes).

Se você mudou a porta, o arquivo aceita `?porta=NUMERO` no fim (ex.: `wallpaper-local.html?porta=3100`).
Se o Lively não deixar acrescentar isso ao arquivo, abra o `wallpaper-local.html` num editor de texto e troque
o `3000` da linha `var porta = ...` pela sua porta.

## "Fechei por hoje"

Existe um `CLAUDE.md` na pasta `Desktop\Projetos`. Ele diz a qualquer sessão do Claude aberta
dentro de um projeto que, quando você disser "fechei por hoje", ela deve:

1. atualizar o acompanhamento do próprio projeto;
2. atualizar o projeto no `dados.json` (progresso, etapas, prazos, nota);
3. anotar uma linha no `registro.jsonl`.

Assim o painel e o wallpaper refletem o trabalho do dia sem você abrir o painel para editar.
O servidor percebe a mudança no arquivo e atualiza as telas sozinho.

## Onde ficam os dados

Tudo fica na pasta `dataDir`, nunca no repositório:

- `dados.json`: projetos, tarefas, prazos, recorrentes e aparência;
- `registro.jsonl`: histórico de operações, uma linha por ação;
- `github-cache.json`: último resultado das contribuições do GitHub;
- `wallpaper/`: as fotos da galeria da aba Aparência (várias fotos; o wallpaper usa a selecionada
  ou troca sozinho entre elas, todo dia ou a cada hora, se a troca automática estiver ligada);
- `painel-dev.log`: avisos e erros do servidor (inclusive quando ele roda escondido, sem janela);
- `dados.json.invalido-AAAAMMDD-HHMMSS`: cópias de segurança de um `dados.json` com erro (veja abaixo);
- seus documentos `.md`, listados na aba Documentos.

Variáveis de ambiente `PAINEL_DATA_DIR` e `PAINEL_PORT` têm prioridade sobre o `config.json`.

## Problemas comuns

- **A porta 3000 está ocupada.** Se o painel já está rodando, a segunda instância sai sozinha (isso é normal).
  Se for outro programa, mude `port` no `config.json` e use `?porta=` no arquivo do Lively.
  Para ver quem usa a porta: `Get-NetTCPConnection -LocalPort 3000`.
- **Banner "dados.json com erro".** O arquivo foi editado à mão e ficou com erro de sintaxe. O painel continua mostrando
  os últimos dados válidos. Corrija o JSON e salve; o aviso some sozinho. Se você fizer uma mudança no painel antes
  de corrigir, ele grava os dados mostrados, mas antes guarda uma cópia do arquivo quebrado como
  `dados.json.invalido-AAAAMMDD-HHMMSS` na mesma pasta, então nada do que você digitou se perde.
  Detalhes em `painel-dev.log`.
- **Banner "dados.json não encontrado em …".** A pasta do `dataDir` está errada ou ainda não tem dados.
  Confira o `config.json` ou rode `npm run seed`. Enquanto isso o painel não grava nada (para não criar uma pasta vazia
  no lugar errado). Se a pasta aparecer depois (por exemplo, um disco que demorou a montar), o servidor percebe
  sozinho em até 10 segundos.
- **GitHub offline ou sem internet.** O wallpaper continua mostrando relógio, projetos e prazos; a grade de contribuições
  usa o último cache ou simplesmente não aparece. Nunca vira erro. Depois de uma falha, o servidor tenta de novo em
  10 minutos. Com `githubUser` vazio, a grade não aparece e nada é buscado.
- **Wallpaper em branco.** Confira se o servidor está no ar: abra <http://127.0.0.1:3000/api/saude>.
  Deve responder `{"ok":true,...}`. Se o Lively aponta para o endereço em vez do arquivo `wallpaper-local.html`,
  troque para o arquivo (veja a seção do Lively).

## Segurança e privacidade

O servidor escuta apenas em `127.0.0.1`, então só o seu computador acessa. Requisições vindas de outros sites
(mesma origem apenas) e tentativas de DNS rebinding são bloqueadas.

O repositório não contém dados pessoais: seus projetos, tarefas, fotos, documentos e o cache do GitHub ficam só na
pasta `dataDir`, e o `config.json` (com seu nome, usuário do GitHub e caminho da pasta) é ignorado pelo git.
O `npm run seed` grava apenas o exemplo genérico.
