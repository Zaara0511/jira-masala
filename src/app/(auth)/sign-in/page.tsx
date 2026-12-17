import { redirect } from "next/navigation";

import { getCurrent } from "@/features/auth/queries";
import { SignInCard } from "@/features/auth/components/sign-in-card";
import { safeNextPath } from "@/lib/public-url";

interface SignInPageProps {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
}

const SignInPage = async (props: SignInPageProps) => {
  const searchParams = await props.searchParams;
  const user = await getCurrent();

  const next = safeNextPath(searchParams.next);
  if (user) redirect(next);

  // Any `error` means the OAuth round trip failed: our callback sends
  // error=oauth, and Appwrite writes its own error details onto the failure
  // URL. The provider's text is never shown, only a friendly message.
  return <SignInCard oauthError={searchParams.error !== undefined} next={next === "/" ? undefined : next} />
};

export default SignInPage;
