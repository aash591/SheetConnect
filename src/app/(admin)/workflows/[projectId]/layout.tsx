'use client';

export default function ProjectLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <div className="h-full min-w-0 overflow-hidden rounded-xl border border-border bg-card">
            {children}
        </div>
    );
}
