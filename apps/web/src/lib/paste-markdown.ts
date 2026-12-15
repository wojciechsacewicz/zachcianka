export function safeLink(value: string) {
  try {
    const url = new URL(value);
    return ["https:", "http:", "mailto:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}

function escapeText(text: string) {
  return text
    .replace(/[\t\r\n\f ]+/g, " ")
    .replace(/([\\`*_[\]<>#~!|])/g, "\\$1")
    .replace(
      /^( *)([-+] |\d+[.)] )/,
      (_, indent, marker: string) => indent + marker.replace(/[.+)-]/, "\\$&"),
    );
}

function wrap(text: string, marker: string, end = marker) {
  return text.trim()
    ? text.replace(
        /^(\s*)([\s\S]*?)(\s*)$/,
        (_, before, value, after) => before + marker + value + end + after,
      )
    : text;
}

function children(node: Node, bold = false, italic = false): string {
  return Array.from(node.childNodes, (child) => {
    if (child.nodeType === Node.TEXT_NODE)
      return escapeText(child.textContent ?? "");
    if (!(child instanceof HTMLElement)) return "";
    const tag = child.localName;
    if (
      /^(script|style|noscript|template|iframe|object|embed|head|link|meta|audio|video)$/.test(
        tag,
      ) ||
      child.hidden ||
      child.style.display === "none"
    )
      return "";
    if (tag === "img") return escapeText(child.getAttribute("alt") ?? "");
    if (tag === "br") return "  \n";
    if (tag === "pre" || tag === "code") {
      const text = child.textContent ?? "";
      const ticks = "`".repeat(
        Math.max(
          tag === "pre" ? 3 : 1,
          ...(text.match(/`+/g) ?? []).map((run) => run.length + 1),
        ),
      );
      return tag === "pre"
        ? "\n\n" + ticks + "\n" + text + "\n" + ticks + "\n\n"
        : ticks + " " + text + " " + ticks;
    }
    if (tag === "ol" || tag === "ul") {
      const start = Number(child.getAttribute("start") ?? 1);
      const lines = Array.from(child.children)
        .filter((el) => el.localName === "li")
        .map((li, index) => {
          const marker = tag === "ul" ? "- " : start + index + ". ";
          return (
            marker +
            children(li, bold, italic)
              .trim()
              .replace(/\n{2,}/g, "\n")
              .replace(/\n/g, "\n" + " ".repeat(marker.length))
          );
        });
      return "\n\n" + lines.join("\n") + "\n\n";
    }
    const weight = child.style.fontWeight;
    const strong = weight
      ? weight === "bold" || Number(weight) >= 600
      : tag === "strong" || tag === "b";
    const em =
      /italic|oblique/.test(child.style.fontStyle) ||
      tag === "em" ||
      tag === "i";
    let text = children(child, bold || strong, italic || em);
    if (em && !italic) text = wrap(text, "*");
    if (strong && !bold) text = wrap(text, "**");
    if (tag === "a") {
      const url = safeLink(child.getAttribute("href") ?? "");
      if (url) return wrap(text || url, "[", "](<" + url + ">)");
    }
    if (/^h[1-6]$/.test(tag))
      return "\n\n" + "#".repeat(Number(tag[1])) + " " + text.trim() + "\n\n";
    if (tag === "blockquote")
      return "\n\n> " + text.trim().replace(/\n/g, "\n> ") + "\n\n";
    if (/^(p|div|section|article|header|footer|tr|main)$/.test(tag))
      return "\n\n" + text.trim() + "\n\n";
    return text;
  }).join("");
}

export function pasteMarkdown(html: string) {
  if (!html || html.length > 1_000_000) return "";
  const template = document.createElement("template");
  template.innerHTML = html;
  return children(template.content)
    .replace(/\n(?:[ \t]*\n)+/g, "\n\n")
    .trim();
}
