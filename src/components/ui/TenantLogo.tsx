'use client';

import Image from 'next/image';
import { cn } from '@/lib/utils';
import { useAppConfig } from '@/components/providers/AppConfigProvider';

export function TenantLogo({ width, className }: { width: number; className?: string }) {
  const { appName } = useAppConfig();
  const iconSize = Math.round(width * 0.24);

  return (
    <span className={cn('inline-flex items-center gap-2 text-foreground', className)} style={{ width }}>
      <Image
        src="/logo/sheetconnect.png"
        alt=""
        width={iconSize}
        height={iconSize}
        className="shrink-0"
        priority
      />
      <span className="font-semibold tracking-tight" style={{ fontSize: width * 0.105 }}>{appName}</span>
    </span>
  );
}
