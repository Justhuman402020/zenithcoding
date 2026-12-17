import * as React from "react";
import { Eye, EyeOff } from "lucide-react";

import { cn } from "@/lib/utils";

const base =
  "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    const [shown, setShown] = React.useState(false);
    if (type !== "password") {
      return <input type={type} className={cn(base, className)} ref={ref} {...props} />;
    }
    const fieldLabel = typeof props["aria-label"] === "string" ? props["aria-label"] : "password";
    const visibilityLabel = `${shown ? "Hide" : "Show"} ${fieldLabel}`;
    return (
      <div className="relative w-full min-w-0 flex-1">
        <input type={shown ? "text" : "password"} className={cn(base, className, "pr-10")} ref={ref} {...props} />
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={visibilityLabel}
          title={visibilityLabel}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
          tabIndex={-1}
        >
          {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
    );
  },
);
Input.displayName = "Input";

export { Input };
