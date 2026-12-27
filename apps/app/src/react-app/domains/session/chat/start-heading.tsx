/** @jsxImportSource react */
import { cn } from "@/lib/utils";
import { DEFAULT_BRAND_LOGO_SRC } from "@/react-app/domains/cloud/brand-theme";

export function StartHeading({ className }: { className?: string }) {
  return (
    <h1 className={cn("flex items-center gap-3 px-1 text-[22px] font-semibold tracking-[-0.015em] text-foreground", className)}>
      <img src={DEFAULT_BRAND_LOGO_SRC} alt="" className="size-7" />
      What are we building?
    </h1>
  );
}
