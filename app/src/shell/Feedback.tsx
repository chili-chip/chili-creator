import { ExternalLink, X } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { ApiError, FEEDBACK_LIMITS, FEEDBACK_REPO_URL, type Feedback as FeedbackBody, type FeedbackIssue, type FeedbackKind } from '../chili-api';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import { Input, Textarea } from '../ui/input';
import { Segmented } from '../ui/segmented';

const KINDS: readonly { value: FeedbackKind; label: string }[] = [
  { value: 'bug', label: 'Bug' },
  { value: 'idea', label: 'Idea' },
  { value: 'other', label: 'Other' },
];

const linkClass = 'inline-flex items-center gap-1 text-phosphor underline';

// z-[100]: above dockview's sashes (z-index 99), which otherwise take clicks on the panel.
/** A form that sends a bug, an idea or anything else to GitHub through the platform (#100). */
export function Feedback({
  signedIn,
  phone,
  onSend,
  onClose,
}: {
  /** Only signed-in people can send; others get a link to GitHub. */
  signedIn: boolean;
  phone: boolean;
  onSend(feedback: Omit<FeedbackBody, 'context'>): Promise<FeedbackIssue>;
  onClose(): void;
}) {
  const id = useId();
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [issue, setIssue] = useState<FeedbackIssue | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    setError('');
    try {
      setIssue(await onSend({ kind, title: title.trim(), message: message.trim() }));
    } catch (err) {
      if (err instanceof ApiError && err.kind === 'rate-limited') setError('You sent a lot of feedback. Try again in an hour.');
      else setError(err instanceof Error ? err.message : 'Could not send feedback.');
    } finally {
      setSending(false);
    }
  }

  const githubLink = (
    <a href={`${FEEDBACK_REPO_URL}/issues/new`} target="_blank" rel="noreferrer" className={linkClass}>
      open an issue on GitHub
      <ExternalLink className="size-3" aria-hidden />
    </a>
  );

  return (
    <section
      role="dialog"
      aria-label="Send feedback"
      aria-modal="false"
      className={cn(
        'fixed z-[100] flex flex-col gap-3 overflow-auto rounded-md border border-line bg-bg-2 p-3 text-sm shadow-xl',
        phone ? 'inset-x-3 top-14 bottom-20' : 'right-4 bottom-10 max-h-[70vh] w-96',
      )}
    >
      <div className="flex items-center gap-2">
        <h2 className="font-display text-base font-bold">Send feedback</h2>
        <Button size="icon" variant="ghost" aria-label="Close feedback" className="ml-auto" onClick={onClose}>
          <X />
        </Button>
      </div>
      {!signedIn ? (
        <p className="text-xs text-muted">Sign in to Chili Platform to send feedback from here. You can also {githubLink}.</p>
      ) : issue ? (
        <p className="text-xs text-muted">
          Thank you! We read every message. Follow it on{' '}
          <a href={issue.url} target="_blank" rel="noreferrer" className={linkClass}>
            GitHub, issue #{issue.number}
            <ExternalLink className="size-3" aria-hidden />
          </a>
          .
        </p>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
          <Segmented<FeedbackKind> label="Kind" value={kind} options={KINDS} onChange={setKind} />
          <label className="flex flex-col gap-1 text-xs" htmlFor={`${id}-title`}>
            Title
            <Input
              id={`${id}-title`}
              value={title}
              maxLength={FEEDBACK_LIMITS.title}
              placeholder={kind === 'bug' ? 'What went wrong?' : kind === 'idea' ? 'What would help?' : 'In a few words'}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-xs" htmlFor={`${id}-message`}>
            Message
            <Textarea
              id={`${id}-message`}
              value={message}
              maxLength={FEEDBACK_LIMITS.message}
              className="font-sans"
              placeholder={kind === 'bug' ? 'What did you do, what happened, and what did you expect?' : ''}
              onChange={(event) => setMessage(event.target.value)}
            />
          </label>
          <p className="text-xs text-muted">
            Your feedback is posted publicly on GitHub, without your name. The editor, creator version and browser are added.
          </p>
          {error && (
            <p role="alert" className="text-xs text-chili">
              {error}
            </p>
          )}
          <Button type="submit" variant="primary" size="sm" className="w-fit" disabled={sending || !title.trim() || !message.trim()}>
            {sending ? 'Sending…' : 'Send'}
          </Button>
        </form>
      )}
    </section>
  );
}
