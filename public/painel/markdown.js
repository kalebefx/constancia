// Renderizador de Markdown minúsculo e seguro: escapa TODO o HTML primeiro e só depois
// gera as tags conhecidas (títulos, listas, tabelas, negrito/itálico, links http(s), código).

export function escapar(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const MARCA = '\u0000';

/** Formatação dentro de uma linha. Recebe texto JÁ escapado. */
function inline(s) {
  const codigos = [];
  let t = s.replace(/`([^`]+)`/g, (_, c) => { codigos.push(c); return `${MARCA}${codigos.length - 1}${MARCA}`; });
  t = t.replace(/\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g, (todo, txt, url) => {
    if (/^(https?:\/\/|mailto:)/i.test(url)) return `<a href="${url}" target="_blank" rel="noopener noreferrer">${txt}</a>`;
    return txt;
  });
  t = t.replace(/\*\*(?=\S)(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(?=\S)(.+?)__/g, '<strong>$1</strong>')
    .replace(/~~(?=\S)(.+?)~~/g, '<del>$1</del>')
    .replace(/(^|[^*])\*(?=\S)([^*]+?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_(?=\S)([^_]+?)_(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  t = t.replace(new RegExp(`${MARCA}(\\d+)${MARCA}`, 'g'), (_, i) => `<code>${codigos[Number(i)]}</code>`);
  return t;
}

const RE_LISTA = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const RE_SEP_TABELA = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function celulas(linha) {
  let l = linha.trim();
  if (l.startsWith('|')) l = l.slice(1);
  if (l.endsWith('|')) l = l.slice(0, -1);
  return l.split('|').map((c) => inline(c.trim()));
}

function lista(itens) {
  let i = 0;
  function nivel(base) {
    const ordenada = itens[i].ordenada;
    let html = ordenada ? '<ol>' : '<ul>';
    while (i < itens.length && itens[i].indent >= base) {
      if (itens[i].indent === base && itens[i].ordenada !== ordenada) break;
      if (itens[i].indent > base) {
        const sub = nivel(itens[i].indent);
        html = html.endsWith('</li>') ? `${html.slice(0, -5)}${sub}</li>` : html + sub;
        continue;
      }
      const it = itens[i++];
      const ck = it.tarefa ? `<span class="md-ck${it.feito ? ' on' : ''}" aria-hidden="true"></span>` : '';
      html += `<li${it.tarefa ? ' class="md-tarefa"' : ''}>${ck}${inline(it.texto)}</li>`;
    }
    return html + (ordenada ? '</ol>' : '</ul>');
  }
  let out = '';
  while (i < itens.length) out += nivel(itens[i].indent);
  return out;
}

export function renderMarkdown(fonte) {
  const linhas = String(fonte).replace(/\u0000/g, '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\t/g, '    '));
  const out = [];
  let par = [];
  const fecharPar = () => {
    if (par.length) out.push(`<p>${par.map((l) => inline(escapar(l.trim()))).join('<br>')}</p>`);
    par = [];
  };
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    if (/^\s*```/.test(l)) {
      fecharPar();
      const cod = [];
      i++;
      while (i < linhas.length && !/^\s*```/.test(linhas[i])) cod.push(linhas[i++]);
      out.push(`<pre><code>${escapar(cod.join('\n'))}</code></pre>`);
      continue;
    }
    if (!l.trim()) { fecharPar(); continue; }
    const tit = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (tit) {
      fecharPar();
      const n = tit[1].length;
      out.push(`<h${n}>${inline(escapar(tit[2]))}</h${n}>`);
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { fecharPar(); out.push('<hr>'); continue; }
    if (/^\s*>/.test(l)) {
      fecharPar();
      const cit = [];
      while (i < linhas.length && /^\s*>/.test(linhas[i])) cit.push(linhas[i++].replace(/^\s*>\s?/, ''));
      i--;
      out.push(`<blockquote>${renderMarkdown(cit.join('\n'))}</blockquote>`);
      continue;
    }
    if (l.includes('|') && i + 1 < linhas.length && RE_SEP_TABELA.test(linhas[i + 1])) {
      fecharPar();
      const cab = celulas(escapar(l));
      i += 2;
      const corpo = [];
      while (i < linhas.length && linhas[i].includes('|') && linhas[i].trim()) corpo.push(celulas(escapar(linhas[i++])));
      i--;
      out.push(`<div class="md-tabela"><table><thead><tr>${cab.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${corpo.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (RE_LISTA.test(l)) {
      fecharPar();
      const itens = [];
      while (i < linhas.length) {
        const m = RE_LISTA.exec(linhas[i]);
        if (m) {
          let texto = m[3];
          let tarefa = false;
          let feito = false;
          const t = /^\[([ xX])\]\s+(.*)$/.exec(texto);
          if (t) { tarefa = true; feito = t[1] !== ' '; texto = t[2]; }
          itens.push({ indent: m[1].length, ordenada: /\d/.test(m[2]), texto: escapar(texto), tarefa, feito });
          i++;
        } else if (linhas[i].trim() && /^\s{2,}/.test(linhas[i]) && itens.length) {
          itens[itens.length - 1].texto += ` ${escapar(linhas[i].trim())}`;
          i++;
        } else break;
      }
      i--;
      out.push(lista(itens));
      continue;
    }
    par.push(l);
  }
  fecharPar();
  return out.join('\n');
}
