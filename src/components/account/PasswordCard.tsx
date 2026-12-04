import { useState } from 'react';
import { Check, Eye, EyeOff, Lock } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Banner } from '../ui/Feedback';
import { messageOf } from './util';

const MIN_LENGTH = 8;

/** Set or update a password for signing in on TVs, kiosks, or non-passkey devices. */
export default function PasswordCard({
  setup = false,
  onSetupDone,
}: {
  setup?: boolean;
  onSetupDone?: () => void;
} = {}) {
  const { isDemo, email, updatePassword } = useAuth();
  const { push } = useToast();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaved(false);
    if (password.length < MIN_LENGTH) {
      setError(`Password must be at least ${MIN_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      await updatePassword(password);
      setPassword('');
      setConfirm('');
      setSaved(true);
      push({
        title: 'Password saved',
        body: 'You can now sign in with your email and password on any device or display TV.',
        tone: 'success',
      });
      if (setup) onSetupDone?.();
    } catch (err) {
      setError(messageOf(err, 'Could not update password. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader
        icon={<Lock className="h-[18px] w-[18px]" />}
        title="Password"
        subtitle={
          isDemo
            ? undefined
            : 'Optional backup for signing in on display TVs or devices without passkeys.'
        }
      />

      {isDemo ? (
        <p className="text-[13px] leading-relaxed text-muted">
          Setting a password lets you sign in on shared displays or devices without passkeys. Available on the live dashboard.
        </p>
      ) : (
        <form onSubmit={handleSave} className="space-y-3">
          {setup && (
            <div className="rounded-2xl border border-accent/40 bg-accent-soft p-3.5 text-[13px] leading-snug text-ink-2">
              <p className="font-semibold text-ink">Set a password for your account</p>
              <p className="mt-1">
                Choose a password{email ? ` for ${email}` : ''} so you can sign in directly on display TVs and other devices.
              </p>
            </div>
          )}

          <div>
            <label htmlFor="new-password" className="label">
              New password
            </label>
            <div className="relative">
              <input
                id="new-password"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError('');
                  setSaved(false);
                }}
                placeholder={`At least ${MIN_LENGTH} characters`}
                className="input h-10 pr-10 text-sm"
                minLength={MIN_LENGTH}
                required
              />
              <button
                type="button"
                onClick={() => setShow((v) => !v)}
                aria-label={show ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-subtle hover:bg-surface-3 hover:text-ink"
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="confirm-password" className="label">
              Confirm password
            </label>
            <input
              id="confirm-password"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => {
                setConfirm(e.target.value);
                setError('');
                setSaved(false);
              }}
              placeholder="Re-enter password"
              className="input h-10 text-sm"
              minLength={MIN_LENGTH}
              required
            />
          </div>

          {error && <Banner tone="danger">{error}</Banner>}
          {saved && !error && (
            <Banner tone="success">
              Password saved. Use your email and this password on the sign-in screen.
            </Banner>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="submit"
              size="sm"
              loading={saving}
              disabled={!password || !confirm}
              icon={<Check className="h-4 w-4" />}
            >
              {saving ? 'Saving…' : 'Save password'}
            </Button>
            {setup && onSetupDone && (
              <Button variant="ghost" size="sm" onClick={onSetupDone} disabled={saving}>
                Not now
              </Button>
            )}
          </div>
        </form>
      )}
    </Card>
  );
}
