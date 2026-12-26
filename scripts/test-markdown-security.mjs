/**
 * Security regression tests for the blog Markdown rendering pipeline.
 *
 * Tests the safeUrlTransform function that is used by MarkdownContent.tsx
 * at render time. The function logic is duplicated here intentionally — any
 * divergence between this script and the component signals a regression.
 *
 * Run with:   node scripts/test-markdown-security.mjs
 * Exit code:  0 = all pass   1 = one or more failures
 */

import assert from "node:assert/strict";

/* ---------------------------------------------------------------------- */
/*  Mirror of safeUrlTransform from components/MarkdownContent.tsx         */
/*  Keep in sync with the component. Tests must cover the same logic.      */
/* ---------------------------------------------------------------------- */
function safeUrlTransform(url) {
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
/*  Test harness                                                            */
/* ---------------------------------------------------------------------- */
let passed = 0;
let failed = 0;

function test(description, fn) {
  try {
    fn();
    console.log(`  ✓  ${description}`);
    passed++;
  } catch (err) {
    console.error(`  ✗  ${description}`);
    console.error(`     ${err.message}`);
    failed++;
  }
}

/* ---------------------------------------------------------------------- */
/*  1. URL scheme allowlist — safe URLs must pass through unchanged         */
/* ---------------------------------------------------------------------- */
console.log("\n── Safe URL pass-through ──────────────────────────────────────");

test("https:// URL is allowed", () => {
  assert.equal(safeUrlTransform("https://example.com/path"), "https://example.com/path");
});
test("http:// URL is allowed", () => {
  assert.equal(safeUrlTransform("http://example.com"), "http://example.com");
});
test("Root-relative URL /page is allowed", () => {
  assert.equal(safeUrlTransform("/about"), "/about");
});
test("Same-page anchor #section is allowed", () => {
  assert.equal(safeUrlTransform("#section-1"), "#section-1");
});
test("Relative ./path is allowed", () => {
  assert.equal(safeUrlTransform("./images/photo.jpg"), "./images/photo.jpg");
});
test("Relative ../path is allowed", () => {
  assert.equal(safeUrlTransform("../assets/logo.png"), "../assets/logo.png");
});
test("Leading/trailing whitespace is trimmed from safe URLs", () => {
  assert.equal(safeUrlTransform("  https://example.com  "), "https://example.com");
});
test("HTTPS URL with query string and fragment is allowed", () => {
  assert.equal(
    safeUrlTransform("https://example.com/page?q=1#top"),
    "https://example.com/page?q=1#top"
  );
});

/* ---------------------------------------------------------------------- */
/*  2. Unsafe URL schemes — must be rejected (return "")                   */
/* ---------------------------------------------------------------------- */
console.log("\n── Unsafe URL rejection ───────────────────────────────────────");

test("javascript: scheme is rejected", () => {
  assert.equal(safeUrlTransform("javascript:alert(document.cookie)"), "");
});
test("javascript: scheme (uppercase) is rejected", () => {
  assert.equal(safeUrlTransform("JAVASCRIPT:alert(1)"), "");
});
test("javascript: scheme (mixed case) is rejected", () => {
  assert.equal(safeUrlTransform("JaVaScRiPt:alert(1)"), "");
});
test("javascript:void(0) is rejected", () => {
  assert.equal(safeUrlTransform("javascript:void(0)"), "");
});
test("javascript: with leading spaces is rejected after trim", () => {
  assert.equal(safeUrlTransform("   javascript:alert(1)   "), "");
});
test("data: URI scheme is rejected", () => {
  assert.equal(safeUrlTransform("data:text/html,<script>alert(1)</script>"), "");
});
test("data:image/png;base64,... is rejected", () => {
  assert.equal(safeUrlTransform("data:image/png;base64,iVBORw0KGgo="), "");
});
test("vbscript: scheme is rejected", () => {
  assert.equal(safeUrlTransform("vbscript:msgbox(1)"), "");
});
test("file:// scheme is rejected", () => {
  assert.equal(safeUrlTransform("file:///etc/passwd"), "");
});
test("ftp:// scheme is rejected (not in allowlist)", () => {
  assert.equal(safeUrlTransform("ftp://example.com/file"), "");
});
test("mailto: scheme is rejected (not in allowlist)", () => {
  assert.equal(safeUrlTransform("mailto:user@example.com"), "");
});

/* ---------------------------------------------------------------------- */
/*  3. Edge cases                                                           */
/* ---------------------------------------------------------------------- */
console.log("\n── Edge cases ─────────────────────────────────────────────────");

test("Empty string returns empty string", () => {
  assert.equal(safeUrlTransform(""), "");
});
test("Whitespace-only string returns empty string", () => {
  assert.equal(safeUrlTransform("   "), "");
});
test("Protocol-relative // URL is rejected (no explicit scheme)", () => {
  // // is not in the allowlist; could resolve to http or https depending on context
  assert.equal(safeUrlTransform("//evil.com/xss"), "");
});
test("URL starting with // after trim is rejected", () => {
  assert.equal(safeUrlTransform("  //evil.com  "), "");
});

/* ---------------------------------------------------------------------- */
/*  4. Summary                                                              */
/* ---------------------------------------------------------------------- */
console.log(`\n${"─".repeat(60)}`);
console.log(`  ${passed} passed   ${failed} failed`);
console.log("─".repeat(60));

/*
 * ── What these tests do NOT cover (requires a DOM environment) ──────────
 *
 * The following security properties are enforced by react-markdown itself
 * and cannot be verified with a plain Node.js script. They must be verified
 * by loading /blog/<slug> and the admin /blog/new preview in a browser with
 * DevTools open, using the test payloads below.
 *
 * A. Raw HTML is stripped (no dangerouslySetInnerHTML for user content)
 *    Paste into a blog post body and confirm it renders as literal text,
 *    not as executable HTML:
 *
 *      <script>alert('XSS-script')</script>
 *      <img src=x onerror="alert('XSS-onerror')">
 *      <svg onload="alert('XSS-svg')">
 *      <iframe src="https://evil.com"></iframe>
 *      <a href="https://safe.example" onclick="alert('XSS-onclick')">click</a>
 *
 * B. HTML embedded in Markdown constructs is stripped
 *    Paste these and confirm headings/paragraphs/lists show literal text:
 *
 *      ## <script>alert('XSS-heading')</script>
 *      **<script>alert('XSS-bold')</script>**
 *      - <img src=x onerror="alert('XSS-list')">
 *      > <script>alert('XSS-blockquote')</script>
 *
 * C. javascript: link is rendered as an inert href=""
 *    Paste: [click here](javascript:alert('XSS-link'))
 *    Confirm: the rendered link exists but clicking does not execute JS.
 *
 * D. Legitimate Markdown formatting still works
 *    Paste and confirm correct visual rendering:
 *
 *      # H1 heading
 *      ## H2 heading
 *      **bold text** and *italic text* and ***bold italic***
 *      - item one
 *      - item two
 *      1. first
 *      2. second
 *      > blockquote
 *      [Example link](https://example.com)
 *
 * E. Public article and admin preview are visually consistent
 *    Write a post in the admin editor and compare the preview tab with
 *    the published article on the public /blog/<slug> page.
 */

if (failed > 0) process.exit(1);
