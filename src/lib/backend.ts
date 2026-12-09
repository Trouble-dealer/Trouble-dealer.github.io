import { createClient } from '@supabase/supabase-js';
import { validatePublicBackend } from './backend-config';
import { communityConfig } from '../../community.config.mjs';
export const backendConfig = validatePublicBackend(
  import.meta.env.PUBLIC_SUPABASE_URL || communityConfig.url,
  import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY || communityConfig.publishableKey,
);
export const authEnabled = backendConfig.configured && (import.meta.env.PUBLIC_AUTH_EMAIL_READY === 'true' || communityConfig.emailReady);
export const backend = backendConfig.configured ? createClient(backendConfig.url, backendConfig.key, {
  auth: { flowType: 'pkce', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true },
}) : null;

export { backendError, isAuthServiceFailure } from './backend-errors';
