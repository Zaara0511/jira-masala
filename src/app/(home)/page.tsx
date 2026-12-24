import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { getCurrent } from "@/features/auth/queries";
import { getWorkspaces } from "@/features/workspaces/queries";
import { HomePage } from "@/features/home/components/home-page";

const TITLE = "Jira Masala: plan stories, see your best next task";
const DESCRIPTION =
  "A project board where Auto-fill drafts a story from one line and Home picks your best next task. Try the demo, no account needed.";

// The committed static image (src/app/opengraph-image.png). A static file
// skips the middleware, so signed-out crawlers can fetch it. Named here
// because this page's own openGraph settings replace the inherited image.
const IMAGE = {
  url: "/opengraph-image.png",
  width: 1200,
  height: 630,
  type: "image/png",
  alt: 'The Jira Masala homepage: the headline "Turn an idea into a story. Know what to do next." above a demo board with Backlog, To do, In progress, In review and Done columns, and a panel showing the best next story.',
};

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { type: "website", siteName: "Jira Masala", title: TITLE, description: DESCRIPTION, url: "/", images: [IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [IMAGE] },
};

/**
 * "/": signed-in users go straight to their workspace, as before. Everyone
 * else, including a visitor whose session has expired or was revoked (the
 * cookie is still there but getCurrent() returns null), sees the public
 * homepage. It never redirects to sign-in, so there is no redirect loop.
 */
export default async function Home() {
  const user = await getCurrent();
  if (!user) return <HomePage />;

  const workspaces = await getWorkspaces();
  if (workspaces.total === 0) redirect("/workspaces/create");
  redirect(`/workspaces/${workspaces.documents[0].$id}`);
}
