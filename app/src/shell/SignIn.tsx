import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Button } from '../ui/button';
import { useCreator } from './creator-context';

/** Asks a guest to sign in or make an account, and says that the game waits for them. */
export function SignIn() {
  const { signIn } = useCreator();
  const reason = useSyncExternalStore(signIn.subscribe, signIn.reason, signIn.reason);
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!reason) return;
    // Focus goes back to the button that asked.
    const asked = document.activeElement as HTMLElement | null;
    first.current?.focus();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && signIn.dismiss();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      asked?.focus();
    };
  }, [reason, signIn]);

  if (!reason) return null;
  return (
    <section
      role="dialog"
      aria-label="Sign in"
      aria-modal="false"
      className="fixed inset-x-3 top-14 z-50 mx-auto max-w-md space-y-3 rounded-md border border-line bg-bg-2 p-4 text-sm shadow-xl"
    >
      <h2 className="font-display text-base font-bold">
        {reason === 'release' ? 'Sign in to release your game' : 'Sign in to save to your account'}
      </h2>
      <p className="text-muted">
        Your game stays in this browser while you sign in or make an account. Then the creator opens it again, and you can save it to your
        account.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button ref={first} size="sm" variant="primary" onClick={() => void signIn.go('login')}>
          Sign in
        </Button>
        <Button size="sm" variant="secondary" onClick={() => void signIn.go('register')}>
          Create an account
        </Button>
        <Button size="sm" variant="ghost" onClick={() => signIn.dismiss()}>
          Keep working
        </Button>
      </div>
    </section>
  );
}
