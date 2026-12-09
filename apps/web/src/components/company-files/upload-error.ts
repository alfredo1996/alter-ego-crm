import type { FileUploadError } from "@/hooks/use-company-files"
import type { Translator } from "@/lib/translate"

/** A failed upload said in the app's language (the error's own message is the English the logs keep). */
export function uploadErrorText(t: Translator, err: FileUploadError): string {
  return t("files.uploadFailed", { name: err.fileName, reason: err.reason || t("files.unknownReason") })
}
