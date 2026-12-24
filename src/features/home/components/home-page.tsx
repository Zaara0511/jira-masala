import Link from "next/link";
import { ArrowDown, ArrowRight, Lock } from "lucide-react";

import { Logo } from "@/components/logo";
import { ThemeArt } from "@/components/themes/theme-art";
import { quickFill } from "@/features/tasks/lib/quick-fill";
import { TaskPriorityBadge } from "@/features/tasks/components/story-badges";
import { TaskDate } from "@/features/tasks/components/task-date";
import { TaskStatus } from "@/features/tasks/types";
import { diffDateKeys, localDateToKey } from "@/lib/dates";
import { THEMES } from "@/lib/themes";
import { cn } from "@/lib/utils";

import { DEMO_EXAMPLE_IDEAS, DEMO_MEMBERS, DEMO_PROJECTS, memberName, projectName } from "../lib/demo-data";
import { dependencySummary, demoRisks, initialDemoState } from "../lib/demo-store";
import { DemoCard } from "./demo-card";
import { DemoLoader } from "./demo-loader";
import { DemoPreview } from "./demo-preview";
import { Chilli, Circled, CurlyArrow, RightArrow, Sparkle, Squiggle } from "./doodles";
import { PreviewSafeLink } from "./preview-safe-link";

import "./home.css";

const PRIMARY_LINK =
  "inline-flex h-11 items-center justify-center gap-1.5 rounded-md bg-gradient-to-b from-blue-600 to-blue-700 px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:from-blue-700 hover:to-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";
const SECONDARY_LINK =
  "inline-flex h-11 items-center justify-center gap-1.5 rounded-md border bg-background px-5 text-sm font-semibold shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2";

/** Our own data-variant hook, so the artistic themes restyle these links like buttons. */
const primary = { className: PRIMARY_LINK, "data-variant": "primary" } as const;
const secondary = { className: SECONDARY_LINK, "data-variant": "secondary" } as const;

function Header() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/" aria-label="Jira Masala home" className="relative h-11 w-[120px] shrink-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Logo className="h-11" />
        </Link>
        <nav aria-label="Account" className="flex items-center gap-2">
          <PreviewSafeLink href="/sign-in" className="rounded-md px-3 py-2 text-sm font-semibold hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Log in
          </PreviewSafeLink>
          <PreviewSafeLink href="/sign-up" {...primary} className={cn(PRIMARY_LINK, "h-9 px-4")}>
            Get started
          </PreviewSafeLink>
        </nav>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative mx-auto max-w-7xl px-4 pb-6 pt-8 sm:px-6 sm:pt-10">
      <div className="max-w-3xl">
        <h1 id="hero-title" className="text-balance text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl">
          Turn an idea into a{" "}
          <span className="whitespace-nowrap">
            <span className="relative inline-block">
              story
              <Squiggle className="absolute -bottom-1.5 left-0 h-3 w-full text-[hsl(var(--chart-1))]" />
            </span>
            .
          </span>{" "}
          Know what to do next.
        </h1>
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
          Jira Masala is a project board. Auto-fill drafts a story from one line. Home picks your best next task.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <a href="#demo" {...primary}>
            Try the demo
            <ArrowDown className="size-4" aria-hidden />
          </a>
          <PreviewSafeLink href="/sign-up" {...secondary}>
            Get started
          </PreviewSafeLink>
          <span className="jm-hand hidden items-center gap-1 text-xl text-muted-foreground md:inline-flex" aria-hidden>
            no account needed
            <CurlyArrow className="-mb-10 size-14 text-[hsl(var(--chart-1))]" />
          </span>
        </div>
      </div>
      <Chilli className="absolute right-8 top-8 hidden size-14 rotate-12 text-[hsl(var(--chart-1))] lg:block" />
      <Sparkle className="absolute right-28 top-24 hidden size-6 text-blue-500 lg:block" />
      <ThemeArt slot="login" className="pointer-events-none absolute right-40 top-6 hidden lg:block" />
    </section>
  );
}

function DemoSection() {
  return (
    <section id="demo" aria-labelledby="demo-title" className="mx-auto max-w-7xl px-2 sm:px-6">
      <h2 id="demo-title" className="sr-only">
        Live demo
      </h2>
      <div className="overflow-hidden rounded-xl border-2 border-foreground/80 bg-background shadow-[6px_6px_0_0_hsl(var(--foreground)/0.12)]">
        <DemoLoader>
          <DemoPreview />
        </DemoLoader>
      </div>
      <p className="mt-2 px-2 text-center text-xs text-muted-foreground">
        Sample data in your browser. Nothing is sent or saved.
      </p>
    </section>
  );
}

function FeatureText({ kicker, title, children }: { kicker: string; title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="jm-hand text-2xl leading-none text-[hsl(var(--chart-1))]">{kicker}</p>
      <h3 className="mt-0.5 text-2xl font-bold tracking-tight">{title}</h3>
      <div className="mt-2 space-y-2 text-muted-foreground">{children}</div>
    </div>
  );
}

function AutofillFeature({ today }: { today: string }) {
  const idea = DEMO_EXAMPLE_IDEAS[0];
  const result = quickFill({
    idea,
    today,
    projects: DEMO_PROJECTS.map((p) => ({ ...p })),
    members: DEMO_MEMBERS.map((m) => ({ ...m })),
  });
  const rows: Array<[string, React.ReactNode]> = [
    ["Title", <span key="t" className="font-medium text-foreground">{result.title}</span>],
    ["Project", projectName(result.projectId)],
    ["Assignee", memberName(result.assigneeId)],
    ["Due", result.dueDate ? <TaskDate key="d" value={result.dueDate} status={TaskStatus.TODO} className="text-sm" short /> : "None"],
    ["Priority", <TaskPriorityBadge key="p" priority={result.priority} showNone />],
  ];
  return (
    <div className="grid items-center gap-8 lg:grid-cols-[2fr_3fr]">
      <FeatureText kicker="write one line" title="Auto-fill">
        <p>Type an idea the way you would say it. Auto-fill fills in the title, project, person, due date, priority and estimate. With AI it also drafts a description and acceptance criteria.</p>
        <p>You check everything before you save.</p>
      </FeatureText>
      <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
        <div className="rounded-lg border bg-card p-3 text-sm text-card-foreground shadow-sm sm:w-56">
          <p className="text-xs font-medium text-muted-foreground">Your idea</p>
          <p className="mt-1">&ldquo;{idea}&rdquo;</p>
        </div>
        <RightArrow className="mx-auto h-8 w-16 shrink-0 rotate-90 text-[hsl(var(--chart-1))] sm:rotate-0" />
        <dl className="flex-1 divide-y rounded-lg border bg-card text-sm text-card-foreground shadow-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-center justify-between gap-3 px-3 py-2">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 text-right">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

const HOME_RULES = ["Overdue", "Due today or tomorrow", "Already in progress", "Highest priority", "Earliest due date", "Smallest estimate"];

function HomeFeature() {
  return (
    <div>
      <FeatureText kicker="one thing, not forty" title="Home shows your best next task">
        <p>Instead of a long list, Home picks one story for you and says why. Stories waiting on other work are left out.</p>
      </FeatureText>
      <ol className="mt-4 space-y-1.5 text-sm">
        {HOME_RULES.map((rule, i) => (
          <li key={rule} className="flex items-center gap-2">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold tabular-nums">{i + 1}</span>
            {rule}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-xs text-muted-foreground">The order Home uses to choose.</p>
    </div>
  );
}

function HealthFeature({ today }: { today: string }) {
  const state = initialDemoState(today);
  const open = state.stories.filter((s) => s.status !== TaskStatus.DONE);
  const overdue = open.filter((s) => s.dueDate && diffDateKeys(s.dueDate, today) < 0).length;
  const dueSoon = open.filter((s) => s.dueDate && diffDateKeys(s.dueDate, today) >= 0 && diffDateKeys(s.dueDate, today) <= 3).length;
  const done = state.stories.length - open.length;
  const risks = demoRisks(state).slice(0, 2);
  const metrics: Array<[string, string]> = [
    ["Completion", `${Math.round((done / state.stories.length) * 100)}%`],
    ["Overdue", String(overdue)],
    ["Due soon (≤3d)", String(dueSoon)],
  ];
  return (
    <div>
      <FeatureText kicker="before it slips" title="Health and risks">
        <p>Each project shows its progress and flags risks: a full review queue, stalled work, overdue stories, or one person holding too much.</p>
      </FeatureText>
      <div className="mt-4 rounded-lg border bg-card p-3 text-card-foreground shadow-sm">
        <dl className="grid grid-cols-3 gap-2 text-center">
          {metrics.map(([label, value]) => (
            <div key={label} className="rounded-md bg-muted px-1 py-2">
              <dd className="text-lg font-bold tabular-nums">{value}</dd>
              <dt className="text-[11px] text-muted-foreground">{label}</dt>
            </div>
          ))}
        </dl>
        <ul className="mt-3 space-y-1.5 text-sm">
          {risks.map((r) => (
            <li key={r.title} className="flex gap-2">
              <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", r.severity === "HIGH" ? "bg-red-600" : "bg-amber-500")} aria-hidden />
              <span>
                <span className="sr-only">{r.severity.toLowerCase()} risk: </span>
                {r.title}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-muted-foreground">From the sample board above.</p>
      </div>
    </div>
  );
}

function DependenciesFeature({ today }: { today: string }) {
  const state = initialDemoState(today);
  const blocker = state.stories.find((s) => s.id === "s-sdk")!;
  const blocked = state.stories.find((s) => s.id === "s-applepay")!;
  return (
    <div>
      <FeatureText kicker="first this, then that" title="Dependencies">
        <p>Mark which story blocks which. Blocked stories are flagged on the board, and the app refuses loops.</p>
      </FeatureText>
      <div className="mt-4 flex flex-col items-center gap-1 rounded-lg bg-muted p-4">
        <div className="w-full max-w-[260px]">
          <DemoCard story={blocker} dependencies={dependencySummary(state, blocker)} />
        </div>
        <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          <Lock className="size-3" aria-hidden /> must finish first
        </span>
        <ArrowDown className="size-5 text-[hsl(var(--chart-1))]" aria-hidden />
        <div className="w-full max-w-[260px]">
          <DemoCard story={blocked} dependencies={dependencySummary(state, blocked)} />
        </div>
      </div>
    </div>
  );
}

function ThemesFeature() {
  return (
    <div>
      <FeatureText kicker="make it yours" title="Five themes">
        <p>Change colours, type and drawings. Your layout stays the same. Original also has light and dark modes.</p>
      </FeatureText>
      <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {THEMES.filter((t) => t.ready).map((t, i) => (
          <li
            key={t.id}
            data-theme-scope={t.id}
            className={cn(
              "flex flex-col justify-between gap-3 rounded-lg border bg-background p-3 text-foreground",
              i === 0 && "sm:row-span-2",
            )}
          >
            <span className="text-sm font-semibold">{t.name}</span>
            <span className="flex items-center gap-1.5">
              <span className="rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">New story</span>
              <span className="h-2 flex-1 rounded-full bg-muted" />
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm">
        <a href="#demo" className="font-medium underline underline-offset-4">
          Try them in the demo
        </a>
      </p>
    </div>
  );
}

function Features({ today }: { today: string }) {
  return (
    <section aria-labelledby="features-title" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24">
      <h2 id="features-title" className="text-3xl font-bold tracking-tight">
        What&apos;s inside
      </h2>
      <div className="mt-10 space-y-14">
        <AutofillFeature today={today} />
        <div className="grid gap-12 border-t border-dashed pt-12 lg:grid-cols-[3fr_2fr]">
          <HomeFeature />
          <HealthFeature today={today} />
        </div>
        <div className="grid gap-12 border-t border-dashed pt-12 lg:grid-cols-[2fr_3fr]">
          <DependenciesFeature today={today} />
          <ThemesFeature />
        </div>
      </div>
    </section>
  );
}

const STEPS = [
  { title: "Create a workspace", body: "Add a project and invite your team with a link." },
  { title: "Write your ideas", body: "Auto-fill turns each one into a story you can check and save." },
  { title: "Open Home", body: "Start on your best next task. The board shows everyone's progress." },
];

function HowItWorks() {
  return (
    <section aria-labelledby="how-title" className="border-y bg-muted/50">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <h2 id="how-title" className="text-3xl font-bold tracking-tight">
          How it works
        </h2>
        <ol className="mt-8 grid gap-8 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="flex gap-4">
              <Circled>{i + 1}</Circled>
              <div>
                <h3 className="text-lg font-semibold">{step.title}</h3>
                <p className="mt-1 text-muted-foreground">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function FinalCta() {
  return (
    <section aria-labelledby="cta-title" className="mx-auto max-w-3xl px-4 py-20 text-center sm:px-6">
      <p className="jm-hand text-2xl text-[hsl(var(--chart-1))]">your turn</p>
      <h2 id="cta-title" className="mt-1 text-balance text-3xl font-bold tracking-tight sm:text-4xl">
        Bring your own stories.
      </h2>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        <PreviewSafeLink href="/sign-up" {...primary}>
          Get started
          <ArrowRight className="size-4" aria-hidden />
        </PreviewSafeLink>
        <PreviewSafeLink href="/sign-in" className="rounded-sm text-sm font-semibold underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          I have an account
        </PreviewSafeLink>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted-foreground sm:px-6">
        <span>Jira Masala · Not affiliated with Atlassian.</span>
        <nav aria-label="Legal" className="flex gap-4">
          <PreviewSafeLink href="/privacy" className="hover:underline">Privacy</PreviewSafeLink>
          <PreviewSafeLink href="/terms" className="hover:underline">Terms</PreviewSafeLink>
        </nav>
      </div>
    </footer>
  );
}

/** The public homepage. Server-rendered: readable and usable before any demo code loads. */
export function HomePage() {
  const today = localDateToKey(new Date());
  return (
    <div data-home className="min-h-screen bg-background text-foreground">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:shadow">
        Skip to content
      </a>
      <Header />
      <main id="main">
        <Hero />
        <DemoSection />
        <Features today={today} />
        <HowItWorks />
        <FinalCta />
      </main>
      <Footer />
    </div>
  );
}
