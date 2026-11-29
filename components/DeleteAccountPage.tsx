import React, { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabase, isSupabaseConfigured } from '../lib/supabaseClient';
import { LEGAL_LINKS } from '../lib/legalLinks';
import { deleteMyAccount } from '../services/accountDeletion';

const SUPPORT_EMAIL = LEGAL_LINKS.supportEmail || 'support@zongo.app';

/**
 * Public page at /delete-account (the link Google Play asks for). Explains what is deleted,
 * lets email members sign in and delete their account, and points guests to the app.
 */
const DeleteAccountPage: React.FC = () => {
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    void getSupabase()
      .auth.getSession()
      .then(({ data }) => setSession(data.session));
  }, []);

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { data, error: err } = await getSupabase().auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (err) setError('That email and password did not match an account.');
    else setSession(data.session);
  };

  const remove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (typed.trim().toUpperCase() !== 'DELETE') return;
    setBusy(true);
    setError(null);
    const r = await deleteMyAccount();
    setBusy(false);
    if ('error' in r) setError(r.error);
    else setDone(true);
  };

  const input = 'w-full rounded-xl border border-zinc-300 px-3 py-3 text-sm outline-none focus:border-pink-500';

  return (
    <main className="min-h-[100dvh] bg-white text-zinc-900 px-4 py-10">
      <div className="mx-auto max-w-lg">
        <p className="text-xs font-bold uppercase tracking-widest text-pink-600">Zongo</p>
        <h1 className="mt-1 text-3xl font-black">Delete your Zongo account</h1>

        <section className="mt-6 space-y-2 text-sm text-zinc-700">
          <p>Deleting your account is permanent. We delete:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>your profile, photos and chat media</li>
            <li>your matches, messages, follows, blocks and notifications</li>
            <li>your token balance and gift earnings, including cash-outs that haven&apos;t been paid</li>
          </ul>
          <p>
            Deletion happens straight away. We keep a short audit entry that an account was deleted, without your name or
            email, and payment providers keep their own records of purchases as the law requires.
          </p>
          <p>
            <strong>In the app:</strong> Profile → Delete account (works for guest accounts too).
          </p>
        </section>

        <section className="mt-8 rounded-2xl border border-zinc-200 p-5">
          {done ? (
            <div role="status">
              <h2 className="text-lg font-bold">Your account has been deleted</h2>
              <p className="mt-1 text-sm text-zinc-600">You have been signed out. Thanks for trying Zongo.</p>
            </div>
          ) : !isSupabaseConfigured() ? (
            <p className="text-sm text-zinc-600">Online deletion isn&apos;t available right now. Email {SUPPORT_EMAIL} instead.</p>
          ) : !session ? (
            <form onSubmit={(e) => void signIn(e)} className="space-y-3">
              <h2 className="text-lg font-bold">Sign in to continue</h2>
              <label htmlFor="del-email" className="block text-sm font-semibold">
                Email
              </label>
              <input id="del-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
              <label htmlFor="del-password" className="block text-sm font-semibold">
                Password
              </label>
              <input
                id="del-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={input}
              />
              {error && (
                <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
                  {error}
                </p>
              )}
              <button type="submit" disabled={busy || !email || !password} className="w-full rounded-xl bg-zinc-900 py-3 font-bold text-white disabled:opacity-40">
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          ) : (
            <form onSubmit={(e) => void remove(e)} className="space-y-3">
              <h2 className="text-lg font-bold">Signed in as {session.user.email ?? 'a guest'}</h2>
              <label htmlFor="del-confirm" className="block text-sm font-semibold">
                Type DELETE to permanently delete this account
              </label>
              <input id="del-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className={input} />
              {error && (
                <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={busy || typed.trim().toUpperCase() !== 'DELETE'}
                className="w-full rounded-xl bg-red-600 py-3 font-bold text-white disabled:opacity-40"
              >
                {busy ? 'Deleting…' : 'Delete my account'}
              </button>
            </form>
          )}
        </section>

        <p className="mt-6 text-sm text-zinc-600">
          Can&apos;t sign in? Email <span className="select-all font-semibold">{SUPPORT_EMAIL}</span> from the address on your
          account and we will delete it for you.
        </p>
      </div>
    </main>
  );
};

export default DeleteAccountPage;
