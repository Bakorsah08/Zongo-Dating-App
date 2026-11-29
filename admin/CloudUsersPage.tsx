import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuthContext } from '../auth/AuthContext';
import InlineErrorBanner from '../components/InlineErrorBanner';
import { BADGE_TIERS } from '../constants';
import {
  adjustUserTokens,
  listAdminUsers,
  updateAdminUser,
  type AdminUserRow,
} from '../services/supabaseAdminData';

const PAGE_SIZE = 25;
const EARNINGS_PER_USD = 100;

const inputCls =
  'w-full px-4 py-2 bg-zinc-200 dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 rounded-xl text-zinc-900 dark:text-white';

/** Real users from Supabase, through the admin-data Edge Function. */
const CloudUsersPage: React.FC = () => {
  const { session } = useAuthContext();
  const isSuperAdmin = session?.user.role === 'super_admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const editId = searchParams.get('edit');

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdminUserRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const r = await listAdminUsers({
      search: editId && !query ? editId : query,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    });
    setLoading(false);
    if ('error' in r) {
      setError(r.error);
      return;
    }
    setUsers(r.data.users);
    setTotal(r.data.total);
    if (editId) setEditing(r.data.users.find((u) => u.id === editId) ?? null);
  }, [query, page, editId]);

  useEffect(() => {
    void load();
  }, [load]);

  const close = () => {
    setEditing(null);
    if (editId) setSearchParams({});
  };

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-black text-zinc-900 dark:text-white">Users</h1>
        <p className="text-zinc-500 mt-1">
          {total.toLocaleString()} real members. AI companions are not listed.
        </p>
      </div>

      <form
        className="flex flex-wrap gap-3 mb-6"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(0);
          setQuery(search.trim());
          if (editId) setSearchParams({});
        }}
      >
        <input
          id="admin-user-search"
          type="search"
          placeholder="Search by name, place or user ID"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="px-4 py-2 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl text-zinc-900 dark:text-white placeholder-zinc-400 focus:outline-none focus:border-rose-500 w-72"
        />
        <button type="submit" className="px-5 py-2 rounded-xl bg-rose-600 text-white font-bold">
          Search
        </button>
        {query && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setQuery('');
              setPage(0);
            }}
            className="px-4 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700 text-sm"
          >
            Clear
          </button>
        )}
      </form>

      {error && (
        <div className="mb-6">
          <InlineErrorBanner message={error} onRetry={() => void load()} />
        </div>
      )}

      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-zinc-200 dark:border-zinc-800">
                {['User', 'Badge', 'Status', 'Tokens', 'Earnings', 'Paid out', 'Joined', ''].map((h) => (
                  <th key={h} className="text-left p-4 text-zinc-500 font-medium text-sm whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && users.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-6 text-zinc-500">
                    Loading users…
                  </td>
                </tr>
              )}
              {!loading && users.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-6 text-zinc-500">
                    {query ? 'No users match that search.' : 'No users yet.'}
                  </td>
                </tr>
              )}
              {users.map((u) => (
                <tr key={u.id} className="border-b border-zinc-200 dark:border-zinc-800/50">
                  <td className="p-4">
                    <div className="flex items-center gap-3">
                      {u.avatar_url ? (
                        <img src={u.avatar_url} alt="" className="w-10 h-10 rounded-full object-cover" />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                      )}
                      <div className="min-w-0">
                        <p className="font-medium truncate">{u.display_name}</p>
                        <p className="text-xs text-zinc-500 truncate">
                          {u.email ?? 'Guest account'} · {u.age} · {u.location || 'No location'}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="p-4">
                    <span className="px-2 py-1 rounded-lg bg-zinc-200 dark:bg-zinc-800 text-sm">{u.badge_tier || 'none'}</span>
                  </td>
                  <td className="p-4 text-sm whitespace-nowrap">
                    {u.is_live ? (
                      <span className="text-rose-400">Live</span>
                    ) : u.is_online ? (
                      <span className="text-emerald-500">Online</span>
                    ) : (
                      <span className="text-zinc-500">Offline</span>
                    )}
                  </td>
                  <td className="p-4 tabular-nums">💎 {u.token_balance.toLocaleString()}</td>
                  <td className="p-4 tabular-nums">${(u.earnings / EARNINGS_PER_USD).toFixed(2)}</td>
                  <td className="p-4 tabular-nums">${(u.transferred_out / EARNINGS_PER_USD).toFixed(2)}</td>
                  <td className="p-4 text-sm text-zinc-500 whitespace-nowrap">{new Date(u.created_at).toLocaleDateString()}</td>
                  <td className="p-4 text-right">
                    <button
                      type="button"
                      onClick={() => setEditing(u)}
                      className="px-3 py-1.5 bg-rose-600/20 text-rose-500 hover:bg-rose-600/30 rounded-lg text-sm font-medium"
                    >
                      Manage
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {pages > 1 && (
        <div className="mt-4 flex items-center gap-3 text-sm">
          <button
            type="button"
            disabled={page === 0 || loading}
            onClick={() => setPage((p) => p - 1)}
            className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-zinc-500">
            Page {page + 1} of {pages}
          </span>
          <button
            type="button"
            disabled={page + 1 >= pages || loading}
            onClick={() => setPage((p) => p + 1)}
            className="px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}

      {editing && (
        <ManageUserModal
          user={editing}
          canAdjustTokens={isSuperAdmin}
          onClose={close}
          onSaved={() => {
            close();
            void load();
          }}
        />
      )}
    </div>
  );
};

const ManageUserModal: React.FC<{
  user: AdminUserRow;
  canAdjustTokens: boolean;
  onClose: () => void;
  onSaved: () => void;
}> = ({ user, canAdjustTokens, onClose, onSaved }) => {
  const [name, setName] = useState(user.display_name);
  const [badge, setBadge] = useState(user.badge_tier || 'none');
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const saveProfile = async () => {
    const patch: { display_name?: string; badge_tier?: string } = {};
    if (name.trim() && name.trim() !== user.display_name) patch.display_name = name.trim();
    if (badge !== (user.badge_tier || 'none')) patch.badge_tier = badge;
    if (!Object.keys(patch).length) return onClose();
    setBusy(true);
    const r = await updateAdminUser(user.id, patch);
    setBusy(false);
    if ('error' in r) setError(r.error);
    else onSaved();
  };

  const adjust = async () => {
    const n = Math.round(Number(delta));
    if (!Number.isFinite(n) || n === 0) return setError('Enter a token amount, such as 100 or -50.');
    if (!reason.trim()) return setError('Add a reason for the adjustment.');
    setBusy(true);
    const r = await adjustUserTokens(user.id, n, reason.trim());
    setBusy(false);
    if ('error' in r) setError(r.error);
    else onSaved();
  };

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true">
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-zinc-200 dark:border-zinc-800">
          <h2 className="text-xl font-bold">{user.display_name}</h2>
          <p className="text-xs text-zinc-500 mt-1 break-all">
            {user.email ?? 'Guest account'} · ID {user.id}
          </p>
        </div>
        <div className="p-6 space-y-6">
          {error && <InlineErrorBanner message={error} onDismiss={() => setError(null)} />}

          <section className="space-y-3">
            <h3 className="font-bold">Profile</h3>
            <div>
              <label htmlFor="mu-name" className="block text-zinc-500 text-sm mb-1">
                Display name
              </label>
              <input id="mu-name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label htmlFor="mu-badge" className="block text-zinc-500 text-sm mb-1">
                VIP badge
              </label>
              <select id="mu-badge" value={badge} onChange={(e) => setBadge(e.target.value)} className={inputCls}>
                {BADGE_TIERS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id === 'none' ? 'No badge' : b.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveProfile()}
              className="px-5 py-2 rounded-xl bg-rose-600 text-white font-bold disabled:opacity-50"
            >
              Save profile
            </button>
          </section>

          <section className="space-y-3 border-t border-zinc-200 dark:border-zinc-800 pt-6">
            <h3 className="font-bold">Tokens</h3>
            <p className="text-sm text-zinc-500">
              Balance: 💎 {user.token_balance.toLocaleString()}. Adjustments are recorded in the wallet ledger and audit log.
            </p>
            {canAdjustTokens ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="mu-delta" className="block text-zinc-500 text-sm mb-1">
                      Add or remove
                    </label>
                    <input
                      id="mu-delta"
                      type="number"
                      placeholder="e.g. 100 or -50"
                      value={delta}
                      onChange={(e) => setDelta(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="mu-reason" className="block text-zinc-500 text-sm mb-1">
                      Reason
                    </label>
                    <input
                      id="mu-reason"
                      placeholder="e.g. Refund for failed call"
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void adjust()}
                  className="px-5 py-2 rounded-xl border border-rose-500 text-rose-500 font-bold disabled:opacity-50"
                >
                  Apply adjustment
                </button>
              </>
            ) : (
              <p className="text-sm text-zinc-500">Only super admins can change token balances.</p>
            )}
          </section>
        </div>
        <div className="p-6 border-t border-zinc-200 dark:border-zinc-800 flex justify-end">
          <button type="button" onClick={onClose} className="px-5 py-2 rounded-xl border border-zinc-300 dark:border-zinc-700">
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default CloudUsersPage;
