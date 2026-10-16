import { RECRUITER_WEB } from "./portalMode.ts";
import { RecruiterWebShell } from "./RecruiterWebShell.tsx";
import type { ComponentProps } from "react";
export function RecruiterWebLayout(props: ComponentProps<typeof RecruiterWebShell>) {
  return RECRUITER_WEB ? <RecruiterWebShell {...props} /> : props.children;
}
