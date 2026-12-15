import type { Metadata } from "next";

export const metadata: Metadata = { title: "Terms of Service · Jira Masala" };

const TermsPage = () => (
  <>
    <h1>Terms of Service</h1>
    <p className="text-neutral-500">Last updated: December 2026</p>

    <p>
      These terms describe the basic rules for using this Jira Masala deployment. The operator of this
      deployment should review and adapt them before relying on them as a legal agreement.
    </p>

    <h2>Using the service</h2>
    <ul>
      <li>You are responsible for the content you add to workspaces you belong to.</li>
      <li>Do not upload malicious files, or content you do not have the right to share.</li>
      <li>Keep your sign-in details private. You are responsible for activity under your account.</li>
    </ul>

    <h2>Workspaces</h2>
    <p>
      Workspace admins manage members, settings and invite links, and can delete the workspace and all of its
      data. Members can create and edit stories and comments in the workspaces they belong to.
    </p>

    <h2>AI features</h2>
    <p>
      AI suggestions can be wrong. Review proposed stories, dates and assignments before you confirm them.
    </p>

    <h2>Availability</h2>
    <p>
      The service is provided as is, without guarantees of availability or fitness for a particular purpose.
    </p>

    <h2>Changes</h2>
    <p>These terms may change. Continued use after a change means you accept the updated terms.</p>
  </>
);

export default TermsPage;
