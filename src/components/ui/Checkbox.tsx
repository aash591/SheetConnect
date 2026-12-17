import * as React from "react"
import { Check } from "lucide-react"
import { cn } from "@/lib/utils"

const Checkbox = React.forwardRef<
    HTMLInputElement,
    React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
    <div className="relative flex items-center justify-center h-4 w-4">
        <input
            type="checkbox"
            className={cn(
                "peer h-4 w-4 shrink-0 appearance-none rounded border border-slate-300 bg-card shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 checked:bg-primary checked:border-primary hover:border-primary/50",
                className
            )}
            ref={ref}
            {...props}
        />
        <Check className="pointer-events-none absolute h-3 w-3 text-primary-foreground opacity-0 transition-opacity peer-checked:opacity-100" />
    </div>
))
Checkbox.displayName = "Checkbox"

export { Checkbox }
