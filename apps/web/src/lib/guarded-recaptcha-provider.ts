import { ReCaptchaEnterpriseProvider } from "firebase/app-check"

/**
 * How long a token request waits for reCAPTCHA. The SDK waits for the script with no timeout and no
 * onerror, so where Google's script cannot load (a blocker, a filtering DNS, a proxy, a blocked region) every
 * Auth and Firestore request waits for ever, with nothing enforced. 5 s covers a script and an exchange on a
 * slow phone. Once it has given up, requests fail at once until reCAPTCHA answers.
 */
export const RECAPTCHA_TIMEOUT_MS = 5000

/**
 * The SDK's provider, giving up after RECAPTCHA_TIMEOUT_MS. The SDK then sends its placeholder token: a
 * deployment that does not enforce App Check goes ahead, one that does answers with an error the app shows.
 *
 * It overrides `getToken`, which the SDK marks @internal and leaves out of its typings; it is also the only
 * hook, since CustomProvider cannot reach the reCAPTCHA token. guarded-recaptcha-provider.test.ts runs
 * against the real SDK and fails if the method goes.
 */
export class GuardedReCaptchaProvider extends ReCaptchaEnterpriseProvider {
  private pending?: Promise<unknown>
  private gaveUp = false

  async getToken() {
    if (!this.pending) {
      // @ts-expect-error getToken is @internal: absent from the typings, present at run time.
      const request: Promise<unknown> = super.getToken()
      const settle = () => {
        this.pending = undefined
        this.gaveUp = false
      }
      request.then(settle, settle)
      this.pending = request
    }
    const request = this.pending
    if (this.gaveUp) throw new Error("reCAPTCHA did not answer")
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        this.gaveUp = true
        reject(new Error("reCAPTCHA did not answer"))
      }, RECAPTCHA_TIMEOUT_MS)
    })
    try {
      return await Promise.race([request, timeout])
    } finally {
      clearTimeout(timer)
    }
  }
}
