import { redirect } from "next/navigation";

import { getCurrent } from "@/features/auth/queries";

import { InsightsClient } from "./client";

const InsightsPage = async () => {
  const user = await getCurrent();
  if (!user) redirect("/sign-in");

  return <InsightsClient />;
};

export default InsightsPage;
