/**
 * Runs `interact` (native events) and stops where a person's next key or click would find the page: with what React
 * draws at once, not with what it leaves for a moment later (a transition), which `fireEvent` and `act` wait for.
 */
export async function withoutWaiting(interact: () => void): Promise<void> {
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const before = env.IS_REACT_ACT_ENVIRONMENT
  env.IS_REACT_ACT_ENVIRONMENT = false
  try {
    interact()
    await Promise.resolve()
  } finally {
    env.IS_REACT_ACT_ENVIRONMENT = before
  }
}
