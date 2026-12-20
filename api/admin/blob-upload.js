import { handleUpload } from "@vercel/blob/client";
import { isAdminRequest } from "../../lib/admin-auth.js";

export default async function handler(req, res) {
  const tokenEntry = Object.entries(process.env).find(([key, value]) => /(?:^|_)BLOB_READ_WRITE_TOKEN$/.test(key) && value);
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN || tokenEntry?.[1];
  const tokenVariable = process.env.BLOB_READ_WRITE_TOKEN ? "BLOB_READ_WRITE_TOKEN" : (tokenEntry?.[0] || null);

  // Safe preflight: report configuration state without ever returning the secret.
  if (req.method === "GET") {
    if (!isAdminRequest(req)) return res.status(401).json({ error: "Admin session expired. Log in again." });
    if (!blobToken) return res.status(503).json({ error: "No Blob read-write token is available to this deployment. Check the Blob connection and its read-write token environment variable." });
    return res.status(200).json({ ok: true, tokenVariable });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!isAdminRequest(req)) return res.status(401).json({ error: "Unauthorized" });
  if (!blobToken) {
    return res.status(503).json({ error: "Blob read-write token is missing. Reconnect the Blob store and add its read-write token to this Vercel project." });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const result = await handleUpload({
      body,
      request: req,
      token: blobToken,
      onBeforeGenerateToken: async (pathname) => {
        if (!isAdminRequest(req)) throw new Error("Admin session expired. Log in again.");
        const isApk = /^products\/apk\/[a-zA-Z0-9._-]+\.apk$/i.test(pathname);
        const isImage = /^products\/images\/[a-zA-Z0-9._-]+\.(png|jpe?g|webp)$/i.test(pathname);
        if (!isApk && !isImage) throw new Error("Unsupported upload path or file type.");
        return {
          allowedContentTypes: isApk
            ? ["application/vnd.android.package-archive", "application/octet-stream", "application/zip"]
            : ["image/jpeg", "image/png", "image/webp"],
          maximumSizeInBytes: isApk ? 500 * 1024 * 1024 : 10 * 1024 * 1024,
          addRandomSuffix: true,
          allowOverwrite: false
        };
      }
    });

    return res.status(200).json(result);
  } catch (error) {
    console.error("Admin Blob upload authorization failed:", error?.message || error);
    return res.status(400).json({ error: error?.message || "Upload authorization failed." });
  }
}
