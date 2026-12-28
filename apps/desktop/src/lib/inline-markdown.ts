// The inline Markdown of a one-line text, such as a skill's description from its SKILL.md
// frontmatter, read with marked's inline lexer (GitHub Flavored Markdown): code spans, strong,
// emphasis and strikethrough. A link shows its text and an image its alt text, as a description
// sits inside a row that opens on a click; HTML shows as written. Block syntax (headings, lists,
// quotes) stays as written, as only the inline lexer reads the text. marked keeps a text token
// HTML-escaped for its HTML output, so its entities are decoded: `R&amp;D` reads as R&D.
import { decodeHTML } from "entities";
import { Lexer } from "marked";
import type { MarkedToken, Token } from "marked";

import { escapeControls } from "#/lib/control-chars.ts";

/** A piece of inline Markdown: plain text, a code span, or a span of formatted pieces. */
export type InlineNode =
  | string
  | { kind: "code"; text: string }
  | { kind: "link"; href: string; children: InlineNode[] }
  | { kind: "strong" | "em" | "del"; children: InlineNode[] };

/** Appends `node` to `nodes`, joining plain text to the plain text before it. */
const append = (nodes: InlineNode[], node: InlineNode) => {
  const last = nodes.at(-1);
  if (typeof node === "string" && typeof last === "string") {
    nodes[nodes.length - 1] = last + node;
  } else if (node !== "") {
    nodes.push(node);
  }
};

/** No marked extension is registered, so every token is one of marked's own. */
const isMarked = (_token: Token): _token is MarkedToken => true;

/** The pieces of `tokens`, plain text joined; `links` keeps a link to an https page as one. */
const nodesOf = (tokens: Token[], links = false): InlineNode[] => {
  const nodes: InlineNode[] = [];
  const add = (...pieces: InlineNode[]) => {
    for (const piece of pieces) {
      append(nodes, piece);
    }
  };
  for (const token of tokens.filter(isMarked)) {
    if (token.type === "codespan") {
      add({ kind: "code", text: token.text });
    } else if (
      token.type === "strong" ||
      token.type === "em" ||
      token.type === "del"
    ) {
      add({ children: nodesOf(token.tokens, links), kind: token.type });
    } else if (
      links &&
      token.type === "link" &&
      token.href.startsWith("https://")
    ) {
      add({ children: nodesOf(token.tokens), href: token.href, kind: "link" });
    } else if (token.type === "link" || token.type === "image") {
      add(...nodesOf(token.tokens, links));
    } else if (token.type === "br") {
      add(" ");
    } else if (token.type === "text") {
      add(
        ...(token.tokens === undefined
          ? [decodeHTML(token.text)]
          : nodesOf(token.tokens, links))
      );
    } else if (token.type === "escape") {
      add(token.text);
    } else {
      // HTML and anything else inline shows as written.
      add(token.raw);
    }
  }
  return nodes;
};

/** The pieces of a block's inline tokens, its links to https pages among them. */
export const inlineNodes = (tokens: Token[]): InlineNode[] =>
  nodesOf(tokens, true);

/**
 * The inline Markdown of `text` as pieces to render. A tab or line break reads as a space, as in
 * a paragraph, and any other control character as its escape.
 */
export const parseInlineMarkdown = (text: string): InlineNode[] => {
  const shown = escapeControls(text.replaceAll(/\r\n|[\t\n\v\f\r]/gu, " "));
  return nodesOf(Lexer.lexInline(shown, { gfm: true }));
};

const plain = (nodes: InlineNode[]): string =>
  nodes
    .map((node) => {
      if (typeof node === "string") {
        return node;
      }
      return node.kind === "code" ? node.text : plain(node.children);
    })
    .join("");

/** The text of `text` without its Markdown, for an accessible name or a tooltip. */
export const markdownText = (text: string) => plain(parseInlineMarkdown(text));

/** The last piece of `nodes` without its trailing spaces, and dropped if nothing is left. */
const trimEnd = (nodes: InlineNode[]): InlineNode[] => {
  const last = nodes.at(-1);
  if (last === undefined) {
    return nodes;
  }
  const rest = nodes.slice(0, -1);
  if (typeof last === "string") {
    const text = last.trimEnd();
    return text === "" ? trimEnd(rest) : [...rest, text];
  }
  if (last.kind === "code") {
    return [...rest, last];
  }
  const children = trimEnd(last.children);
  return children.length === 0
    ? trimEnd(rest)
    : [...rest, { ...last, children }];
};

const take = (nodes: InlineNode[], length: number): [InlineNode[], number] => {
  const taken: InlineNode[] = [];
  let left = length;
  for (const node of nodes) {
    if (left <= 0) {
      break;
    }
    if (typeof node === "string") {
      taken.push(node.slice(0, left));
      left -= node.length;
    } else if (node.kind === "code") {
      taken.push({ ...node, text: node.text.slice(0, left) });
      left -= node.text.length;
    } else {
      const [children, after] = take(node.children, left);
      taken.push({ ...node, children });
      left = after;
    }
  }
  return [taken, left];
};

/** The first `length` characters of `nodes`, their Markdown kept, without trailing spaces. */
export const truncateInline = (nodes: InlineNode[], length: number) =>
  trimEnd(take(nodes, length)[0]);
