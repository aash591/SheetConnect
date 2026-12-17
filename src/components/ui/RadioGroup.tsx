import * as React from "react"
import { cn } from "@/lib/utils"
import { Circle } from "lucide-react"

const RadioGroupContext = React.createContext<{
    name?: string
    value?: string
    onChange?: (value: string) => void
    disabled?: boolean
    variant?: 'default' | 'card' | 'pill'
}>({})

interface RadioGroupProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'onChange'> {
    name?: string
    value?: string
    onValueChange?: (value: string) => void
    disabled?: boolean
    variant?: 'default' | 'card' | 'pill'
}

const RadioGroup = React.forwardRef<HTMLDivElement, RadioGroupProps>(
    ({ className, name, value, onValueChange, disabled, variant = 'default', children, ...props }, ref) => {
        return (
            <RadioGroupContext.Provider value={{ name, value, onChange: onValueChange, disabled, variant }}>
                <div
                    className={cn(
                        variant === 'pill' ? "flex flex-wrap gap-2" : "grid gap-2",
                        className
                    )}
                    ref={ref}
                    {...props}
                >
                    {children}
                </div>
            </RadioGroupContext.Provider>
        )
    }
)
RadioGroup.displayName = "RadioGroup"

interface RadioGroupItemProps extends React.InputHTMLAttributes<HTMLInputElement> {
    value: string
}

const RadioGroupItem = React.forwardRef<HTMLInputElement, RadioGroupItemProps>(
    ({ className, value, disabled, children, ...props }, ref) => {
        const context = React.useContext(RadioGroupContext)
        const isChecked = context.value === value
        const isDisabled = disabled || context.disabled
        const variant = context.variant || 'default'

        if (variant === 'card') {
            return (
                <label className={cn(
                    "relative flex items-center justify-between px-3 py-2 border rounded-lg cursor-pointer transition-all", // Reduced padding & radius
                    isChecked
                        ? "border-primary bg-primary/5 shadow-sm"
                        : "border-slate-200 bg-card hover:border-slate-300 hover:bg-slate-50",
                    isDisabled && "cursor-not-allowed opacity-50",
                    className
                )}>
                    <input
                        type="radio"
                        name={context.name}
                        value={value}
                        checked={isChecked}
                        onChange={(e) => context.onChange?.(e.target.value)}
                        disabled={isDisabled}
                        className="peer sr-only"
                        ref={ref}
                        {...props}
                    />
                    <span className={cn(
                        "text-sm font-medium flex-1 break-words pr-2 text-left", // Handle long text
                        isChecked ? "text-primary" : "text-slate-700"
                    )}>
                        {children || value}
                    </span>
                    <div className={cn(
                        "h-3.5 w-3.5 shrink-0 rounded-full border-2 border-slate-300 bg-card transition-all flex items-center justify-center", // Smaller circle
                        isChecked && "border-primary"
                    )}>
                        <div className={cn(
                            "h-1.5 w-1.5 rounded-full bg-primary opacity-0 transition-transform duration-200 scale-0", // Smaller dot
                            isChecked && "opacity-100 scale-100"
                        )} />
                    </div>
                </label>
            )
        }

        if (variant === 'pill') {
            return (
                <label className={cn(
                    "relative flex items-center justify-center px-3 py-1 rounded-full cursor-pointer transition-all border text-xs font-medium h-auto min-h-[24px] whitespace-normal text-center break-words max-w-full", // Wrapping support
                    isChecked
                        ? "border-primary bg-primary text-primary-foreground shadow-sm"
                        : "border-slate-200 bg-card text-slate-700 hover:bg-slate-50",
                    isDisabled && "cursor-not-allowed opacity-50",
                    className
                )}>
                    <input
                        type="radio"
                        name={context.name}
                        value={value}
                        checked={isChecked}
                        onChange={(e) => context.onChange?.(e.target.value)}
                        disabled={isDisabled}
                        className="peer sr-only"
                        ref={ref}
                        {...props}
                    />
                    {children || value}
                </label>
            )
        }

        // Default variant
        return (
            <label className={cn(
                "relative flex items-start gap-3 cursor-pointer", // Align items to top
                isDisabled && "cursor-not-allowed opacity-50",
                className
            )}>
                <input
                    type="radio"
                    name={context.name}
                    value={value}
                    checked={isChecked}
                    onChange={(e) => context.onChange?.(e.target.value)}
                    disabled={isDisabled}
                    className="peer sr-only"
                    ref={ref}
                    {...props}
                />
                <div className={cn(
                    "h-5 w-5 shrink-0 rounded-full border-2 border-slate-300 bg-card text-primary shadow-sm transition-all hover:border-primary/50 peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 flex items-center justify-center mt-0.5", // Add top margin for alignment
                    isChecked && "border-primary"
                )}>
                    <div className={cn(
                        "h-2.5 w-2.5 rounded-full bg-current opacity-0 transition-transform duration-200 scale-0",
                        isChecked && "opacity-100 scale-100"
                    )} />
                </div>
                <span className="text-sm font-medium text-slate-700 leading-tight break-words flex-1">
                    {children || value}
                </span>
            </label>
        )
    }
)
RadioGroupItem.displayName = "RadioGroupItem"

export { RadioGroup, RadioGroupItem }
