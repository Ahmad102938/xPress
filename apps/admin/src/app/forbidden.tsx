import { NoAccess } from "@/components/no-access";

/** Rendered by forbidden() with HTTP 403 (no access, or a missing page permission). */
export default function Forbidden() {
  return <NoAccess />;
}
