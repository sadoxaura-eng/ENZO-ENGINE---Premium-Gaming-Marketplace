const VERCEL_API_ORIGIN = "https://enzo-engine.vercel.app";

export async function onRequest(context) {
  const incoming = new URL(context.request.url);
  const upstream = new URL(incoming.pathname + incoming.search, VERCEL_API_ORIGIN);

  const headers = new Headers(context.request.headers);
  headers.delete("host");
  headers.set("x-forwarded-host", incoming.host);
  headers.set("x-forwarded-proto", incoming.protocol.replace(":", ""));
  headers.set("x-enzo-cloudflare-proxy", "1");

  const init = {
    method: context.request.method,
    headers,
    redirect: "manual"
  };

  if (context.request.method !== "GET" && context.request.method !== "HEAD") {
    init.body = context.request.body;
  }

  try {
    const upstreamRequest = new Request(upstream.toString(), init);
    const response = await fetch(upstreamRequest);
    const responseHeaders = new Headers(response.headers);
    responseHeaders.set("Cache-Control", "no-store");
    responseHeaders.delete("server-timing");

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders
    });
  } catch (error) {
    return Response.json(
      { error: "ENZO ENGINE API is temporarily unavailable", detail: "The Cloudflare-to-Vercel connection failed." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
