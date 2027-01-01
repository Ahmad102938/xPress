import { staticHeaders as sharedStaticHeaders } from "@acurexpress/db/security";

/**
 * The patient site's static headers: the shared set (@acurexpress/db/security) with
 * geolocation=(self) for the "Deliver to" sheet (docs/specs/signed-in-home.md item 21).
 */
export function staticHeaders(
  env: Record<string, string | undefined> = process.env,
  options: { callMedia?: boolean } = {},
): Array<{ key: string; value: string }> {
  return sharedStaticHeaders(env, { geolocation: true, ...options });
}
