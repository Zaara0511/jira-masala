import { hc } from "hono/client";

import type { AppType } from "@/app/api/[[...route]]/route";
import { browserTimeZone } from "@/lib/dates";

// Every request carries the viewer's timezone so the server can evaluate
// "today", "overdue" and "due soon" for that user (POT-02 / BUG-15).
export const client = hc<AppType>(process.env.NEXT_PUBLIC_APP_URL!, {
  headers: (): Record<string, string> =>
    typeof window === "undefined" ? {} : { "x-timezone": browserTimeZone() },
});
