import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const query = vi.hoisted(() => ({ value: "" }))
const signIn = vi.hoisted(() => vi.fn())
const lookup = vi.hoisted(() => vi.fn())
const assigned = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/login",
  useSearchParams: () => new URLSearchParams(query.value),
}))
// One stable object: a fresh `user` each render re-runs the consent's lookup effect, which sets state, which
// renders again, so the lookups never stop and one outlives the test's fetch stub (a real request, in happy-dom 21).
const auth = vi.hoisted(() => ({
  user: { id: "u1", email: "marta@nordwind.example" },
  loading: false,
  signIn,
  signUp: vi.fn(),
  getIdToken: vi.fn(),
}))
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth }))

import { LocaleProvider } from "@/components/locale-provider"
import { useSettingsStore } from "@/stores/settings-store"

import { AuthShell } from "../auth-shell"
import { AuthorizeConsent } from "../authorize-consent"
import { LoginForm } from "../login-form"
import { RegisterForm } from "../register-form"

beforeEach(() => {
  lookup.mockReset()
  lookup.mockResolvedValue({ valid: true, clientName: "Claude" })
  vi.stubGlobal("fetch", async (url: string) => {
    if (String(url).startsWith("/api/oauth/client")) return { ok: true, json: async () => lookup(url) }
    throw new Error("unexpected " + url)
  })
  vi.stubGlobal("location", {
    set href(v: string) {
      assigned(v)
    },
    pathname: "/oauth/authorize",
    search: "",
  })
})

afterEach(() => {
  useSettingsStore.setState({ language: "en" })
  vi.unstubAllGlobals()
  assigned.mockReset()
  query.value = ""
})

describe("sign-in", () => {
  it("is one h1 under the brand, and says why a sign-in failed as an alert", async () => {
    signIn.mockRejectedValueOnce(new Error("Invalid email or password"))
    render(<AuthShell><LoginForm /></AuthShell>)
    expect(screen.getByRole("main")).toContainElement(screen.getByText("Alter Ego"))
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Sign In"])
    expect(screen.queryByRole("link", { name: "Sign up" })).toBeNull()
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "marta@nordwind.example" } })
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } })
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }))
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password")
  })
})

describe("sign-up", () => {
  it("is closed: no form, and the way back to sign-in", () => {
    render(<RegisterForm />)
    expect(screen.getByRole("heading", { level: 1, name: "Sign-Up Is Closed" })).toBeInTheDocument()
    expect(screen.getByText("This app is private, so new accounts can't be created.")).toBeInTheDocument()
    expect(screen.queryByLabelText("Email")).toBeNull()
    expect(screen.queryByRole("button", { name: "Create Account" })).toBeNull()
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login")
  })
})

describe("the OAuth consent", () => {
  it("asks for approval with an h1 and both choices", async () => {
    query.value = "client_id=c1&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb&response_type=code&code_challenge=x&code_challenge_method=S256"
    render(<AuthorizeConsent />)
    await screen.findByRole("button", { name: "Approve" })
    expect(screen.getByRole("heading", { level: 1, name: "Authorize Connector" })).toBeInTheDocument()
    expect(screen.getByText("Signed in as marta@nordwind.example")).toBeInTheDocument()
    // Both products sit behind the connector, so the copy names neither.
    expect(screen.getByText(/connect to your Alter Ego data/)).toBeInTheDocument()
    expect(screen.queryByText(/CRM/)).toBeNull()
    expect(screen.getByRole("button", { name: "Approve" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Deny" })).toBeInTheDocument()
  })

  it("explains a broken link as an alert, with nothing to approve", () => {
    render(<AuthorizeConsent />)
    expect(screen.getByRole("alert")).toHaveTextContent("missing client_id or redirect_uri")
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull()
  })

  const link = (uri: string) =>
    `client_id=c1&redirect_uri=${encodeURIComponent(uri)}&state=s1&response_type=code&code_challenge=x&code_challenge_method=S256`

  it.each([
    ["a javascript: URI", "javascript:alert(1)//"],
    ["an unregistered https URI", "https://evil.example/cb"],
  ])("offers neither choice and goes nowhere for %s", async (_n, uri) => {
    query.value = link(uri)
    lookup.mockResolvedValue({ valid: false })
    render(<AuthorizeConsent />)
    expect(await screen.findByRole("alert")).toHaveTextContent("This connector's return address isn't registered.")
    expect(screen.queryByRole("button", { name: "Deny" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull()
    expect(assigned).not.toHaveBeenCalled()
  })

  it("sends Deny to the registered URI with access_denied and state", async () => {
    query.value = link("https://claude.ai/cb")
    render(<AuthorizeConsent />)
    fireEvent.click(await screen.findByRole("button", { name: "Deny" }))
    await waitFor(() => expect(assigned).toHaveBeenCalledWith("https://claude.ai/cb?error=access_denied&state=s1"))
    expect(lookup).toHaveBeenCalledWith(`/api/oauth/client?client_id=c1&redirect_uri=${encodeURIComponent("https://claude.ai/cb")}`)
    // Once: a fresh `user` per render would re-run the lookup effect on every render.
    expect(lookup).toHaveBeenCalledTimes(1)
  })

  it("drops the verdict when the link changes, so Deny can never go to the unchecked URI", async () => {
    query.value = link("https://claude.ai/cb")
    const { rerender } = render(<AuthorizeConsent />)
    await screen.findByRole("button", { name: "Deny" })
    lookup.mockReturnValue(new Promise(() => {})) // the new pair's check never answers
    query.value = link("javascript:alert(1)//")
    rerender(<AuthorizeConsent />)
    expect(screen.queryByRole("button", { name: "Deny" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull()
    expect(assigned).not.toHaveBeenCalled()
  })

  it.each([
    ["an empty scope", "%20"],
    ["only unknown scopes", "read"],
  ])("offers nothing to approve for %s", async (_n, scope) => {
    query.value = link("https://claude.ai/cb") + `&scope=${scope}`
    render(<AuthorizeConsent />)
    expect(await screen.findByRole("alert")).toHaveTextContent("asks for no access that can be granted")
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull()
  })

  it("lists exactly the scopes that will be granted", async () => {
    query.value = link("https://claude.ai/cb") + "&scope=data%3Aread%20read"
    render(<AuthorizeConsent />)
    await screen.findByRole("button", { name: "Approve" })
    const items = screen.getAllByRole("listitem")
    expect(items).toHaveLength(1)
    expect(items[0]).toHaveTextContent(/^•Read your pipeline, clients and contracts; invoices/)
  })

  it("lists both scopes when none is asked for", async () => {
    query.value = link("https://claude.ai/cb")
    render(<AuthorizeConsent />)
    await screen.findByRole("button", { name: "Approve" })
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
  })
})

// The language is the stored setting, resolved by LocaleProvider after hydration.
function inLanguage(language: "en" | "it", node: React.ReactNode) {
  useSettingsStore.setState({ language })
  return <LocaleProvider>{node}</LocaleProvider>
}

describe.each([
  {
    language: "it" as const,
    heading: "Accedi",
    submit: "Accedi",
    emailError: "Inserisci un indirizzo email valido",
    passwordError: "La password deve avere almeno 6 caratteri",
    closed: "Registrazione chiusa",
    closedBody: "Questa app è privata, quindi non si possono creare nuovi account.",
    link: "Accedi",
    consent: "Autorizza il connettore",
    approve: "Approva",
    deny: "Rifiuta",
    read: /^•Leggere i tuoi dati: pipeline, clienti e contratti; fatture, costi e prima nota/,
    signedIn: "Accesso eseguito come marta@nordwind.example",
    badCredentials: "Email o password non corrette",
    tooMany: "Troppi tentativi. Riprova più tardi.",
  },
  {
    language: "en" as const,
    heading: "Sign In",
    submit: "Sign In",
    emailError: "Please enter a valid email",
    passwordError: "Password must be at least 6 characters",
    closed: "Sign-Up Is Closed",
    closedBody: "This app is private, so new accounts can't be created.",
    link: "Sign in",
    consent: "Authorize Connector",
    approve: "Approve",
    deny: "Deny",
    read: /^•Read your pipeline, clients and contracts; invoices/,
    signedIn: "Signed in as marta@nordwind.example",
    badCredentials: "Invalid email or password",
    tooMany: "Too many attempts. Try again later.",
  },
])("the sign-in pages under $language", (t) => {
  it("sign-in has its heading, its button and its form errors in the language", async () => {
    render(inLanguage(t.language, <AuthShell><LoginForm /></AuthShell>))
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([t.heading])
    fireEvent.click(screen.getByRole("button", { name: t.submit }))
    expect(await screen.findByText(t.emailError)).toBeInTheDocument()
    expect(screen.getByText(t.passwordError)).toBeInTheDocument()
  })

  it.each([
    ["auth/invalid-credential", "badCredentials"],
    ["auth/wrong-password", "badCredentials"],
    ["auth/too-many-requests", "tooMany"],
  ] as const)("sign-in words the failure %s in the language", async (code, key) => {
    signIn.mockRejectedValueOnce(Object.assign(new Error(`Firebase: Error (${code}).`), { code }))
    render(inLanguage(t.language, <AuthShell><LoginForm /></AuthShell>))
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "marta@nordwind.example" } })
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "password123" } })
    fireEvent.click(screen.getByRole("button", { name: t.submit }))
    expect(await screen.findByRole("alert")).toHaveTextContent(new RegExp(`^${t[key]}$`))
  })

  it("sign-up is closed in the language, with the way back", () => {
    render(inLanguage(t.language, <RegisterForm />))
    expect(screen.getByRole("heading", { level: 1, name: t.closed })).toBeInTheDocument()
    expect(screen.getByText(t.closedBody)).toBeInTheDocument()
    expect(screen.getByRole("link", { name: t.link })).toHaveAttribute("href", "/login")
  })

  it("the consent asks in the language, and names the data in it", async () => {
    query.value = "client_id=c1&redirect_uri=https%3A%2F%2Fclaude.ai%2Fcb&response_type=code&code_challenge=x&code_challenge_method=S256&scope=data%3Aread"
    render(inLanguage(t.language, <AuthorizeConsent />))
    expect(await screen.findByRole("button", { name: t.approve })).toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 1, name: t.consent })).toBeInTheDocument()
    // The tab says it too: the route's own title is static English.
    expect(document.title).toBe(t.consent)
    expect(screen.getByRole("button", { name: t.deny })).toBeInTheDocument()
    expect(screen.getByText(t.signedIn)).toBeInTheDocument()
    expect(screen.getAllByRole("listitem")[0]).toHaveTextContent(t.read)
  })
})
