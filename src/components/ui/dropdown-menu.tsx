"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import { cn } from "@/lib/utils"
import { useDialogPortalTarget } from "@/components/ui/Dialog"

// Context for dropdown state
const DropdownContext = React.createContext<{
  closeDropdown: () => void
}>({
  closeDropdown: () => { }
})

interface CustomDropdownProps {
  trigger: React.ReactNode
  children: React.ReactNode
  className?: string
  contentClassName?: string
  align?: "start" | "center" | "end"
  side?: "top" | "right" | "bottom" | "left"
  matchWidth?: boolean
  avoidCollisions?: boolean
}

const CustomDropdown = React.forwardRef<
  HTMLDivElement,
  CustomDropdownProps
>(({
  trigger,
  children,
  className,
  contentClassName,
  align = "start",
  side = "bottom",
  matchWidth = true,
  avoidCollisions = true,
  ...props
}, ref) => {
  const [isOpen, setIsOpen] = React.useState(false)
  const [coords, setCoords] = React.useState({ top: 0, left: 0 })
  const [transformOrigin, setTransformOrigin] = React.useState('top center')
  const [triggerWidth, setTriggerWidth] = React.useState<number | undefined>(undefined)
  const [mounted, setMounted] = React.useState(false)

  const triggerRef = React.useRef<HTMLDivElement>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const dialogPortalTarget = useDialogPortalTarget()
  const closeDropdown = React.useCallback(() => {
    const trigger = triggerRef.current?.querySelector<HTMLElement>('button:not(:disabled), a[href], [tabindex="0"]')
    trigger?.focus({ preventScroll: true })
    setIsOpen(false)
  }, [])

  React.useEffect(() => {
    setMounted(true)
  }, [])

  // Close dropdown when clicking outside
  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        triggerRef.current &&
        contentRef.current &&
        !triggerRef.current.contains(event.target as Node) &&
        !contentRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false)
      }
    }

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [isOpen])

  // Close dropdown on escape key
  React.useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeDropdown()
      }
    }

    if (isOpen) {
      document.addEventListener('keydown', handleEscape)
    }

    return () => {
      document.removeEventListener('keydown', handleEscape)
    }
  }, [isOpen, closeDropdown])

  // Update position and width
  const updatePosition = React.useCallback(() => {
    if (!triggerRef.current || !contentRef.current) return

    const triggerRect = triggerRef.current.getBoundingClientRect()
    const contentRect = contentRef.current.getBoundingClientRect()
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight

    setTriggerWidth(triggerRect.width)

    let top = 0
    let left = 0
    let finalSide = side

    // Vertical Position
    if (side === 'bottom') {
      if (avoidCollisions && triggerRect.bottom + contentRect.height + 8 > viewportHeight && triggerRect.top - contentRect.height - 8 > 0) {
        top = triggerRect.top - contentRect.height - 8
        finalSide = 'top'
      } else {
        top = triggerRect.bottom + 8
        finalSide = 'bottom'
      }
    } else {
      if (avoidCollisions && triggerRect.top - contentRect.height - 8 < 0 && triggerRect.bottom + contentRect.height + 8 < viewportHeight) {
        top = triggerRect.bottom + 8
        finalSide = 'bottom'
      } else {
        top = triggerRect.top - contentRect.height - 8
        finalSide = 'top'
      }
    }

    // Horizontal Position and Transform Origin X
    let originX = 'center'
    if (align === 'start') {
      left = triggerRect.left
      originX = 'left'
      if (avoidCollisions && left + contentRect.width > viewportWidth) {
        left = Math.max(0, viewportWidth - contentRect.width - 8)
      }
    } else if (align === 'end') {
      left = triggerRect.right - contentRect.width
      originX = 'right'
      if (avoidCollisions && left < 0) {
        left = Math.min(viewportWidth - contentRect.width - 8, 8)
      }
    } else {
      left = triggerRect.left + (triggerRect.width - contentRect.width) / 2
      originX = 'center'
      if (avoidCollisions) {
        if (left < 0) left = 8
        if (left + contentRect.width > viewportWidth) left = viewportWidth - contentRect.width - 8
      }
    }

    // Transform Origin Y
    const originY = finalSide === 'bottom' ? 'top' : 'bottom'
    setTransformOrigin(`${originY} ${originX}`)

    setCoords({ top, left })
  }, [side, align, avoidCollisions])

  // Update position on open and scroll/resize
  React.useEffect(() => {
    if (isOpen) {
      updatePosition()
      requestAnimationFrame(updatePosition)

      window.addEventListener('resize', updatePosition)
      window.addEventListener('scroll', updatePosition, true)
    } else {
      // Reset position state when closed
      // We can't reset immediately or we lose exit animation?
      // Actually, if we reset isPositioned to false, it might vanish before fading out?
      // No, because isPositioned is only used for the ENTRY opacity?
      // Let's rely on standard logic: keep last valid position for exit animation.
    }
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [isOpen, updatePosition])

  // Reset positioning flag when opening
  React.useEffect(() => {
    if (isOpen) {
      // We start unpositioned
      // But updatePosition is called in the other effect.
      // We need a ref or state that blocks visibility until updatePosition finishes.
    } else {
      // When closing, we keep isPositioned true so it fades out at current spot?
      // Yes.
    }
  }, [isOpen])

  // Track if we have a valid position for the CURRENT open session
  // We can infer this: if isOpen is true, and coords are 0,0 (unless actually 0,0), it's invalid.
  // But 0,0 is possible.
  // Let's use a ref for "hasCalculatedPosition" to avoid re-renders? 
  // No, we need re-render to update class. State `isPositioned`.

  // Simplification: just fix transition-all first. That is the main culprit.

  const dropdownContent = (
    <div
      ref={contentRef}
      inert={!isOpen}
      data-dialog-escape-layer={isOpen ? '' : undefined}
      className={cn(
        "fixed bg-card rounded-xl shadow-xl border-0 transition-[opacity,transform] duration-200 ease-out z-[10003] min-w-[160px]",
        isOpen
          ? 'opacity-100 scale-100 translate-y-0'

          : 'opacity-0 scale-95 pointer-events-none',
        matchWidth && "w-full",
        contentClassName
      )}
      style={{
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        transformOrigin: transformOrigin,
        width: matchWidth && triggerWidth ? `${triggerWidth}px` : undefined,
        minWidth: matchWidth && triggerWidth ? `${triggerWidth}px` : '160px',
        maxWidth: matchWidth && triggerWidth ? `${triggerWidth}px` : (contentClassName?.includes('max-w-') ? undefined : '320px'),
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)'
      }}
    >
      {children}
    </div>
  )

  return (
    <DropdownContext.Provider value={{ closeDropdown }}>
      <div
        ref={ref}
        className={cn("relative inline-block", className)}
        {...props}
      >
        <div
          ref={triggerRef}
          onClick={() => setIsOpen(!isOpen)}
          className="cursor-pointer"
        >
          {trigger}
        </div>

        {mounted && typeof document !== 'undefined'
          ? createPortal(dropdownContent, dialogPortalTarget ?? document.body)
          : null}
      </div>
    </DropdownContext.Provider>
  )
})

CustomDropdown.displayName = "CustomDropdown"

// Custom dropdown content component
const CustomDropdownContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className = '', style, ...props }, ref) => {
  const hasFullWidth = className.includes('w-full');
  return (
    <div
      ref={ref}
      className={cn(
        "p-1 min-w-[160px]",
        hasFullWidth ? "max-w-none" : "max-w-[200px]",
        className
      )}
      style={{
        ...(hasFullWidth && { maxWidth: '100%' }),
        ...style
      }}
      {...props}
    />
  );
})
CustomDropdownContent.displayName = "CustomDropdownContent"

// Custom dropdown item component
const CustomDropdownItem = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement>
>(({ className, onClick, ...props }, ref) => {
  const { closeDropdown } = React.useContext(DropdownContext)

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    closeDropdown()
    onClick?.(e)
  }

  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        "relative flex w-full cursor-default select-none items-center rounded-sm px-3 py-2 text-sm outline-none transition-colors hover:bg-slate-50 hover:text-primary focus:bg-slate-50 text-left whitespace-nowrap text-slate-700",
        className
      )}
      onClick={handleClick}
      {...props}
    />
  )
})
CustomDropdownItem.displayName = "CustomDropdownItem"

// Custom dropdown separator component
const CustomDropdownSeparator = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-[var(--border-subtle)]", className)}
    {...props}
  />
))
CustomDropdownSeparator.displayName = "CustomDropdownSeparator"

export {
  CustomDropdown,
  CustomDropdownContent,
  CustomDropdownItem,
  CustomDropdownSeparator,
}
