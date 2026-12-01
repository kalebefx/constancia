# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/).

## [0.2.0] - 2026-12-01

Primeira versão pensada para outras pessoas usarem.

### Novidades
- Nome do projeto: **Constância**.
- Captura rápida (`Ctrl+K` ou `/`) em qualquer aba, com escrita natural em português e prévia antes de salvar.
- Comando de terminal `constancia` (captura, `hoje`, `prazos`, `projetos`, `feito`, `progresso`, `fechei`), que usa as mesmas operações validadas do painel.
- Sistemas: qualquer projeto pode virar um "sistema" (fase, endereços, repositório) e aparece numa faixa com status ao vivo no wallpaper.
- Blocos do wallpaper ligáveis e desligáveis (relógio, constância, sistemas, projetos, prazos).
- Tela "Semana" e relatório semanal em Markdown (`relatorios/AAAA-MM-DD.md`).
- "Tocando agora": mídia que está tocando no Windows, no wallpaper.
- Assistente de boas-vindas no primeiro uso (sem editar JSON).
- Nova pasta de dados organizada (`documentos/`, `relatorios/`, `fotos/`, `.constancia/`) e campo `docsDir` no `config.json`.
- Instalador (`instalar.ps1`), atualizador (`atualizar.ps1`) e desinstalador (`desinstalar.ps1`), com atalho global `Ctrl+Alt+P`.
- Repositório pronto para a comunidade: licença MIT, guia de contribuição, modelos de issue e CI.

### Mudanças
- "Metas" virou **Prazos** em todo o painel (os dados continuam em `prazos`).
- Tarefas, etapas e prazos guardam a data de conclusão (`feitaEm`/`feitoEm`).
- O servidor migra sozinho a pasta de dados da v0.1 para o novo layout, sem perder arquivos.

### Correções
- Trocar de aba fecha a gaveta do projeto.

## [0.1.0] - 2026-11-29

- Painel local (Início, Hoje, Projetos, Metas, Documentos, Aparência) e wallpaper para o Lively.
- Dados em `dados.json` com histórico em `registro.jsonl`, gravação atômica e proteção contra arquivo quebrado.
- Grade de contribuições do GitHub (opcional) e galeria de fotos.
- Servidor só em `127.0.0.1`, sem dependências.
