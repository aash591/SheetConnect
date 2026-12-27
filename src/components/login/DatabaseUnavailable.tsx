import { Alert, AlertDescription } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';

export function DatabaseUnavailable({ retryPath }: { retryPath: '/login' | '/setup' }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-5 py-10 text-foreground">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-7 shadow-sm">
        <Alert variant="warning">
          <AlertDescription>
            <h1 className="font-semibold">Database unavailable</h1>
            <p className="mt-1 text-foreground">SheetConnect couldn’t check the workspace setup. Try again, or ask your administrator to check the database connection.</p>
          </AlertDescription>
        </Alert>
        <form action={retryPath} className="mt-4">
          <Button type="submit">Try again</Button>
        </form>
      </section>
    </main>
  );
}
