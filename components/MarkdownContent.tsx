"use client";

import Markdown from "react-markdown";

/* ---------------------------------------------------------------------- */
/*  URL safety                                                              */
/* ---------------------------------------------------------------------- */

/**
 * Allow only https, http, root-relative, and same-page anchor URLs.
 * Every other scheme (javascript:, data:, vbscript:, file:, etc.) is
 * rejected by returning an empty string, which react-markdown renders as
 * href="" — an inert, non-navigating link.
 *
 * Exported so the security regression test script can import and verify
 * the exact same logic that runs at render time.
 */
export function safeUrlTransform(url: string): string {
  const trimmed = url.trim();
  if (
    /^https?:\/\//i.test(trimmed) ||
    (trimmed.startsWith("/") && !trimmed.startsWith("//")) ||
    trimmed.startsWith("#") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../")
  ) {
    return trimmed;
  }
  return "";
}

/* ---------------------------------------------------------------------- */
/*  Article variant — matches CSS classes from the original renderMarkdown  */
/* ---------------------------------------------------------------------- */

function ArticleMarkdown({ content }: { content: string }) {
  return (
    <Markdown
      urlTransform={safeUrlTransform}
      components={{
        h1({ children }) {
          return (
            <h1 className="font-heading text-3xl font-bold mt-10 mb-4 text-text-primary">
              {children}
            </h1>
          );
        },
        h2({ children }) {
          return (
            <h2 className="font-heading text-2xl font-bold mt-10 mb-4 text-text-primary">
              {children}
            </h2>
          );
        },
        h3({ children }) {
          return (
            <h3 className="font-heading text-xl font-bold mt-8 mb-3 text-text-primary">
              {children}
            </h3>
          );
        },
        h4({ children }) {
          return (
            <h4 className="font-heading text-lg font-bold mt-6 mb-2 text-text-primary">
              {children}
            </h4>
          );
        },
        h5({ children }) {
          return (
            <h5 className="font-body text-base font-bold mt-6 mb-2 text-text-primary">
              {children}
            </h5>
          );
        },
        h6({ children }) {
          return (
            <h6 className="font-body text-base font-bold mt-6 mb-2 text-text-primary">
              {children}
            </h6>
          );
        },
        p({ children }) {
          return (
            <p className="font-body text-base text-text-primary leading-relaxed my-3">
              {children}
            </p>
          );
        },
        a({ href, children }) {
          return (
            <a
              href={href || ""}
              className="text-primary underline underline-offset-2 hover:text-secondary transition-colors"
              target="_blank"
              rel="noopener noreferrer"
            >
              {children}
            </a>
          );
        },
        ul({ children }) {
          return (
            <ul className="list-disc pl-6 my-4 space-y-1">{children}</ul>
          );
        },
        ol({ children }) {
          return (
            <ol className="list-decimal pl-6 my-4 space-y-1">{children}</ol>
          );
        },
        li({ children }) {
          return (
            <li className="font-body text-base text-text-primary leading-relaxed">
              {children}
            </li>
          );
        },
        blockquote({ children }) {
          return (
            <blockquote className="border-l-4 border-primary/30 pl-4 py-1 my-4 text-text-secondary italic">
              {children}
            </blockquote>
          );
        },
      }}
    >
      {content}
    </Markdown>
  );
}

/* ---------------------------------------------------------------------- */
/*  Preview variant — matches CSS classes from renderMarkdownPreview       */
/* ---------------------------------------------------------------------- */

function PreviewMarkdown({ content }: { content: string }) {
  return (
    <Markdown
      urlTransform={safeUrlTransform}
      components={{
        h1({ children }) {
          return <h1 className="text-2xl font-bold mt-6 mb-3">{children}</h1>;
        },
        h2({ children }) {
          return <h2 className="text-xl font-bold mt-6 mb-2">{children}</h2>;
        },
        h3({ children }) {
          return <h3 className="text-lg font-bold mt-5 mb-2">{children}</h3>;
        },
        h4({ children }) {
          return <h4 className="text-base font-bold mt-4 mb-1">{children}</h4>;
        },
        h5({ children }) {
          return <h5 className="text-sm font-bold mt-4 mb-1">{children}</h5>;
        },
        h6({ children }) {
          return <h6 className="text-sm font-bold mt-4 mb-1">{children}</h6>;
        },
        p({ children }) {
          return <p className="my-2">{children}</p>;
        },
        a({ href, children }) {
          return (
            <a
              href={href || ""}
              className="text-primary underline"
              target="_blank"
              rel="noopener noreferrer"
            >
              {children}
            </a>
          );
        },
        ul({ children }) {
          return <ul className="list-disc pl-5 my-2">{children}</ul>;
        },
        ol({ children }) {
          return <ol className="list-decimal pl-5 my-2">{children}</ol>;
        },
        li({ children }) {
          return <li>{children}</li>;
        },
        blockquote({ children }) {
          return (
            <blockquote className="border-l-4 border-primary/30 pl-4 italic text-text-secondary my-3">
              {children}
            </blockquote>
          );
        },
      }}
    >
      {content}
    </Markdown>
  );
}

/* ---------------------------------------------------------------------- */
/*  Public export                                                           */
/* ---------------------------------------------------------------------- */

interface MarkdownContentProps {
  content: string;
  /**
   * "article" — full blog post styling, matching the original renderMarkdown().
   * "preview" — compact admin editor preview styling, matching renderMarkdownPreview().
   */
  variant?: "article" | "preview";
}

/**
 * Safe Markdown renderer backed by react-markdown.
 *
 * Security properties enforced at render time:
 *  • Raw HTML in Markdown content is stripped (react-markdown default — no
 *    rehype-raw plugin is loaded, so no dangerouslySetInnerHTML is used
 *    anywhere in the rendering pipeline).
 *  • Only https://, http://, root-relative (/), and same-page (#) URLs are
 *    allowed via safeUrlTransform; javascript:, data:, vbscript:, file:,
 *    etc. are rejected and replaced with href="".
 *  • All output is composed of React elements — the browser never receives
 *    unsanitised HTML strings from blog content.
 *  • Event-handler attributes (onerror, onload, onclick, …) cannot be
 *    injected because React never passes unknown attributes from the Markdown
 *    AST to DOM elements.
 */
export default function MarkdownContent({
  content,
  variant = "article",
}: MarkdownContentProps) {
  if (variant === "preview") {
    return <PreviewMarkdown content={content} />;
  }
  return <ArticleMarkdown content={content} />;
}
