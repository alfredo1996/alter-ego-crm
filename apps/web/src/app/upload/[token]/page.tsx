import { notFound } from "next/navigation"

import { UploadFile } from "@/components/upload/upload-file"
import { uploadPageState } from "@/lib/upload-page"
import { enabledToolNames } from "@/modules"

import type { Metadata } from "next"

// The token is the secret: it must not leave in a Referer or reach a search index.
export const metadata: Metadata = { title: "Upload the File", referrer: "no-referrer", robots: { index: false, follow: false } }

// Read per request: the link's state changes under the page.
export const dynamic = "force-dynamic"

/** The page behind create_upload_url's pageUrl: no sign-in, the token in the address is the credential (outside (app), so no AuthGuard). */
export default async function UploadPage({ params }: { params: Promise<{ token: string }> }) {
  // The link belongs to the plugin that owns invoice files: with it off there is no such page, as for the route.
  if (!enabledToolNames().has("create_upload_url")) notFound()
  const { token } = await params
  return <UploadFile token={token} view={await uploadPageState(token)} />
}
