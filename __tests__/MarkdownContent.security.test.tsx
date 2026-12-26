/**
 * Security and rendering regression tests for MarkdownContent.
 *
 * These tests render the REAL component using React's server-side
 * renderToStaticMarkup — not a duplicate of safeUrlTransform.
 *
 * Confirmed behavior of react-markdown v10 (no rehype-raw):
 *   • Raw HTML in Markdown content is HTML-ENTITY-ENCODED and rendered as
 *     visible plain text — e.g. "<script>" becomes "&lt;script&gt;".
 *   • The encoded text is NOT executed by the browser.
 *   • No unescaped HTML element is ever placed in the DOM from blog content.
 *   • Note: the text DOES appear visibly on the page (e.g. a user would see
 *     the literal string "<script>alert(1)</script>" as text). This is a UX
 *     concern but NOT a security vulnerability — the browser cannot execute it.
 *
 * NOTE: JSX is intentionally avoided so rolldown (vitest 4.x default parser)
 * can parse this file. React.createElement is used instead.
 */

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import MarkdownContent, { safeUrlTransform } from "@/components/MarkdownContent";

/** Render the real MarkdownContent component and return the HTML string. */
function render(
  content: string,
  variant: "article" | "preview" = "article"
): string {
  return renderToStaticMarkup(
    createElement(MarkdownContent, { content, variant })
  );
}

/* ====================================================================== */
/*  1. Raw HTML handling — confirms react-markdown default (no rehype-raw) */
/*     Raw HTML is entity-encoded as text; never executed as HTML.         */
/* ====================================================================== */

describe("Raw HTML handling (no rehype-raw plugin)", () => {
  it("<script> tag is entity-encoded — NOT rendered as an executable element", () => {
    const html = render("<script>alert('xss')</script>");
    // No unescaped <script> element reaches the DOM
    expect(html).not.toMatch(/<script/i);
    // Content IS entity-encoded and visible as text (this is the confirmed behavior)
    expect(html).toContain("&lt;script");
  });

  it("<img onerror> is entity-encoded — onerror cannot fire", () => {
    const html = render('<img src="x" onerror="alert(1)">');
    // No unescaped <img> element; onerror cannot fire
    expect(html).not.toMatch(/<img/i);
    // Encoded content is visible as text
    expect(html).toContain("&lt;img");
  });

  it("<iframe> is entity-encoded — cannot load external content", () => {
    const html = render('<iframe src="https://evil.example"></iframe>');
    expect(html).not.toMatch(/<iframe/i);
    expect(html).toContain("&lt;iframe");
  });

  it("<svg onload> is entity-encoded — onload cannot fire", () => {
    const html = render('<svg onload="alert(1)"><rect/></svg>');
    // No unescaped <svg> element
    expect(html).not.toMatch(/<svg/i);
    expect(html).toContain("&lt;svg");
  });

  it("<a onclick> is entity-encoded — onclick cannot fire", () => {
    const html = render('<a href="https://example.com" onclick="steal()">text</a>');
    // No unescaped <a> from raw HTML (react-markdown generates its own <a>
    // for Markdown links; raw HTML <a> is entity-encoded)
    // The onclick text appears as entity-encoded, not as an executable handler
    expect(html).toContain("&lt;a");
  });

  it("<style> is entity-encoded", () => {
    const html = render("<style>body{background:red}</style>");
    expect(html).not.toMatch(/<style/i);
    expect(html).toContain("&lt;style");
  });

  it("purely-raw-HTML content renders as entity-encoded text (not empty, not executable)", () => {
    // Actual behavior: entity-encoded visible text, not an empty string.
    // The user sees the raw HTML source code as text but it is NOT executed.
    const html = render("<script>alert(1)</script>");
    expect(html).not.toMatch(/<script/i); // no live script element
    expect(html).toContain("&lt;script");  // entity-encoded text IS present
  });
});

/* ====================================================================== */
/*  2. HTML embedded inside Markdown constructs                            */
/* ====================================================================== */

describe("HTML inside Markdown constructs", () => {
  it("renders heading; embedded <script> is entity-encoded as text", () => {
    const html = render("## Safe heading <script>alert(1)</script>");
    expect(html).toContain("<h2");          // heading is rendered
    expect(html).toContain("Safe heading"); // heading text is present
    expect(html).not.toMatch(/<script/i);   // no unescaped script element
    expect(html).toContain("&lt;script");   // script is entity-encoded
  });

  it("renders bold; embedded raw <img onerror> is entity-encoded", () => {
    const html = render('**<img src=x onerror="alert(1)">bold**');
    expect(html).toContain("<strong");  // bold tag is rendered
    expect(html).not.toMatch(/<img/i); // no unescaped img element
  });

  it("renders list item; embedded <iframe> is entity-encoded", () => {
    const html = render('- item <iframe src="evil.example"></iframe>');
    expect(html).toContain("<li");      // list item is rendered
    expect(html).toContain("item");     // text content is present
    expect(html).not.toMatch(/<iframe/i); // no unescaped iframe
  });

  it("renders blockquote; embedded <script> is entity-encoded", () => {
    const html = render("> quote <script>steal()</script>");
    expect(html).toContain("<blockquote"); // blockquote is rendered
    expect(html).not.toMatch(/<script/i);  // no unescaped script element
  });
});

/* ====================================================================== */
/*  3. URL scheme validation — Markdown links                              */
/* ====================================================================== */

describe("URL scheme validation — Markdown links", () => {
  it("allows https:// link", () => {
    const html = render("[Example](https://example.com)");
    expect(html).toContain('href="https://example.com"');
  });

  it("allows http:// link", () => {
    const html = render("[Example](http://example.com)");
    expect(html).toContain('href="http://example.com"');
  });

  it("rejects javascript: href — link is rendered with empty href", () => {
    const html = render("[click](javascript:alert(document.cookie))");
    // safeUrlTransform returns "" → react-markdown omits or empties the href
    expect(html).not.toContain("javascript:");
  });

  it("rejects data: URI in link", () => {
    const html = render("[click](data:text/html,payload)");
    expect(html).not.toContain("data:");
  });

  it("rejects vbscript: href", () => {
    const html = render("[click](vbscript:msgbox(1))");
    expect(html).not.toContain("vbscript:");
  });

  it("rejects protocol-relative //evil.example", () => {
    const html = render("[click](//evil.example/path)");
    expect(html).not.toContain("//evil.example");
  });
});

/* ====================================================================== */
/*  4. URL scheme validation — Markdown images                             */
/* ====================================================================== */

describe("URL scheme validation — Markdown images", () => {
  it("allows https:// image src", () => {
    const html = render("![photo](https://example.com/img.jpg)");
    expect(html).toContain("example.com/img.jpg");
  });

  it("rejects data: image URI", () => {
    const html = render("![alt](data:image/png;base64,iVBORw0KGgo=)");
    expect(html).not.toContain("data:");
  });

  it("rejects javascript: as image src", () => {
    const html = render("![alt](javascript:alert(1))");
    expect(html).not.toContain("javascript:");
  });
});

/* ====================================================================== */
/*  5. safeUrlTransform imported directly from the component module        */
/*     Tests the SAME function instance the component passes to            */
/*     react-markdown's urlTransform prop at render time.                  */
/* ====================================================================== */

describe("safeUrlTransform — imported from component (not a duplicate)", () => {
  const safeCases: Array<[string, string]> = [
    ["https://example.com", "https://example.com"],
    ["http://example.com", "http://example.com"],
    ["/about", "/about"],
    ["#anchor", "#anchor"],
    ["./relative", "./relative"],
    ["../parent", "../parent"],
    ["  https://trimmed.example  ", "https://trimmed.example"],
  ];

  for (const [input, expected] of safeCases) {
    it(`allows: ${input.trim()}`, () => {
      expect(safeUrlTransform(input)).toBe(expected);
    });
  }

  const blockedCases: string[] = [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "javascript:void(0)",
    "data:text/html,payload",
    "data:image/png;base64,abc",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://example.com/file",
    "//evil.example",
    "  //evil.example  ",
    "",
    "   ",
  ];

  for (const url of blockedCases) {
    it(`blocks: ${url || "(empty)"}`, () => {
      expect(safeUrlTransform(url)).toBe("");
    });
  }
});

/* ====================================================================== */
/*  6. Legitimate Markdown formatting is preserved                         */
/* ====================================================================== */

describe("Legitimate Markdown rendering — article variant", () => {
  it("renders H1 with article CSS class", () => {
    const html = render("# Heading 1");
    expect(html).toContain("<h1");
    expect(html).toContain("Heading 1");
    expect(html).toContain("font-heading");
    expect(html).toContain("text-3xl");
  });

  it("renders H2 with font-heading class", () => {
    const html = render("## Heading 2");
    expect(html).toContain("<h2");
    expect(html).toContain("text-2xl");
    expect(html).toContain("font-heading");
  });

  it("renders H3", () => {
    const html = render("### Heading 3");
    expect(html).toContain("<h3");
    expect(html).toContain("text-xl");
  });

  it("renders bold", () => {
    const html = render("**bold text**");
    expect(html).toContain("<strong>");
    expect(html).toContain("bold text");
  });

  it("renders italic", () => {
    const html = render("*italic text*");
    expect(html).toContain("<em>");
    expect(html).toContain("italic text");
  });

  it("renders paragraph", () => {
    const html = render("Hello world");
    expect(html).toContain("<p");
    expect(html).toContain("Hello world");
    expect(html).toContain("leading-relaxed");
  });

  it("renders unordered list", () => {
    const html = render("- item one\n- item two");
    expect(html).toContain("<ul");
    expect(html).toContain("list-disc");
    expect(html).toContain("item one");
  });

  it("renders ordered list", () => {
    const html = render("1. first\n2. second");
    expect(html).toContain("<ol");
    expect(html).toContain("list-decimal");
    expect(html).toContain("first");
  });

  it("renders blockquote", () => {
    const html = render("> a quote");
    expect(html).toContain("<blockquote");
    expect(html).toContain("border-l-4");
    expect(html).toContain("a quote");
  });

  it("renders https link with noopener noreferrer", () => {
    const html = render("[Visit](https://example.com)");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
  });

  it("renders https image", () => {
    const html = render("![photo](https://example.com/img.jpg)");
    expect(html).toContain("example.com/img.jpg");
  });
});

/* ====================================================================== */
/*  7. Article vs preview — same security, different CSS                   */
/* ====================================================================== */

describe("Article vs preview variant — security parity", () => {
  it("both variants reject javascript: links", () => {
    const article = render("[x](javascript:alert(1))", "article");
    const preview = render("[x](javascript:alert(1))", "preview");
    expect(article).not.toContain("javascript:");
    expect(preview).not.toContain("javascript:");
  });

  it("both variants reject data: image URIs", () => {
    const article = render("![x](data:image/png;base64,abc)", "article");
    const preview = render("![x](data:image/png;base64,abc)", "preview");
    expect(article).not.toContain("data:");
    expect(preview).not.toContain("data:");
  });

  it("both variants entity-encode raw <script> — no unescaped element", () => {
    const article = render("<script>alert(1)</script>", "article");
    const preview = render("<script>alert(1)</script>", "preview");
    expect(article).not.toMatch(/<script/i);
    expect(preview).not.toMatch(/<script/i);
  });

  it("article uses font-heading on H1; preview uses text-2xl without font-heading", () => {
    const article = render("# Title", "article");
    const preview = render("# Title", "preview");
    expect(article).toContain("font-heading");
    expect(article).toContain("text-3xl");
    expect(preview).toContain("text-2xl");
    expect(preview).not.toContain("font-heading");
  });

  it("both variants add rel=noopener noreferrer to links", () => {
    const article = render("[a](https://example.com)", "article");
    const preview = render("[a](https://example.com)", "preview");
    expect(article).toContain('rel="noopener noreferrer"');
    expect(preview).toContain('rel="noopener noreferrer"');
  });
});
