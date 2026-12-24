package com.agyremote.app.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private data class MdListItem(
    val indent: Int,
    val marker: String,
    val text: String
)

private sealed interface MdBlock {
    data class Paragraph(val text: String) : MdBlock
    data class Heading(val level: Int, val text: String) : MdBlock
    data class CodeFence(val language: String?, val code: String) : MdBlock
    data class Quote(val lines: List<String>, val alertKind: String? = null) : MdBlock
    data class ListBlock(val ordered: Boolean, val items: List<MdListItem>) : MdBlock
    data class TableBlock(val rows: List<List<String>>) : MdBlock
    data object Rule : MdBlock
}

@Composable
fun MarkdownBody(
    text: String,
    modifier: Modifier = Modifier,
    baseColor: Color = MaterialTheme.colorScheme.onBackground,
    onOpenFile: ((String) -> Unit)? = null,
    onOpenConversation: ((String) -> Unit)? = null
) {
    val blocks = remember(text) { parseMarkdownBlocks(text) }
    val codeBg = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f)
    val codeFg = MaterialTheme.colorScheme.onSurface
    val linkColor = MaterialTheme.colorScheme.primary

    Column(
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = modifier.fillMaxWidth()
    ) {
        blocks.forEachIndexed { index, block ->
            when (block) {
                is MdBlock.Heading -> {
                    if (index > 0 && block.level <= 3) {
                        Spacer(Modifier.height(4.dp))
                    }
                    val style = when (block.level) {
                        1 -> MaterialTheme.typography.titleLarge.copy(fontSize = 19.sp, fontWeight = FontWeight.Bold)
                        2 -> MaterialTheme.typography.titleMedium.copy(fontSize = 17.sp, fontWeight = FontWeight.Bold)
                        3 -> MaterialTheme.typography.titleSmall.copy(fontSize = 15.5.sp, fontWeight = FontWeight.SemiBold)
                        else -> MaterialTheme.typography.titleSmall.copy(fontSize = 14.5.sp, fontWeight = FontWeight.SemiBold)
                    }
                    SelectionContainer {
                        Text(
                            text = parseInlineMarkdown(block.text, codeBg, codeFg, linkColor, onOpenFile, onOpenConversation),
                            style = style,
                            color = baseColor
                        )
                    }
                }

                is MdBlock.Paragraph -> {
                    SelectionContainer {
                        Text(
                            text = parseInlineMarkdown(block.text, codeBg, codeFg, linkColor, onOpenFile, onOpenConversation),
                            style = MaterialTheme.typography.bodyMedium,
                            color = baseColor
                        )
                    }
                }

                is MdBlock.CodeFence -> {
                    Surface(
                        color = MaterialTheme.colorScheme.surface,
                        shape = RoundedCornerShape(10.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.fillMaxWidth()) {
                            if (!block.language.isNullOrBlank()) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f))
                                        .padding(horizontal = 12.dp, vertical = 4.dp)
                                ) {
                                    Text(
                                        text = block.language,
                                        fontFamily = FontFamily.Monospace,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            }
                            SelectionContainer {
                                Text(
                                    text = block.code,
                                    fontFamily = FontFamily.Monospace,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurface,
                                    modifier = Modifier
                                        .horizontalScroll(rememberScrollState())
                                        .padding(12.dp)
                                )
                            }
                        }
                    }
                }

                is MdBlock.Quote -> {
                    val accent = when (block.alertKind) {
                        "WARNING", "CAUTION" -> MaterialTheme.colorScheme.error
                        "IMPORTANT" -> MaterialTheme.colorScheme.tertiary
                        "TIP" -> MaterialTheme.colorScheme.secondary
                        "NOTE" -> MaterialTheme.colorScheme.primary
                        else -> MaterialTheme.colorScheme.outline
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(IntrinsicSize.Min)
                    ) {
                        Box(
                            modifier = Modifier
                                .width(3.dp)
                                .fillMaxHeight()
                                .background(accent, RoundedCornerShape(2.dp))
                        )
                        Spacer(Modifier.width(10.dp))
                        Column(
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            if (!block.alertKind.isNullOrBlank()) {
                                Text(
                                    text = block.alertKind,
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = accent
                                )
                            }
                            SelectionContainer {
                                Text(
                                    text = parseInlineMarkdown(
                                        block.lines.joinToString("\n"),
                                        codeBg,
                                        codeFg,
                                        linkColor,
                                        onOpenFile,
                                        onOpenConversation
                                    ),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                }

                is MdBlock.ListBlock -> {
                    Column(
                        verticalArrangement = Arrangement.spacedBy(5.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        for (item in block.items) {
                            val startPad = (4 + item.indent * 14).dp
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(start = startPad)
                            ) {
                                Text(
                                    text = item.marker,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.width(if (item.marker.endsWith(".")) 22.dp else 14.dp)
                                )
                                SelectionContainer(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = parseInlineMarkdown(item.text, codeBg, codeFg, linkColor, onOpenFile, onOpenConversation),
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = baseColor
                                    )
                                }
                            }
                        }
                    }
                }

                is MdBlock.TableBlock -> {
                    Surface(
                        color = MaterialTheme.colorScheme.surface,
                        shape = RoundedCornerShape(8.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier
                                .horizontalScroll(rememberScrollState())
                                .padding(8.dp)
                        ) {
                            block.rows.forEachIndexed { rowIdx, cells ->
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                    modifier = Modifier.padding(vertical = 4.dp)
                                ) {
                                    for (cell in cells) {
                                        Text(
                                            text = parseInlineMarkdown(cell, codeBg, codeFg, linkColor, onOpenFile, onOpenConversation),
                                            style = MaterialTheme.typography.bodySmall,
                                            fontWeight = if (rowIdx == 0) FontWeight.SemiBold else FontWeight.Normal,
                                            color = baseColor,
                                            modifier = Modifier.width(120.dp)
                                        )
                                    }
                                }
                                if (rowIdx == 0 && block.rows.size > 1) {
                                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                }
                            }
                        }
                    }
                }

                MdBlock.Rule -> {
                    HorizontalDivider(
                        color = MaterialTheme.colorScheme.outlineVariant,
                        modifier = Modifier.padding(vertical = 4.dp)
                    )
                }
            }
        }
    }
}

private val HEADING_RE = Regex("^(#{1,4})\\s+(.+)$")
private val ORDERED_RE = Regex("^(\\s*)(\\d+\\.)\\s+(.+)$")
private val BULLET_RE = Regex("^(\\s*)[-*+]\\s+(.+)$")
private val RULE_RE = Regex("^\\s*([-*_])(\\s*\\1){2,}\\s*$")
private val ALERT_RE = Regex("^\\[!([A-Z]+)]\\s*(.*)$")
private val TABLE_SEP_RE = Regex("^\\|?\\s*:?-+:?\\s*(\\|\\s*:?-+:?\\s*)+\\|?$")

private fun parseMarkdownBlocks(raw: String): List<MdBlock> {
    val lines = raw.lines()
    val blocks = mutableListOf<MdBlock>()
    var i = 0

    while (i < lines.size) {
        val line = lines[i]
        val trimmed = line.trim()

        if (trimmed.isEmpty()) {
            i++
            continue
        }

        // Fenced code block
        if (trimmed.startsWith("```")) {
            val lang = trimmed.removePrefix("```").trim().takeIf { it.isNotEmpty() }
            val code = StringBuilder()
            i++
            while (i < lines.size && !lines[i].trimStart().startsWith("```")) {
                if (code.isNotEmpty()) code.append('\n')
                code.append(lines[i])
                i++
            }
            if (i < lines.size) i++
            blocks.add(MdBlock.CodeFence(lang, code.toString()))
            continue
        }

        // Horizontal rule
        if (RULE_RE.matches(line)) {
            blocks.add(MdBlock.Rule)
            i++
            continue
        }

        // Heading
        val headingMatch = HEADING_RE.matchEntire(trimmed)
        if (headingMatch != null) {
            blocks.add(MdBlock.Heading(headingMatch.groupValues[1].length, headingMatch.groupValues[2].trim()))
            i++
            continue
        }

        // Blockquote / GitHub Alert
        if (trimmed.startsWith(">")) {
            val quoteLines = mutableListOf<String>()
            var alertKind: String? = null
            while (i < lines.size && lines[i].trimStart().startsWith(">")) {
                val stripped = lines[i].trimStart().removePrefix(">").trimStart()
                if (quoteLines.isEmpty() && alertKind == null) {
                    val alertMatch = ALERT_RE.matchEntire(stripped)
                    if (alertMatch != null) {
                        alertKind = alertMatch.groupValues[1]
                        val rest = alertMatch.groupValues[2].trim()
                        if (rest.isNotEmpty()) quoteLines.add(rest)
                        i++
                        continue
                    }
                }
                quoteLines.add(stripped)
                i++
            }
            blocks.add(MdBlock.Quote(quoteLines, alertKind))
            continue
        }

        // Pipe table
        if (trimmed.startsWith("|") && i + 1 < lines.size && TABLE_SEP_RE.matches(lines[i + 1].trim())) {
            val rows = mutableListOf<List<String>>()
            fun splitRow(r: String): List<String> =
                r.trim().trim('|').split('|').map { it.trim() }
            rows.add(splitRow(trimmed))
            i += 2
            while (i < lines.size && lines[i].trim().startsWith("|")) {
                rows.add(splitRow(lines[i]))
                i++
            }
            blocks.add(MdBlock.TableBlock(rows))
            continue
        }

        // Mixed or indented list block
        if (BULLET_RE.matches(line) || ORDERED_RE.matches(line)) {
            val items = mutableListOf<MdListItem>()
            val firstOrdered = ORDERED_RE.matches(line)
            while (i < lines.size) {
                val cur = lines[i]
                val bMatch = BULLET_RE.matchEntire(cur)
                val oMatch = ORDERED_RE.matchEntire(cur)
                if (bMatch != null) {
                    val indent = (bMatch.groupValues[1].length / 2).coerceAtMost(3)
                    val bullet = if (indent == 0) "•" else "◦"
                    items.add(MdListItem(indent, bullet, bMatch.groupValues[2].trim()))
                    i++
                } else if (oMatch != null) {
                    val indent = (oMatch.groupValues[1].length / 2).coerceAtMost(3)
                    items.add(MdListItem(indent, oMatch.groupValues[2], oMatch.groupValues[3].trim()))
                    i++
                } else if (items.isNotEmpty() && cur.startsWith("  ") && cur.trim().isNotEmpty() &&
                    !cur.trimStart().startsWith("```") && !cur.trimStart().startsWith(">")
                ) {
                    val last = items.removeAt(items.lastIndex)
                    items.add(last.copy(text = "${last.text} ${cur.trim()}"))
                    i++
                } else {
                    break
                }
            }
            blocks.add(MdBlock.ListBlock(ordered = firstOrdered, items = items))
            continue
        }

        // Paragraph
        val para = StringBuilder()
        while (i < lines.size) {
            val cur = lines[i]
            val curTrim = cur.trim()
            if (curTrim.isEmpty() ||
                curTrim.startsWith("```") ||
                curTrim.startsWith(">") ||
                HEADING_RE.matches(curTrim) ||
                RULE_RE.matches(cur) ||
                BULLET_RE.matches(cur) ||
                ORDERED_RE.matches(cur) ||
                (curTrim.startsWith("|") && i + 1 < lines.size && TABLE_SEP_RE.matches(lines[i + 1].trim()))
            ) {
                break
            }
            if (para.isNotEmpty()) para.append('\n')
            para.append(cur)
            i++
        }
        if (para.isNotEmpty()) {
            blocks.add(MdBlock.Paragraph(para.toString()))
        }
    }

    return blocks
}

private fun parseInlineMarkdown(
    text: String,
    codeBg: Color,
    codeFg: Color,
    linkColor: Color,
    onOpenFile: ((String) -> Unit)? = null,
    onOpenConversation: ((String) -> Unit)? = null
): AnnotatedString = buildAnnotatedString {
    var i = 0
    val n = text.length

    fun appendWebLink(url: String, label: String) {
        val linkStyle = SpanStyle(
            color = linkColor,
            textDecoration = TextDecoration.Underline
        )
        withLink(
            LinkAnnotation.Url(
                url = url,
                styles = TextLinkStyles(style = linkStyle)
            )
        ) {
            pushStyle(linkStyle)
            append(label)
            pop()
        }
    }

    while (i < n) {
        // Inline code: `...`
        if (text[i] == '`') {
            val end = text.indexOf('`', i + 1)
            if (end > i + 1) {
                pushStyle(
                    SpanStyle(
                        fontFamily = FontFamily.Monospace,
                        background = codeBg,
                        color = codeFg,
                        fontSize = 12.5.sp
                    )
                )
                append("\u2009")
                append(text.substring(i + 1, end))
                append("\u2009")
                pop()
                i = end + 1
                continue
            }
        }

        // Markdown link: [label](url)
        if (text[i] == '[') {
            val closeBracket = text.indexOf(']', i + 1)
            if (closeBracket > i + 1 && closeBracket + 1 < n && text[closeBracket + 1] == '(') {
                val closeParen = text.indexOf(')', closeBracket + 2)
                if (closeParen > closeBracket + 2) {
                    val label = text.substring(i + 1, closeBracket)
                    val url = text.substring(closeBracket + 2, closeParen).trim()
                    if (url.startsWith("http://") || url.startsWith("https://")) {
                        appendWebLink(url, label)
                    } else if (url.startsWith("file://", ignoreCase = true) && onOpenFile != null) {
                        val linkStyle = SpanStyle(
                            color = linkColor,
                            textDecoration = TextDecoration.Underline
                        )
                        withLink(
                            LinkAnnotation.Clickable(
                                tag = "file",
                                styles = TextLinkStyles(style = linkStyle),
                                linkInteractionListener = { onOpenFile(url) }
                            )
                        ) {
                            pushStyle(linkStyle)
                            append(label)
                            pop()
                        }
                    } else if (url.startsWith("conversation://", ignoreCase = true) && onOpenConversation != null) {
                        val convId = url.substringAfter("://").trim()
                        val linkStyle = SpanStyle(
                            color = linkColor,
                            textDecoration = TextDecoration.Underline
                        )
                        withLink(
                            LinkAnnotation.Clickable(
                                tag = "conversation",
                                styles = TextLinkStyles(style = linkStyle),
                                linkInteractionListener = {
                                    if (convId.isNotBlank()) onOpenConversation(convId)
                                }
                            )
                        ) {
                            pushStyle(linkStyle)
                            append(label)
                            pop()
                        }
                    } else {
                        pushStyle(SpanStyle(color = linkColor))
                        append(label)
                        pop()
                    }
                    i = closeParen + 1
                    continue
                }
            }
        }

        // Bare http(s):// URL
        if (text[i] == 'h' && (text.startsWith("https://", i) || text.startsWith("http://", i))) {
            var end = i
            while (end < n && !text[end].isWhitespace() && text[end] !in "<>()[]") {
                end++
            }
            val url = text.substring(i, end).trimEnd('.', ',', ';', ':')
            if (url.length > "https://".length) {
                appendWebLink(url, url)
                i += url.length
                continue
            }
        }

        // Bold + Italic: ***...***
        if (i + 2 < n && text[i] == '*' && text[i + 1] == '*' && text[i + 2] == '*') {
            val end = text.indexOf("***", i + 3)
            if (end > i + 3) {
                pushStyle(SpanStyle(fontWeight = FontWeight.Bold, fontStyle = FontStyle.Italic))
                append(parseInlineMarkdown(text.substring(i + 3, end), codeBg, codeFg, linkColor, onOpenFile, onOpenConversation))
                pop()
                i = end + 3
                continue
            }
        }

        // Bold: **...** or __...__
        if (i + 1 < n && ((text[i] == '*' && text[i + 1] == '*') || (text[i] == '_' && text[i + 1] == '_'))) {
            val delim = text.substring(i, i + 2)
            val end = text.indexOf(delim, i + 2)
            if (end > i + 2) {
                pushStyle(SpanStyle(fontWeight = FontWeight.Bold))
                append(parseInlineMarkdown(text.substring(i + 2, end), codeBg, codeFg, linkColor, onOpenFile, onOpenConversation))
                pop()
                i = end + 2
                continue
            }
        }

        // Strikethrough: ~~...~~
        if (i + 1 < n && text[i] == '~' && text[i + 1] == '~') {
            val end = text.indexOf("~~", i + 2)
            if (end > i + 2) {
                pushStyle(SpanStyle(textDecoration = TextDecoration.LineThrough))
                append(text.substring(i + 2, end))
                pop()
                i = end + 2
                continue
            }
        }

        // Italic: *...*
        if (text[i] == '*' && (i + 1 >= n || text[i + 1] != '*')) {
            val end = text.indexOf('*', i + 1)
            if (end > i + 1 && !text.substring(i + 1, end).contains('\n')) {
                pushStyle(SpanStyle(fontStyle = FontStyle.Italic))
                append(text.substring(i + 1, end))
                pop()
                i = end + 1
                continue
            }
        }

        // Italic: _..._ (only when bounded outside identifiers, so snake_case isn't affected)
        if (text[i] == '_' && (i == 0 || !text[i - 1].isLetterOrDigit()) && (i + 1 < n && text[i + 1] != '_')) {
            val end = text.indexOf('_', i + 1)
            if (end > i + 1 &&
                (end + 1 >= n || !text[end + 1].isLetterOrDigit()) &&
                !text.substring(i + 1, end).contains('\n')
            ) {
                pushStyle(SpanStyle(fontStyle = FontStyle.Italic))
                append(text.substring(i + 1, end))
                pop()
                i = end + 1
                continue
            }
        }

        append(text[i])
        i++
    }
}
