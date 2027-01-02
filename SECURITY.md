# Security Policy

## Reporting a Vulnerability

Tessera runs entirely locally in the browser with no external backend; the only network requests are the optional online favicon lookups for public hostnames (Settings → Icons). If you find a security issue (for example, XSS in bookmark rendering, unsafe URL handling, or overly broad extension permissions), please report it privately via GitHub Security Advisories rather than opening a public issue.

## Host permissions

Tessera declares three `host_permissions` origins — `https://www.google.com/*`, `https://*.gstatic.com/*`, and `https://icons.duckduckgo.com/*` — because the optional online favicon fallback fetches icon images from these services without CORS headers when it is enabled. Chromium grants host permission for the whole origin regardless of any path in the pattern, so the manifest lists the honest origin patterns instead of narrower-looking path patterns.

Runtime code in `src/platform/remote-favicon.ts` restricts requests strictly to the favicon endpoints on those origins (`https://www.google.com/s2/favicons` and `https://icons.duckduckgo.com/ip3/<host>.ico`) and only accepts HTTPS responses (including redirects) that stay on `www.google.com`, `icons.duckduckgo.com`, or `*.gstatic.com`. Only public hostnames are requested (never bookmark paths or local/private addresses), credentials are omitted, and the requests are bounded by timeout, size, concurrency, and the "Load sharp and missing favicons online" setting.
