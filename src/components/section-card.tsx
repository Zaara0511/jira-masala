import { cn } from "@/lib/utils";

interface SectionCardProps {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** Heading level for the title; defaults to h2. */
  as?: "h2" | "h3";
  id?: string;
}

/**
 * The standard panel: one border, one radius, one padding, and a real
 * heading so screen-reader users can jump between sections.
 */
export const SectionCard = ({ title, description, actions, children, className, as: Heading = "h2", id }: SectionCardProps) => (
  <section aria-labelledby={title && id ? `${id}-title` : undefined} className={cn("rounded-lg border bg-card p-4 text-card-foreground", className)}>
    {(title || actions) && (
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {title && (
            <Heading id={id ? `${id}-title` : undefined} className="text-base font-semibold leading-6">
              {title}
            </Heading>
          )}
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </div>
    )}
    {children}
  </section>
);
