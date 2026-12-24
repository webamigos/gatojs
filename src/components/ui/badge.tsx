import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/shared/lib/utils";

const badgeVariants = cva(
  "group/badge inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent font-medium whitespace-nowrap transition-all focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground dark:bg-[color-mix(in_oklab,var(--primary),black_10%)] [a]:hover:bg-primary/80 dark:[a]:hover:bg-primary/80",
        secondary:
          "bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
        destructive:
          "bg-destructive/10 text-[color-mix(in_oklab,var(--destructive),black_25%)] dark:text-[color-mix(in_oklab,var(--destructive),white_25%)] focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:focus-visible:ring-destructive/40 [a]:hover:bg-destructive/20",
        success:
          "bg-success/15 text-[color-mix(in_oklab,var(--success),black_30%)] dark:text-[color-mix(in_oklab,var(--success),white_15%)] [a]:hover:bg-success/25",
        warning:
          "bg-warning/15 text-[color-mix(in_oklab,var(--warning),black_35%)] dark:text-[color-mix(in_oklab,var(--warning),white_15%)] [a]:hover:bg-warning/25",
        info: "bg-info/15 text-[color-mix(in_oklab,var(--info),black_15%)] dark:text-[color-mix(in_oklab,var(--info),white_30%)] [a]:hover:bg-info/25",
        violet:
          "bg-[var(--violet)]/15 text-[color-mix(in_oklab,var(--violet),black_15%)] dark:text-[color-mix(in_oklab,var(--violet),white_25%)] [a]:hover:bg-[var(--violet)]/25",
        cyan: "bg-[var(--cyan)]/15 text-[color-mix(in_oklab,var(--cyan),black_25%)] dark:text-[var(--cyan)] [a]:hover:bg-[var(--cyan)]/25",
        outline:
          "border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground",
        ghost:
          "hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50",
        link: "text-primary dark:text-[color-mix(in_oklab,var(--primary),white_15%)] underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-4 px-1.5 text-[10px] [&>svg]:size-2.5!",
        default:
          "h-5 px-2 py-0.5 text-xs [&>svg]:size-3! has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5",
        lg: "h-6 px-2.5 text-sm [&>svg]:size-3.5! has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Badge({
  className,
  variant = "default",
  size = "default",
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant, size }), className),
      },
      props,
    ),
    render,
    state: {
      slot: "badge",
      variant,
      size,
    },
  });
}

export { Badge, badgeVariants };
