import type { AuthConfig } from 'convex/server';

/**
 * Convex verifies tokens issued by the Sheree API (sheree-backend). The app
 * gets one from `POST /v1/auth/convex-token`: ES256, audience `convex`, `sub` =
 * the account's UUID (`users.id`), the same id used by bookings, profiles and
 * notifications, so messaging identities never change. Nothing in the
 * messaging backend reads the app's Customer/Professional mode.
 *
 * WHY `type: "customJwt"` AND NOT THE OIDC `domain` FORM
 * -----------------------------------------------------
 * The compact `{ domain, applicationID }` shape makes Convex run OIDC discovery
 * and validate an **OIDC ID token**. Our token is an ordinary signed access
 * token, which that path rejects ("Could not parse as OIDC ID token"). The
 * `customJwt` form verifies the signature against the issuer's JWKS and then
 * checks `iss` and `aud`, which is exactly what our token is built for.
 * (Convex supports only RS256 and ES256 here.)
 *
 * Both staging backends (Railway and a local `start:staging`) sign with the
 * same key and differ only in `iss`; Convex fetches the keys from Railway
 * because it can't reach a laptop. Production gets its own entry at cutover.
 */
const SHEREE_API_JWKS = 'https://sheree-backend-production.up.railway.app/.well-known/jwks.json';
const SHEREE_API_ISSUERS = [
  'https://api.sheree.world',
  'https://sheree-backend-production.up.railway.app',
  'https://api.staging.sheree.test',
];

export default {
  providers: SHEREE_API_ISSUERS.map((issuer) => ({
    type: 'customJwt' as const,
    issuer,
    jwks: `${SHEREE_API_JWKS}?v=1`,
    algorithm: 'ES256' as const,
    applicationID: 'convex',
  })),
} satisfies AuthConfig;

