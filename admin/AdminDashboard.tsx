import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminStore } from './store';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import InlineErrorBanner from '../components/InlineErrorBanner';
import {
  fetchAdminStats,
  listAdminUsers,
  type AdminStats,
  type AdminUserRow,
} from '../services/supabaseAdminData';
import { useAdminSettings } from './useAdminSettings';

/** Creator earnings are stored in points; 100 points = US$1 (same rate as the cash-out screen). */
const EARNINGS_PER_USD = 100;

const usd = (points: number) =>
  `$${(points / EARNINGS_PER_USD).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

type RecentUser = { id: string; name: string; avatar: string; badge: string; online: boolean };

function localView() {
  const users = adminStore.getUsers();
  const stats: AdminStats = {
    totalUsers: users.length,
    newUsers7d: 0,
    onlineUsers: users.filter((u) => u.isOnline).length,
    liveUsers: users.filter((u) => u.isLive).length,
    vipUsers: users.filter((u) => u.badgeTier && u.badgeTier !== 'none').length,
    tokensInCirculation: 0,
    tokensPurchased: 0,
    purchaseCount: 0,
    creatorEarnings: users.reduce((s, u) => s + (u.earnings || 0), 0),
    creatorPaidOut: users.reduce((s, u) => s + (u.transferredOut || 0), 0),
    pendingCashouts: 0,
    pendingCashoutAmount: 0,
  };
  const recent: RecentUser[] = users.slice(0, 5).map((u) => ({
    id: u.id,
    name: u.name,
    avatar: u.avatar,
    badge: u.badgeTier || 'none',
    online: u.isOnline,
  }));
  return { stats, recent };
}

const AdminDashboard: React.FC = () => {
  const cloud = isSupabaseConfigured();
  const { monetization, gifts, badges } = useAdminSettings();
  const [stats, setStats] = useState<AdminStats | null>(cloud ? null : localView().stats);
  const [recent, setRecent] = useState<RecentUser[]>(cloud ? [] : localView().recent);
  const [error, setError] = useState<string | null>(null);
  const tokenPackages = adminStore.getTokenPackages();

  useEffect(() => {
    if (!cloud) return;
    let alive = true;
    void (async () => {
      const [s, u] = await Promise.all([fetchAdminStats(), listAdminUsers({ limit: 5 })]);
      if (!alive) return;
      if ('error' in s) setError(s.error);
      else setStats(s.data);
      if ('error' in u) setError(u.error);
      else
        setRecent(
          u.data.users.map((r: AdminUserRow) => ({
            id: r.id,
            name: r.display_name,
            avatar: r.avatar_url,
            badge: r.badge_tier || 'none',
            online: r.is_online,
          }))
        );
    })();
    return () => {
      alive = false;
    };
  }, [cloud]);

  const v = (n: number | undefined) => (stats ? (n ?? 0).toLocaleString() : '…');

  const cards = [
    { label: 'Total users', value: v(stats?.totalUsers), icon: '👥', color: 'from-blue-500 to-cyan-500', link: '/admin/users' },
    { label: 'New this week', value: v(stats?.newUsers7d), icon: '✨', color: 'from-teal-500 to-emerald-500', link: '/admin/users' },
    { label: 'Online now', value: v(stats?.onlineUsers), icon: '🟢', color: 'from-emerald-500 to-green-500', link: '/admin/users' },
    { label: 'Live now', value: v(stats?.liveUsers), icon: '📺', color: 'from-rose-500 to-pink-500', link: '/admin/users' },
    { label: 'VIP users', value: v(stats?.vipUsers), icon: '👑', color: 'from-amber-500 to-yellow-500', link: '/admin/users' },
    { label: 'Cash-outs waiting', value: v(stats?.pendingCashouts), icon: '🏦', color: 'from-violet-500 to-purple-500', link: '/admin/payout' },
    { label: 'Badges', value: badges.length, icon: '🏅', color: 'from-orange-500 to-red-500', link: '/admin/badges' },
    { label: 'Gifts', value: gifts.length, icon: '🎁', color: 'from-pink-500 to-rose-500', link: '/admin/gifts' },
  ];

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-black text-zinc-900 dark:text-white">Dashboard</h1>
        <p className="text-zinc-500 mt-1">
          {cloud ? 'Live figures from your Supabase project' : 'Local demo data (Supabase is not configured)'}
        </p>
      </div>

      {error && (
        <div className="mb-6">
          <InlineErrorBanner message={error} />
        </div>
      )}

      <div className="-mx-2 overflow-x-auto px-2 pb-1 sm:mx-0 sm:px-0 lg:overflow-visible lg:pb-0">
        <div className="flex min-w-max gap-3 lg:min-w-0 lg:grid lg:w-full lg:grid-cols-8 lg:gap-4">
          {cards.map((stat) => (
            <Link key={stat.label} to={stat.link} className="block w-[9.25rem] shrink-0 group lg:w-auto lg:min-w-0 lg:shrink">
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-4 lg:p-5 hover:border-zinc-400 dark:hover:border-zinc-700 transition-all group-hover:scale-[1.02]">
                <div className="mb-4 flex items-center justify-between lg:mb-5">
                  <span className="text-2xl lg:text-3xl">{stat.icon}</span>
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-gradient-to-r sm:text-xs sm:px-2 sm:py-1 sm:rounded-lg ${stat.color} text-white`}>
                    View
                  </span>
                </div>
                <p className="text-lg font-black text-zinc-900 dark:text-white lg:text-xl xl:text-2xl">{stat.value}</p>
                <p className="mt-1 line-clamp-2 text-xs text-zinc-500 lg:text-sm">{stat.label}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-stretch">
        <div className="flex h-full min-h-0 flex-col p-6 bg-gradient-to-br from-emerald-900/30 to-green-900/20 border border-emerald-700/50 rounded-2xl">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-zinc-900 dark:text-white">
            <span>💎</span> Tokens and creator money
          </h2>
          <div className="grid flex-1 grid-cols-1 gap-6 sm:grid-cols-3">
            <div>
              <p className="mb-1 text-xs font-bold uppercase text-zinc-500">Tokens bought</p>
              <p className="text-2xl font-black text-zinc-900 dark:text-white">{v(stats?.tokensPurchased)}</p>
              <p className="mt-1 text-xs text-zinc-500">{v(stats?.purchaseCount)} confirmed purchases. Revenue figures are in your Stripe and store dashboards.</p>
            </div>
            <div>
              <p className="mb-1 text-xs font-bold uppercase text-zinc-500">Tokens held by users</p>
              <p className="text-2xl font-black text-zinc-900 dark:text-white">{v(stats?.tokensInCirculation)}</p>
              <p className="mt-1 text-xs text-zinc-500">Unspent balances across all wallets</p>
            </div>
            <div>
              <p className="mb-1 text-xs font-bold uppercase text-zinc-500">Owed to creators</p>
              <p className="text-2xl font-black text-zinc-900 dark:text-emerald-400">{stats ? usd(stats.creatorEarnings + stats.pendingCashoutAmount) : '…'}</p>
              <p className="mt-1 text-xs text-zinc-500">
                Unclaimed earnings plus {stats ? usd(stats.pendingCashoutAmount) : '…'} in pending cash-outs. Paid so far: {stats ? usd(stats.creatorPaidOut) : '…'}
              </p>
            </div>
          </div>
        </div>

        <Link
          to="/admin/monetization"
          className="group flex h-full min-h-0 flex-col p-6 bg-gradient-to-br from-rose-900/20 to-pink-900/20 border border-rose-800/50 rounded-2xl transition-all hover:border-rose-700"
        >
          <h2 className="mb-4 flex items-center gap-2 text-lg font-bold text-zinc-900 dark:text-white">
            <span>💰</span> Monetization settings
          </h2>
          <div className="grid min-w-0 flex-1 grid-cols-4 gap-2 sm:gap-4">
            {[
              ['Starter tokens', `${monetization.starterTokens}`],
              ['Live entry', `💎 ${monetization.liveStreamEntryTokens}`],
              ['Video call', `💎 ${monetization.videoCallTokens}`],
              ['Super Like', `💎 ${monetization.superLikeTokens}`],
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <p className="text-[10px] font-bold uppercase leading-tight text-zinc-500 sm:text-xs">{label}</p>
                <p className="truncate text-[1.75rem] font-bold leading-tight text-zinc-900 dark:text-white">{value}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-zinc-500">
            Live: {monetization.liveStreamingEnabled ? 'On' : 'Off'} · Gifts: {monetization.giftingEnabled ? 'On' : 'Off'} · Video:{' '}
            {monetization.videoCallEnabled ? 'On' : 'Off'} · VIP: {monetization.vipBadgesEnabled ? 'On' : 'Off'} · Creators keep{' '}
            {monetization.creatorRevenueSharePercent}% of gifts
          </p>
          <span className="mt-auto inline-block pt-2 text-sm font-medium text-rose-400 group-hover:underline">Edit monetization →</span>
        </Link>
      </div>

      <div className="mt-12 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6">
          <h2 className="text-lg font-bold text-zinc-900 dark:text-white mb-4">Newest users</h2>
          <div className="space-y-3">
            {recent.length === 0 && <p className="text-sm text-zinc-500">{stats ? 'No users yet.' : 'Loading…'}</p>}
            {recent.map((u) => (
              <div key={u.id} className="flex items-center gap-4 p-3 rounded-xl bg-zinc-100 dark:bg-zinc-800/50">
                {u.avatar ? (
                  <img src={u.avatar} alt="" className="w-10 h-10 rounded-full object-cover" />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="font-medium truncate text-zinc-900 dark:text-white">{u.name}</p>
                  <p className="text-xs text-zinc-500">
                    {u.badge === 'none' ? 'No badge' : u.badge} • {u.online ? 'Online' : 'Offline'}
                  </p>
                </div>
                <Link to={`/admin/users?edit=${u.id}`} className="text-rose-500 text-sm font-medium hover:underline">
                  Edit
                </Link>
              </div>
            ))}
          </div>
          <Link to="/admin/users" className="block mt-4 text-center text-rose-500 text-sm font-medium hover:underline">
            View all users →
          </Link>
        </div>

        <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6">
          <h2 className="text-lg font-bold text-zinc-900 dark:text-white mb-4">Quick actions</h2>
          <div className="space-y-3">
            {[
              ['/admin/payout', '🏦 Review cash-outs', 'Approve, reject or mark creator payouts as paid'],
              ['/admin/tokens', `💎 Token packages (${tokenPackages.length})`, 'Packages users can buy'],
              ['/admin/gifts', '🎁 Gifts', 'Gifts users send in chats and live streams'],
              ['/admin/monetization', '💰 Monetization', 'Token costs and feature switches'],
            ].map(([to, title, sub]) => (
              <Link
                key={to}
                to={to}
                className="block p-4 rounded-xl bg-zinc-100 dark:bg-zinc-800/50 hover:bg-zinc-200 dark:hover:bg-zinc-800 border border-zinc-200 dark:border-zinc-700/50 transition-colors"
              >
                <span className="font-medium text-zinc-900 dark:text-white">{title}</span>
                <p className="text-xs text-zinc-500 mt-1">{sub}</p>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminDashboard;
