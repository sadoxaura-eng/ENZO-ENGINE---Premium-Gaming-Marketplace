import { issueSignedToken } from "@vercel/blob";
import { handleUploadPresigned } from "@vercel/blob/client";
import { isAdminRequest } from "../../lib/admin-auth.js";

export default async function handler(req, res) {
  if (req.method === "GET") {
    if (!isAdminRequest(req)) return res.status(401).json({ error: "Admin session expired. Log in again." });
    const missing = [];
    if (!process.env.BLOB_STORE_ID) missing.push("BLOB_STORE_ID");
    if (!process.env.VERCEL_OIDC_TOKEN) missing.push("VERCEL_OIDC_TOKEN");
    if (!process.env.BLOB_WEBHOOK_PUBLIC_KEY) missing.push("BLOB_WEBHOOK_PUBLIC_KEY");
    if (missing.length) {
      return res.status(503).json({
        error: "Vercel Blob presigned upload setup is incomplete. Reconnect the Blob store to Production and ensure these connection variables are available: " + missing.join(", ")
      });
    }
    return res.status(200).json({ ok: true, method: "presigned-oidc" });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!isAdminRequest(req)) return res.status(401).json({ error: "Unauthorized" });

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const result = await handleUploadPresigned({
      body,
      request: req,
      webhookPublicKey: process.env.BLOB_WEBHOOK_PUBLIC_KEY,
      getSignedToken: async (pathname) => {
        if (!isAdminRequest(req)) throw new Error("Admin session expired. Log in again.");
        const isApk = /^products\/apk\/[a-zA-Z0-9._-]+\.apk$/i.test(pathname);
        const isImage = /^products\/images\/[a-zA-Z0-9._-]+\.(png|jpe?g|webp)$/i.test(pathname);
        if (!isApk && !isImage) throw new Error("Unsupported upload path or file type.");

        const allowedContentTypes = isApk
          ? ["application/vnd.android.package-archive", "application/octet-stream", "application/zip"]
          : ["image/jpeg", "image/png", "image/webp"];
        const maximumSizeInBytes = isApk ? 500 * 1024 * 1024 : 10 * 1024 * 1024;
        const token = await issueSignedToken({
          pathname,
          operations: ["put"],
          allowedContentTypes,
          maximumSizeInBytes,
          validUntil: Date.now() + 15 * 60 * 1000
        });

        return {
          token,
          urlOptions: {
            allowedContentTypes,
            maximumSizeInBytes,
            addRandomSuffix: true,
            allowOverwrite: false,
            validUntil: Date.now() + 10 * 60 * 1000
          }
        };
      }
    });

    return res.status(200).json(result);
  } catch (error) {
    console.error("Admin Blob presigned upload failed:", error?.message || error);
    return res.status(400).json({ error: error?.message || "Presigned upload authorization failed." });
  }
}
