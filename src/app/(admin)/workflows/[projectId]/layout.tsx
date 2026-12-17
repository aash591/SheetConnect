'use client';

export default function ProjectLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <div className="w-full h-full overflow-hidden bg-card rounded-lg shadow-sm">
            {children}
        </div>
    );
}
