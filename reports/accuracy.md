# Accuracy on honojs/hono

Sample: 20 issues from the last 365 days that maintainers had already labelled, sampled evenly by kind (up to 10 per kind) because the raw issue stream is mostly bugs.
The target is the kind the human label implies. Engine: keyword baseline (no model configured).

| Engine | Decided | Correct | Accuracy |
| --- | --- | --- | --- |
| Crew classifier | 20 | 16 | 80% |
| Keyword baseline | 20 | 16 | 80% |

Abstentions (no valid JSON decision): 0 of 20.
Cost of the run: $0.000000 for 0 tokens over 0 calls.

## Per kind (crew classifier)

| Kind | Precision | Recall | Issues |
| --- | --- | --- | --- |
| bug | 71.4% | 100% | 10 |
| feature | 100% | 60% | 10 |

## Per issue

| Issue | Human | Crew | Baseline |
| --- | --- | --- | --- |
| [#5792](https://github.com/honojs/hono/issues/5792) toSSG fails with "Path traversal detected" when dir is / (jo | bug | bug | bug |
| [#5789](https://github.com/honojs/hono/issues/5789) `hono/jsx`: an async component inside a component that calls | bug | bug | bug |
| [#5782](https://github.com/honojs/hono/issues/5782) jsx/dom: #5779 made list updates slower (a full scan and a S | bug | bug | bug |
| [#5785](https://github.com/honojs/hono/issues/5785) ErrorBoundary `fallbackRender` "no error" test can't fail: ` | bug | bug | bug |
| [#5787](https://github.com/honojs/hono/issues/5787) Import order in dist varies between builds | bug | bug | bug |
| [#5777](https://github.com/honojs/hono/issues/5777) ParsedJSONValue is not exported, so declaration emit inlines | bug | bug | bug |
| [#5755](https://github.com/honojs/hono/issues/5755) Pattern Router will match the `//foo` handler when "/foo" pa | bug | bug | bug |
| [#5760](https://github.com/honojs/hono/issues/5760) proxy(): a request with `Expect: 100-continue` fails with 50 | bug | bug | bug |
| [#5742](https://github.com/honojs/hono/issues/5742) Middleware variables are typed as `never` in `c.get()` when  | bug | bug | bug |
| [#5778](https://github.com/honojs/hono/issues/5778) `hono/jsx/dom`: focus is lost when an item is added to a lis | bug | bug | bug |
| [#5784](https://github.com/honojs/hono/issues/5784) jsx/signal: each signal and computed gets its own hidden cla | feature | bug | bug |
| [#5783](https://github.com/honojs/hono/issues/5783) jsx/dom: unmounting removes every descendant DOM node one by | feature | bug | bug |
| [#5713](https://github.com/honojs/hono/issues/5713) jsx/signal: a way to touch the DOM from a component without  | feature | feature | feature |
| [#4949](https://github.com/honojs/hono/issues/4949) Feature Request: Split adapters into separate packages | feature | feature | feature |
| [#1561](https://github.com/honojs/hono/issues/1561) Stripe webhooks express middleware implementation in hono  | feature | feature | feature |
| [#4506](https://github.com/honojs/hono/issues/4506) Add support for Cloudflare's Websocket Hibernation API | feature | feature | feature |
| [#5659](https://github.com/honojs/hono/issues/5659) @hono/aws-lambda: Preserve UTF-8 BOM in non-Base64 responses | feature | feature | feature |
| [#3908](https://github.com/honojs/hono/issues/3908) `Content-Type` header only works with `ctx.body()` | feature | bug | bug |
| [#4765](https://github.com/honojs/hono/issues/4765) BUG: RPC types broken when using arrow function with a Promi | feature | bug | bug |
| [#5617](https://github.com/honojs/hono/issues/5617) `hono/jsx/dom`: reuse the existing DOM in `hydrateRoot` | feature | feature | feature |

