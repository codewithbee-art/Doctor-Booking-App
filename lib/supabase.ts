// =============================================================
// Browser / Client-side Supabase client
// =============================================================
// Safe for use in client components and browser code.
// Uses the public anon key (NEXT_PUBLIC_*) which respects RLS.
// =============================================================

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

// ---------------------------------------------------------------------------
// HMR-safe singleton guard
//
// In Next.js development, Hot Module Replacement can re-evaluate this module
// and call createClient() again. Each new GoTrueClient instance claims the
// same Navigator lock key ("lock:sb-<project>-auth-token"), causing
// NavigatorLockAcquireTimeoutError when auth operations run concurrently.
//
// Storing the instance on globalThis (= window in the browser) preserves
// the same client across HMR re-evaluations. In production, webpack module
// caching provides the same guarantee; this guard is effectively a no-op.
//
// The typeof window check keeps this strictly browser-scoped. On the server
// (SSR, Route Handlers, React Server Components) globalThis is the Node.js
// process global and caching there would persist a client — and its session
// state — across unrelated requests. Server-side code uses supabaseServer.ts
// or supabaseAdmin.ts (both have persistSession: false) instead.
// ---------------------------------------------------------------------------
type BrowserClient = SupabaseClient<Database>;
const g = globalThis as typeof globalThis & { _supabaseBrowserClient?: BrowserClient };

export const supabase: BrowserClient =
  typeof window === "undefined"
    ? // Server fallback: this module should not be imported on the server, but
      // if it is, return a fresh instance so no session leaks between requests.
      createClient<Database>(supabaseUrl, supabaseAnonKey)
    : // Browser: reuse across HMR re-evaluations via globalThis (= window).
      (g._supabaseBrowserClient ??
        (g._supabaseBrowserClient = createClient<Database>(supabaseUrl, supabaseAnonKey)));
