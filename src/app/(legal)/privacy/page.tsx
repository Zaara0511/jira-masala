import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy Policy · Jira Masala" };

const PrivacyPage = () => (
  <>
    <h1>Privacy Policy</h1>
    <p className="text-neutral-500">Last updated: December 2026</p>

    <p>
      This page explains what Jira Masala stores about you and why. It describes how the application works
      today. The operator of this deployment should review it before relying on it as a legal document.
    </p>

    <h2>What we store</h2>
    <ul>
      <li><strong>Account details:</strong> your name, email address and a password hash, or the identity returned by Google or GitHub when you sign in with them.</li>
      <li><strong>Workspace content:</strong> workspaces, projects, stories, comments, uploaded workspace and project icons, and an activity log of changes.</li>
      <li><strong>Notifications</strong> generated when someone assigns you a story, comments on it or mentions you.</li>
      <li><strong>A session cookie</strong> that keeps you signed in. It is HTTP-only and is not used for tracking or advertising.</li>
    </ul>

    <h2>Where it is stored</h2>
    <p>
      Data is stored in Appwrite (database, authentication and file storage) under the operator&apos;s account.
      Uploaded icons are served from Appwrite storage and may be viewable by anyone who has the file link.
    </p>

    <h2>AI assistant</h2>
    <p>
      When you use the AI assistant, your messages and the workspace data needed to answer them (for example
      story names, due dates and member names) are sent to the configured AI provider (OpenAI or Google Gemini)
      to generate a reply. Nothing is created in your workspace until you confirm it.
    </p>

    <h2>Who can see your data</h2>
    <p>
      Members of a workspace can see that workspace&apos;s projects, stories, comments and member list.
      Data is not sold or shared for advertising.
    </p>

    <h2>Deleting your data</h2>
    <p>
      Workspace admins can delete a workspace, which deletes its projects, stories, comments, notifications
      and activity log. To delete your account, contact the operator of this deployment.
    </p>
  </>
);

export default PrivacyPage;
