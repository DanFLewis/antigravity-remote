export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeUrl(raw) {
  const trimmed = String(raw ?? '').trim();
  if (/^(https?:|mailto:)/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function renderInline(raw) {
  let text = String(raw ?? '');
  const tokens = [];
  const hold = (html) => {
    const idx = tokens.length;
    tokens.push(html);
    return `\u0000T${idx}\u0000`;
  };

  // 1. Inline code spans first so inner markdown/URLs stay literal
  text = text.replace(/`([^`\n]+)`/g, (_m, code) => hold(`<code>${escapeHtml(code)}</code>`));

  // 2. Markdown links [label](url)
  text = text.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (full, label, href) => {
    const safe = sanitizeUrl(href);
    if (!safe) {
      const trimmedHref = String(href).trim();
      if (/^file:/i.test(trimmedHref)) {
        return hold(
          `<button type="button" class="md-inline-link" data-open-file="${escapeHtml(trimmedHref)}" title="${escapeHtml(trimmedHref)}">${escapeHtml(label)}</button>`
        );
      }
      if (/^conversation:\/\//i.test(trimmedHref)) {
        const convId = trimmedHref.replace(/^conversation:\/\//i, '').trim();
        return hold(
          `<button type="button" class="md-inline-link" data-open-chat="${escapeHtml(convId)}">${escapeHtml(label)}</button>`
        );
      }
      return full;
    }
    return hold(
      `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
    );
  });

  // 3. Bare http(s) URLs (trimming trailing punctuation)
  text = text.replace(/https?:\/\/[^\s<>()]+/gi, (match) => {
    let url = match;
    let trailing = '';
    while (/[.,;:!?)]$/.test(url)) {
      trailing = url.slice(-1) + trailing;
      url = url.slice(0, -1);
    }
    const safe = sanitizeUrl(url);
    if (!safe) return match;
    return (
      hold(
        `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`
      ) + escapeHtml(trailing)
    );
  });

  // Escape remaining text before formatting emphasis
  text = escapeHtml(text);

  // 4. Bold + italic, bold, italic, strikethrough
  text = text.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^\w])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  text = text.replace(/(^|[^\w])_([^_\n]+)_(?=[^\w]|$)/g, '$1<em>$2</em>');
  text = text.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');

  // Restore placeholders
  return text.replace(/\u0000T(\d+)\u0000/g, (_m, idx) => tokens[Number(idx)] ?? '');
}

function isTableDivider(line) {
  return /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/.test(line);
}

function splitTableRow(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

export function renderMarkdown(source) {
  const lines = String(source ?? '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fence = line.match(/^(`{3,}|~{3,})\s*([^\s`]*)\s*$/);
    if (fence) {
      const marker = fence[1][0];
      const markerLen = fence[1].length;
      const lang = fence[2] || 'code';
      const codeLines = [];
      i += 1;
      while (i < lines.length) {
        const closeRe = new RegExp(`^${marker}{${markerLen},}\\s*$`);
        if (closeRe.test(lines[i])) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      const codeText = codeLines.join('\n');
      out.push(
        `<div class="md-code-wrap"><div class="md-code-head"><span>${escapeHtml(lang)}</span><button type="button" class="md-code-copy" data-copy-code="1">Copy</button></div><pre><code>${escapeHtml(codeText)}</code></pre></div>`
      );
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      out.push('<hr />');
      i += 1;
      continue;
    }

    // Headings
    const heading = line.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // Table
    if (i + 1 < lines.length && line.includes('|') && isTableDivider(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map((r) => `<tr>${headers.map((_, idx) => `<td>${renderInline(r[idx] ?? '')}</td>`).join('')}</tr>`)
        .join('')}</tbody>`;
      out.push(`<div class="md-table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote / GitHub alert
    if (/^\s*>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      const alertMatch = quoteLines[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/);
      if (alertMatch) {
        const label = alertMatch[1];
        const rest = [alertMatch[2], ...quoteLines.slice(1)].filter(Boolean).join('\n');
        out.push(`<blockquote><strong>${escapeHtml(label)}</strong><br />${renderInline(rest).replace(/\n/g, '<br />')}</blockquote>`);
      } else {
        out.push(`<blockquote>${quoteLines.map((l) => renderInline(l)).join('<br />')}</blockquote>`);
      }
      continue;
    }

    // Unordered or ordered list
    const bulletMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);
    const orderedMatch = line.match(/^(\s*)\d+\.\s+(.+)$/);
    if (bulletMatch || orderedMatch) {
      const tag = orderedMatch ? 'ol' : 'ul';
      const items = [];
      while (i < lines.length) {
        const bm = lines[i].match(/^(\s*)[-*+]\s+(.+)$/);
        const om = lines[i].match(/^(\s*)\d+\.\s+(.+)$/);
        if ((tag === 'ul' && bm) || (tag === 'ol' && om)) {
          const content = tag === 'ul' ? bm[2] : om[2];
          items.push(content);
          i += 1;
        } else if (/^\s{2,}\S/.test(lines[i]) && items.length > 0) {
          items[items.length - 1] += '\n' + lines[i].trim();
          i += 1;
        } else {
          break;
        }
      }
      out.push(
        `<${tag}>${items.map((it) => `<li>${renderInline(it).replace(/\n/g, '<br />')}</li>`).join('')}</${tag}>`
      );
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(`{3,}|~{3,})/.test(lines[i]) &&
      !/^(#{1,4})\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    out.push(`<p>${paraLines.map((l) => renderInline(l)).join('<br />')}</p>`);
  }

  return out.join('\n');
}
