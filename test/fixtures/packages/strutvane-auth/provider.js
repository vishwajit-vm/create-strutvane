// TEST STAND-IN for @strutvane/auth/provider (create-strutvane's tests only). The real default
// export is a Provider object (createAuthProvider()) that the skeleton's bootstrap/providers.ts
// lists after AppServiceProvider; it mounts sign-in under the app's API prefix (/api/v1/auth).
// The stand-in only has the shape, so a generated app with sign-in boots and runs its own tests.

/** Create a provider object (a factory, like the real one: fresh state per app). */
export function createAuthProvider() {
  return {
    name: 'auth',
    register() {},
    boot() {},
  }
}

const provider = createAuthProvider()

export default provider
