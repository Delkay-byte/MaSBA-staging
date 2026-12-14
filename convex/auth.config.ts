import type { AuthConfig } from 'convex/server';

/**
 * Google OpenID Connect.
 *
 * The frontend obtains a Google ID token (not the Drive access token) and gives
 * it to Convex. Convex verifies issuer, audience, signature and expiry.
 * applicationID must exactly equal the Google Web OAuth client ID.
 *
 * Set GOOGLE_CLIENT_ID in the Convex deployment environment before deploying.
 */
export default {
  providers: [
    {
      domain: 'https://accounts.google.com',
      applicationID: process.env.GOOGLE_CLIENT_ID ?? 'OWNER_ACTION_REQUIRED',
    },
  ],
} satisfies AuthConfig;
