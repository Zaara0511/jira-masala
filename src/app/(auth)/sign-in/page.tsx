import { redirect } from "next/navigation";

import { getCurrent } from "@/features/auth/queries";
import { SignInCard } from "@/features/auth/components/sign-in-card";

/** Only same-site relative paths, never "//evil.example" (open redirect). */
const safeNext = (value: string | string[] | undefined) =>
  typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : "/";

interface SignInPageProps {
  searchParams: Promise<{ next?: string | string[]; error?: string | string[] }>;
}

const SignInPage = async (props: SignInPageProps) => {
  const searchParams = await props.searchParams;
  const user = await getCurrent();

  if (user) redirect(safeNext(searchParams.next));

  return <SignInCard oauthError={searchParams.error === "oauth"} />
};

export default SignInPage;
