/**
 * Whether App Check starts in a build (#10): a reCAPTCHA site key, the Firebase backend and no emulator (the
 * mock has no Firebase, and the emulators ignore tokens). One answer for the client (firebase-client.ts, the
 * sign-in page) and for the Content-Security-Policy (next.config.ts), so the policy opens reCAPTCHA exactly
 * when it runs. No imports: next.config.ts loads it before the app's path aliases exist.
 */
export function appCheckRuns(siteKey: string | undefined, backend: string | undefined, emulator: boolean): boolean {
  return Boolean(siteKey) && backend === "firebase" && !emulator
}
