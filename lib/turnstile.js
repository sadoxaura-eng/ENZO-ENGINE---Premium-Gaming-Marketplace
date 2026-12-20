export async function verifyTurnstile(token, req, expectedAction) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || !process.env.TURNSTILE_SITE_KEY) {
    return { ok: false, status: 503, error: "Bot protection is not configured. Please contact the store administrator." };
  }
  if (typeof token !== "string" || token.length < 10 || token.length > 2048) {
    return { ok: false, status: 400, error: "Complete the CAPTCHA challenge first." };
  }
  try {
    const body = new URLSearchParams({ secret, response: token });
    const forwarded = req.headers["x-forwarded-for"];
    const remoteip = typeof forwarded === "string" ? forwarded.split(",")[0].trim() : "";
    if (remoteip) body.set("remoteip", remoteip);
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    });
    const result = await response.json();
    if (!response.ok || !result.success || result.action !== expectedAction) {
      return { ok: false, status: 403, error: "CAPTCHA check failed. Please try again." };
    }
    return { ok: true };
  } catch (error) {
    console.error("Turnstile verification failed:", error?.message || error);
    return { ok: false, status: 503, error: "CAPTCHA service is temporarily unavailable. Try again." };
  }
}
