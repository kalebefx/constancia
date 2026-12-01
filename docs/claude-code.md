# Usando o Constância com o Claude Code (opcional)

O Constância funciona sozinho. Se você usa o [Claude Code](https://claude.com/claude-code) para programar, dá para
fazer o "fechei por hoje": ao terminar o dia, você diz uma frase e o Claude atualiza o projeto no painel
(progresso, nota, histórico), sem você abrir nada.

Isso usa o comando `constancia` (veja o README). Ele passa pelas mesmas regras do painel, então o Claude **não
precisa editar o `dados.json` à mão** (e não corre o risco de quebrar o arquivo).

## Como configurar

1. Instale o Constância e confira que o comando funciona num terminal novo: `constancia projetos`.
   O servidor precisa estar rodando (ele sobe sozinho com o Windows).
2. Na pasta onde ficam seus projetos, crie um `CLAUDE.md` (o Claude Code lê esse arquivo ao abrir uma sessão ali dentro).
   Um modelo para copiar:

```markdown
# Meus projetos: regras comuns

## "Fechei por hoje"

Quando eu disser "fechei por hoje" (ou algo equivalente, como "encerrei por hoje"), faça:

1. Atualize o acompanhamento do próprio projeto, se ele tiver um (cronograma, changelog, notas).
2. Registre no Constância, com o comando `constancia` (nunca edite o dados.json à mão):

   constancia fechei #<id-do-projeto> --resumo "<o que foi feito hoje, em uma frase>" [--progresso N] [--nota "<estado atual em 1 a 3 frases>"]

   - `--progresso` só se o progresso mudou (projeto de contagem: número de itens feitos; manual: 0 a 100).
   - `--nota` só se o estado atual mudou.
3. Se alguma tarefa ou prazo foi concluído hoje: `constancia feito "<trecho do texto>"`
   (ou `--etapa` / `--prazo` junto com `#<id-do-projeto>`).
4. Responda com um resumo curto do que foi atualizado.

Se o comando disser que o servidor não está rodando, avise-me em vez de tentar editar arquivos.

## Outros comandos úteis

- `constancia projetos`: lista ids, status e progresso (use para achar o id certo).
- `constancia hoje` e `constancia prazos`: o que está pendente.
- `constancia "texto"`: captura rápida (ex.: `constancia "prazo: entregar relatório sexta #meuapp !"`).
- Use `--json` para saída legível por máquina e `--simular` para só ver como o texto seria interpretado.
```

3. Troque `<id-do-projeto>` pelo `id` real (rode `constancia projetos` para ver) ou deixe o Claude descobrir por esse comando.

## Dicas

- Dê um `id` curto e estável aos projetos (ex.: `meuapp`). O `#id` na captura e no comando casa por id ou pelo começo do nome.
- O `CLAUDE.md` da pasta vale para todos os projetos dentro dela; cada projeto pode ter o seu próprio, com as regras do acompanhamento dele.
- Se o Claude errar um id, o comando recusa e lista as opções: nada é gravado pela metade.
