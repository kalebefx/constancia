# Contribuindo com o Constância

Obrigado por querer ajudar! Este guia é curto de propósito.

## Princípios do projeto

- **Sem dependências npm.** Só o Node.js (22 ou mais novo). Se parece que precisa de um pacote, provavelmente dá para fazer em poucas linhas.
- **Tudo local.** O servidor escuta só em `127.0.0.1`, sem login, e os dados ficam na pasta do usuário. Rede só para o que o usuário ligou (GitHub, checagem de sistemas).
- **Português do Brasil** para tudo que o usuário lê (interface, mensagens, README).
- **Nada pessoal no repositório.** Exemplos sempre genéricos.
- **Leve.** Nada de checagem que pese no PC ou trave o servidor.

## Rodando em desenvolvimento

```powershell
git clone https://github.com/kalebefx/wallpaper-Interativo
cd wallpaper-Interativo
npm start        # http://127.0.0.1:3000/painel/
npm test         # node --test
```

Na primeira vez o servidor sobe em "modo configuração" e o painel abre o assistente de boas-vindas (escolha "começar com exemplo"). Se preferir, crie o `config.json` à mão, na raiz do projeto, e rode `npm run seed` para gravar os dados de exemplo:

```json
{ "dataDir": "C:/temp/constancia-teste", "port": 3990, "githubUser": "", "nome": "Teste" }
```

Use uma pasta de dados de teste (`PAINEL_DATA_DIR`) e outra porta (`PAINEL_PORT`) para não misturar com seus dados reais:

```powershell
$env:PAINEL_DATA_DIR = 'C:\temp\constancia-teste'
$env:PAINEL_PORT = '3990'
npm start
```

## Mapa do código

| Pasta | O que tem |
| --- | --- |
| `src/` | Servidor, operações validadas (`ops`), captura rápida, sistemas, semana, migração do layout |
| `public/painel/` | Painel (HTML, CSS e JS puro) |
| `public/wallpaper/` | Wallpaper somente leitura |
| `scripts/` | Comando `constancia`, seed, arquivos do Lively e do Windows |
| `test/` | Testes com `node:test` |

Regra de ouro: **toda mudança de dados passa pelas operações** de `src/` (painel, comando e captura usam as mesmas). Nunca grave no `dados.json` por outro caminho. Datas do dia usam `src/dates.js` (data local, nunca `toISOString` para dias). Gravações são atômicas.

## Antes de abrir um pull request

1. `node --test` passa.
2. Mudança de comportamento tem teste novo.
3. Scripts `.ps1` ficam **só em ASCII** (compatível com o PowerShell 5.1) e todo script de instalação aceita `-Simular`.
4. Sem dados pessoais, caminhos seus ou URLs de sistemas seus.
5. Commits em português, no estilo Conventional Commits: `feat(captura): aceita "em 3 dias"`, `fix(wallpaper): ...`, `docs: ...`.
6. Atualize o `CHANGELOG.md` se a mudança for visível para o usuário.

## Reportando problemas

Use os modelos em "Issues". Para bugs, diga a versão do Windows e do Node e, se puder, cole o log (`.constancia/logs/constancia.log`) sem informações pessoais.
