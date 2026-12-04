# Vitest 5 upgrade

The requested test-toolchain versions are pinned together at 5.1.2. Application dependencies, test assertions, and coverage file patterns are unchanged.

## Migration changes

- `vitest` and `@vitest/coverage-v8` both request exactly 5.1.2, keeping their peer versions aligned.
- The project targets Node 22.12+ within Node 22. `.nvmrc` pins 22.22.1 for development and CI; the package engine selects the same major version for Vercel builds.
- The old `glob` and `test-exclude` minimatch overrides are removed from the target manifest. They were workarounds for the Vitest 3 coverage dependency chain, which the new provider replaces.
- `.vitest/` is ignored because Vitest 5 uses it for generated reports and attachments.
- The explicit coverage include/exclude patterns and text, HTML, and LCOV reporters are retained. No coverage exclusions or test timeouts were added.

The existing configuration already uses public Vitest imports, supported coverage options, and explicit mock cleanup. There are no nested hoisted mocks, custom pools, or deprecated runner entry points to migrate. The Jest DOM matchers are used in jsdom tests, not Vitest browser mode. A direct Vite 8 transform check confirms that React's automatic JSX runtime works with the current configuration, so an additional React plugin is unnecessary for these tests.

See the official [Vitest 5 migration guide](https://vitest.dev/guide/migration/) and [Vitest 4 migration guide](https://v4.vitest.dev/guide/migration.html) for the changes across both major versions. Coverage remapping and glob matching changed upstream; coverage remains configured for the same application files under 5.1.2.

## Installation status

Vitest and `@vitest/coverage-v8` are installed and locked at 5.1.2. The earlier registry restriction no longer describes the installed tree. Both packages use matching exact versions, without dependency overrides.

## Verification and security

Run `npm run check`, `npm run test:coverage` and `npm audit` against the locked tree. The application integration is tested with Vitest 5.1.2. `cross-spawn` resolves to 7.1.2. Historical findings from the removed Vitest 3 dependency tree are not a current audit result. A live npm audit is needed to establish the current vulnerability total; do not infer zero findings from passing tests.
