'use client';

import React from 'react';
import { TenantLogo } from './TenantLogo';

interface AuthFormLayoutProps {
  children: React.ReactNode;
}

export function AuthFormLayout({ children }: AuthFormLayoutProps) {
  return (
    <main className="form-container">
      <section className="form-card" aria-labelledby="sign-in-title">
        <div className="form-logo">
          <TenantLogo width={144} />
        </div>
        {children}
      </section>
    </main>
  );
}

