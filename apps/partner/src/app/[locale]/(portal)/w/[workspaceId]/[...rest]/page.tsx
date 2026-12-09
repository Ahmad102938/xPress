import { notFound } from "next/navigation";

/** Unknown paths inside a workspace render the in-shell not-found page. */
export default function UnknownWorkspacePath(): never {
  notFound();
}
