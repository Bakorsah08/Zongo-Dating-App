import React, { useMemo, useState } from 'react';
import { LEGAL_LINKS } from '../lib/legalLinks';
import type { ConfirmBirthdateResult } from '../services/supabaseAgeGate';

interface AgeGatePageProps {
  /** Account already refused for being under 18. */
  locked: boolean;
  onConfirm: (isoDate: string) => Promise<ConfirmBirthdateResult>;
  onSignOut: () => void;
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function daysIn(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** Asks for a date of birth before anyone can use the app. Zongo is for adults (18+). */
const AgeGatePage: React.FC<AgeGatePageProps> = ({ locked, onConfirm, onSignOut }) => {
  const thisYear = new Date().getFullYear();
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState(locked);

  const years = useMemo(() => Array.from({ length: 100 }, (_, i) => thisYear - i), [thisYear]);
  const maxDay = year && month ? daysIn(Number(year), Number(month)) : 31;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!day || !month || !year) return setError('Enter your full date of birth.');
    if (!agree) return setError('Confirm that you are 18 or older and agree to the terms.');
    const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
    setBusy(true);
    const r = await onConfirm(iso);
    setBusy(false);
    if (r.ok === true) return;
    if (r.error === 'underage') setRefused(true);
    else if (r.error === 'invalid_date') setError('That date of birth is not valid.');
    else setError('We could not save your date of birth. Check your connection and try again.');
  };

  const selectCls =
    'w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-3 text-white outline-none focus:border-pink-500';

  if (refused) {
    return (
      <div className="min-h-[100dvh] w-full bg-black text-white flex flex-col items-center justify-center p-6 text-center">
        <h1 className="text-2xl font-bold mb-3">Zongo is for adults</h1>
        <p className="text-white/70 max-w-sm mb-8">
          You need to be 18 or older to use Zongo. This account can&apos;t be used.
        </p>
        <button type="button" onClick={onSignOut} className="rounded-xl bg-white px-6 py-3 font-bold text-black">
          Sign out
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] w-full bg-black text-white flex flex-col items-center justify-center p-6">
      <form onSubmit={(e) => void submit(e)} className="w-full max-w-sm flex flex-col gap-5" noValidate>
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-1">When were you born?</h1>
          <p className="text-white/70 text-sm">
            Zongo is for people 18 and older. Only your age is shown on your profile, never your birthday.
          </p>
        </div>

        <fieldset className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
          <legend className="sr-only">Date of birth</legend>
          <label className="sr-only" htmlFor="dob-day">
            Day
          </label>
          <select id="dob-day" value={day} onChange={(e) => setDay(e.target.value)} className={selectCls}>
            <option value="">Day</option>
            {Array.from({ length: maxDay }, (_, i) => String(i + 1)).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="dob-month">
            Month
          </label>
          <select id="dob-month" value={month} onChange={(e) => setMonth(e.target.value)} className={selectCls}>
            <option value="">Month</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={String(i + 1)}>
                {m}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="dob-year">
            Year
          </label>
          <select id="dob-year" value={year} onChange={(e) => setYear(e.target.value)} className={selectCls}>
            <option value="">Year</option>
            {years.map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
        </fieldset>

        <label className="flex items-start gap-3 text-sm text-white/80">
          <input
            id="dob-agree"
            type="checkbox"
            checked={agree}
            onChange={(e) => setAgree(e.target.checked)}
            className="mt-1 h-4 w-4 accent-pink-500"
          />
          <span>
            I am 18 or older and I agree to the{' '}
            {LEGAL_LINKS.terms ? (
              <a href={LEGAL_LINKS.terms} target="_blank" rel="noopener noreferrer" className="underline">
                Terms of Service
              </a>
            ) : (
              'Terms of Service'
            )}
            ,{' '}
            {LEGAL_LINKS.guidelines ? (
              <a href={LEGAL_LINKS.guidelines} target="_blank" rel="noopener noreferrer" className="underline">
                Community Guidelines
              </a>
            ) : (
              'Community Guidelines'
            )}{' '}
            and{' '}
            {LEGAL_LINKS.privacy ? (
              <a href={LEGAL_LINKS.privacy} target="_blank" rel="noopener noreferrer" className="underline">
                Privacy Policy
              </a>
            ) : (
              'Privacy Policy'
            )}
            .
          </span>
        </label>

        {error && (
          <p role="alert" className="rounded-xl bg-red-500/15 px-4 py-3 text-sm text-red-200">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy}
          className="rounded-xl bg-pink-600 py-3 font-bold text-white disabled:opacity-50"
        >
          {busy ? 'Checking…' : 'Continue'}
        </button>
        <button type="button" onClick={onSignOut} className="text-sm text-white/60 underline">
          Sign out
        </button>
      </form>
    </div>
  );
};

export default AgeGatePage;
