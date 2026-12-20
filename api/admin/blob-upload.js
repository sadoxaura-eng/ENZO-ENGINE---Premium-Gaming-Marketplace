import { handleUpload } from "@vercel/blob/client";
import { isAdminRequest } from "../../lib/admin-auth.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!isAdminRequest(req)) return res.status(401).json({ error: "Unauthorized" });
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(503).json({ error: "Blob storage is not connected. Check BLOB_READ_WRITE_TOKEN in Vercel." });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers || {})) {
      if (value !== undefined && !["content-length", "transfer-encoding", "host"].includes(key.toLowerCase())) headers.set(key, Array.isArray(value) ? value.join(",") : String(value));
    }
    const host = req.headers.host || "localhost";
    const request = new Request("https://" + host + (req.url || "/api/admin/blob-upload"), {
      method: "POST",
      headers,
      body: JSON.stringify(body)
    });

    const result = await handleUpload({
      body,
      request,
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
