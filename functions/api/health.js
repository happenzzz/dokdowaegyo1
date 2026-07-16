export function onRequestGet({ env }) {
  const model = env.GEMINI_MODEL || "gemini-3.5-flash";

  return Response.json(
    {
      ok: true,
      aiReady: Boolean(env.GEMINI_API_KEY),
      provider: "Google Gemini",
      model: env.GEMINI_API_KEY ? model : null,
      platform: "Cloudflare Pages Functions",
    },
    {
      headers: responseHeaders({ "Cache-Control": "no-store" }),
    },
  );
}

export function onRequest() {
  return Response.json(
    { error: "이 주소는 GET 요청에만 사용합니다." },
    {
      status: 405,
      headers: responseHeaders({ Allow: "GET", "Cache-Control": "no-store" }),
    },
  );
}

function responseHeaders(extra = {}) {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    ...extra,
  };
}
