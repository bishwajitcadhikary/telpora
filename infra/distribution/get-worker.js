/**
 * Cloudflare Worker for `get.telpora.com`.
 *
 * Routes:
 *   GET /            -> serves infra/distribution/install.sh (cached 5m at edge)
 *   GET /install.sh  -> serves infra/distribution/install.sh (cached 5m at edge)
 *   GET /*           -> redirects to https://telpora.com/download
 */
const INSTALL_SH_UPSTREAM =
  "https://raw.githubusercontent.com/telpora/telpora/main/infra/distribution/install.sh";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/install.sh") {
      const upstream = await fetch(INSTALL_SH_UPSTREAM, {
        cf: { cacheEverything: true, cacheTtl: 300 },
      });
      if (!upstream.ok) {
        return new Response("Installer temporarily unavailable.\n", {
          status: 502,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }
      return new Response(upstream.body, {
        status: 200,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "public, max-age=300",
        },
      });
    }

    return Response.redirect("https://telpora.com/download", 302);
  },
};
