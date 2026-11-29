import React, { useState } from 'react';

interface DeleteAccountSheetProps {
  onConfirm: () => Promise<string | null>;
  onClose: () => void;
}

/** Confirmation step for permanently deleting the account. */
const DeleteAccountSheet: React.FC<DeleteAccountSheetProps> = ({ onConfirm, onClose }) => {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = typed.trim().toUpperCase() === 'DELETE';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError(null);
    const err = await onConfirm();
    setBusy(false);
    if (err) setError(err);
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/50" onClick={onClose} role="presentation">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-title"
        onSubmit={(e) => void submit(e)}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl bg-white p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-zinc-900"
      >
        <h2 id="delete-title" className="text-lg font-bold">
          Delete your account?
        </h2>
        <p className="mt-2 text-sm text-zinc-600">This can&apos;t be undone. We will permanently delete:</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-zinc-600">
          <li>your profile, photos and chat media</li>
          <li>your matches, messages, follows and blocks</li>
          <li>your token balance and gift earnings, including cash-outs that haven&apos;t been paid yet</li>
        </ul>
        <p className="mt-3 text-sm text-zinc-600">
          Store purchases can&apos;t be refunded by deleting your account. Subscriptions or refunds are handled by Apple or Google.
        </p>
        <label htmlFor="delete-confirm" className="mt-4 block text-sm font-semibold">
          Type DELETE to confirm
        </label>
        <input
          id="delete-confirm"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          className="mt-1 w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm outline-none focus:border-red-500"
        />
        {error && (
          <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}
        <div className="mt-5 flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 rounded-2xl border border-zinc-300 py-3 font-bold">
            Keep account
          </button>
          <button type="submit" disabled={!ready || busy} className="flex-1 rounded-2xl bg-red-600 py-3 font-bold text-white disabled:opacity-40">
            {busy ? 'Deleting…' : 'Delete forever'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default DeleteAccountSheet;
