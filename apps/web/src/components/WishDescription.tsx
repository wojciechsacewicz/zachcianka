import { Component, lazy, type ReactNode, Suspense } from "react";
import ReactMarkdown from "react-markdown";

import { type Language, translate } from "@/lib/i18n";
import type { Item } from "@/lib/models";
import { safeLink } from "@/lib/paste-markdown";

const RichNote = lazy(async () => ({
  default: (await import("./RichNote")).RichNote,
}));

class ContentBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function Description({
  body,
  source,
  language,
}: {
  body: string;
  source?: string | null;
  language: Language;
}) {
  const markdown = (
    <div className="markdown">
      <ContentBoundary key={body} fallback={<p>{body}</p>}>
        <ReactMarkdown
          skipHtml
          components={{
            img: ({ alt }) => alt || null,
            a: ({ href, children }) => {
              const url = safeLink(href ?? "");
              return url ? (
                <a href={url} target="_blank" rel="noopener noreferrer">
                  {children}
                </a>
              ) : (
                <>{children}</>
              );
            },
          }}
        >
          {body}
        </ReactMarkdown>
      </ContentBoundary>
    </div>
  );
  if (!source) return body ? markdown : null;
  return (
    <div className="wish-rich-content">
      <ContentBoundary key={source} fallback={markdown}>
        <Suspense
          fallback={<div role="status">{translate(language)("loading")}</div>}
        >
          <RichNote source={source} language={language} fallback={markdown} />
        </Suspense>
      </ContentBoundary>
    </div>
  );
}

export function WishDescription({
  item,
  language,
}: {
  item: Item;
  language: Language;
}) {
  return (
    <Description
      body={item.note}
      source={item.rich_content}
      language={language}
    />
  );
}
