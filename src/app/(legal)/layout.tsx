import Link from "next/link";
import Image from "next/image";

/** Public layout for the legal pages (BUG-19); no sign-in required. */
const LegalLayout = ({ children }: { children: React.ReactNode }) => (
  <main className="bg-neutral-100 min-h-screen">
    <div className="mx-auto max-w-3xl p-4">
      <nav className="flex justify-between items-center py-2">
        <Link href="/" aria-label="Jira-Masala home" className="relative h-14 w-[152px]">
          <Image src="/logo.svg" alt="Jira-Masala" width={152} height={56} priority />
        </Link>
        <div className="flex gap-4 text-sm">
          <Link href="/privacy" className="hover:underline">Privacy</Link>
          <Link href="/terms" className="hover:underline">Terms</Link>
        </div>
      </nav>
      <article className="mt-6 rounded-lg bg-white p-6 md:p-10 text-sm leading-relaxed text-neutral-700 [&_h1]:text-2xl [&_h1]:font-semibold [&_h1]:text-neutral-900 [&_h2]:mt-8 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-neutral-900 [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-6 [&_li]:mt-1">
        {children}
      </article>
    </div>
  </main>
);

export default LegalLayout;
