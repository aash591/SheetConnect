import React from 'react';
import { cn } from '@/lib/utils';

export interface LabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  variant?: 'default' | 'error' | 'success';
  size?: 'sm' | 'md' | 'lg';
  required?: boolean;
}

const Label = React.forwardRef<HTMLLabelElement, LabelProps>(
  ({ className, variant = 'default', size = 'md', required = false, children, ...props }, ref) => {
    const baseClasses = "text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70";
    
    const variantClasses = {
      default: "text-[var(--text-primary)]",
      error: "text-[var(--error)]",
      success: "text-[var(--success)]"
    };
    
    const sizeClasses = {
      sm: "text-xs",
      md: "text-sm",
      lg: "text-base"
    };

    return (
      <label
        ref={ref}
        className={cn(
          baseClasses,
          variantClasses[variant],
          sizeClasses[size],
          className
        )}
        {...props}
      >
        {children}
        {required && <span className="text-[var(--error)] ml-1">*</span>}
      </label>
    );
  }
);

Label.displayName = "Label";

export { Label };
