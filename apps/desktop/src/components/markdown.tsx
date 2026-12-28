// A Markdown file as it reads (DESIGN.md §6 "Markdown"), such as an agent's instructions: marked's
// lexer reads the blocks and the app draws them, so nothing in the file becomes markup of the page.
// HTML shows as written, an image as its alt text, and front matter as the code it is.
import { decodeHTML } from "entities";
import { Lexer } from "marked";
import type { MarkedToken, Token, Tokens } from "marked";
import { Fragment } from "react";
import type { ReactNode } from "react";

import { InlineNodes } from "#/components/inline-markdown.tsx";
import { escapeControls } from "#/lib/control-chars.ts";
import { inlineNodes } from "#/lib/inline-markdown.ts";

/** No marked extension is registered, so every token is one of marked's own. */
const isMarked = (_token: Token): _token is MarkedToken => true;

const FRONT_MATTER = /^---\n(?<yaml>[\s\S]*?)\n---(?:\n|$)/u;

const CONTROLS = /[^\P{Cc}\n\t]/gu;

const Code = ({ text }: { text: string }) => (
  <pre className="rounded-menu-row bg-code-bg border-code-border type-technical-sm text-code-prose m-0 overflow-x-auto border px-3.5 py-2.5">
    {text}
  </pre>
);

const Inline = ({ tokens }: { tokens: Token[] }) => (
  <InlineNodes nodes={inlineNodes(tokens)} />
);

const markOf = (list: Tokens.List, item: Tokens.ListItem, index: number) => {
  if (item.task) {
    return item.checked === true ? "☑" : "☐";
  }
  return list.ordered
    ? `${(list.start === "" ? 1 : list.start) + index}.`
    : "•";
};

const List = ({
  list,
  render,
}: {
  list: Tokens.List;
  render: (item: Tokens.ListItem) => ReactNode;
}) => {
  const items = list.items.map((item, i) => (
    <li key={`${i}`} className="flex gap-2">
      <span className="text-text-caption flex-none">
        {markOf(list, item, i)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">{render(item)}</div>
    </li>
  ));
  return list.ordered ? (
    <ol className="m-0 flex list-none flex-col gap-1 p-0">{items}</ol>
  ) : (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">{items}</ul>
  );
};

/** A heading of the file, two levels under the drawer's title and the file's name. */
const Heading = ({
  depth,
  children,
}: {
  depth: number;
  children: ReactNode;
}) => {
  const Tag = depth === 1 ? "h4" : "h5";
  return (
    <Tag className="type-markdown-heading text-text-primary m-0 not-first:pt-2">
      {children}
    </Tag>
  );
};

const Table = ({ table }: { table: Tokens.Table }) => (
  <div className="overflow-x-auto">
    <table className="border-collapse">
      <thead>
        <tr>
          {table.header.map((cell, i) => (
            <th
              key={`${i}`}
              className="border-shell-divider text-text-primary border-b py-1 pr-5 text-left font-semibold"
            >
              <Inline tokens={cell.tokens} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, r) => (
          <tr key={`${r}`}>
            {row.map((cell, i) => (
              <td
                key={`${i}`}
                className="border-shell-divider border-b py-1 pr-5 align-top"
              >
                <Inline tokens={cell.tokens} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** Each of `tokens` drawn by `draw`. */
const blocksOf = (tokens: Token[], draw: (token: MarkedToken) => ReactNode) =>
  tokens
    .filter(isMarked)
    .map((token, i) => <Fragment key={`${i}`}>{draw(token)}</Fragment>);

const Block = ({ token }: { token: MarkedToken }): ReactNode => {
  if (token.type === "heading") {
    return (
      <Heading depth={token.depth}>
        <Inline tokens={token.tokens} />
      </Heading>
    );
  }
  if (token.type === "list") {
    return (
      <List
        list={token}
        render={(item) =>
          blocksOf(item.tokens, (child) => <Block token={child} />)
        }
      />
    );
  }
  if (token.type === "code") {
    return <Code text={token.text} />;
  }
  if (token.type === "blockquote") {
    return (
      <blockquote className="border-overlay-border text-text-muted m-0 flex flex-col gap-2.5 border-l-2 pl-3.5">
        {blocksOf(token.tokens, (child) => (
          <Block token={child} />
        ))}
      </blockquote>
    );
  }
  if (token.type === "table") {
    return <Table table={token} />;
  }
  if (token.type === "hr") {
    return <hr className="border-shell-divider m-0 w-full border-0 border-t" />;
  }
  if (
    token.type === "space" ||
    token.type === "def" ||
    token.type === "checkbox"
  ) {
    return null;
  }
  if (token.type === "paragraph" || token.type === "text") {
    return (
      <p className="m-0 wrap-break-word">
        {token.tokens === undefined ? (
          decodeHTML(token.text)
        ) : (
          <Inline tokens={token.tokens} />
        )}
      </p>
    );
  }
  return (
    <p className="m-0 wrap-break-word whitespace-pre-wrap">
      {token.raw.trimEnd()}
    </p>
  );
};

export const Markdown = ({ text }: { text: string }) => {
  const shown = text
    .replaceAll(/\r\n?/gu, "\n")
    .replaceAll(CONTROLS, escapeControls);
  const matter = FRONT_MATTER.exec(shown);
  const tokens = new Lexer({ gfm: true }).lex(
    matter === null ? shown : shown.slice(matter[0].length)
  );
  return (
    <div className="type-markdown text-text-secondary max-w-markdown flex min-w-0 flex-col gap-2.5 select-text">
      {matter?.groups?.yaml !== undefined && <Code text={matter.groups.yaml} />}
      {blocksOf(tokens, (token) => (
        <Block token={token} />
      ))}
    </div>
  );
};
