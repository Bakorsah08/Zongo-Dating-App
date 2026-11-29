export type BadgeTier = 'none' | 'bronze' | 'silver' | 'gold' | 'platinum' | 'diamond';

export interface BadgeInfo {
  id: BadgeTier;
  name: string;
  icon: string;
  tokenCost: number;
  minEarningsToEarn: number; // Earn free by receiving this much in gifts
  rank: number; // Higher = better ranking on explore
}

/** Bank or mobile money payout details */
export interface PayoutDetails {
  type: 'bank' | 'mobile_money';
  /** For bank */
  bankName?: string;
  accountNumber?: string;
  accountName?: string;
  /** For mobile money */
  provider?: string; // e.g. MTN, Vodafone, Airtel
  mobileNumber?: string;
}

export type UserGender = 'male' | 'female';

export interface User {
  id: string;
  name: string;
  age: number;
  bio: string;
  avatar: string;
  interests: string[];
  location: string;
  distance: number; // Distance in miles/km for filtering
  isLive?: boolean;
  isOnline: boolean; // Online status for filtering
  album: string[];
  earnings?: number; // Total earnings from gifts
  viewerCount?: number; // Number of viewers for live stream
  isAI?: boolean; // Flag for AI companions
  personality?: string[]; // For AI "features"
  style?: string; // For AI "dressing"
  videoUrl?: string; // For AI video call simulation
  voiceName?: string; // For AI voice selection
  transferredOut?: number; // Amount withdrawn to bank/mobile money
  payoutDetails?: PayoutDetails;
  badgeTier?: BadgeTier; // VIP badge - affects explore page ranking
  gender?: UserGender; // For explore filtering (male sees females, female sees males)
}

/** Predetermined Explore ad run length + token price (set in Monetization; up to 10 tiers). */
export interface UserAdDurationTier {
  id: string;
  durationDays: number;
  tokenCost: number;
}

/** User-submitted Explore carousel ad — moderation queue + billing metadata. */
export interface UserAdSubmission {
  id: string;
  userId: string;
  status: 'pending' | 'approved' | 'rejected';
  title: string;
  subtitle: string;
  badgeLabel: string;
  imageUrl: string;
  imageDataUrl: string;
  backgroundColor: string;
  linkUrl: string;
  displayDurationSec: number;
  durationDays: number;
  tokensPaid: number;
  createdAt: number;
  reviewedAt?: number;
  /** Set when approved — slide id in explore carousel. */
  carouselAdId?: string;
}

/** One slide in the Explore first-tile carousel (Ad centre). */
export interface ExploreCarouselAd {
  id: string;
  /** When true, included in the live carousel on Explore. */
  enabled: boolean;
  badgeLabel: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  imageDataUrl: string;
  backgroundColor: string;
  linkUrl: string;
  /** Seconds to show this slide before advancing (carousel uses 3–120). */
  displayDurationSec: number;
  /** Platform = created in Ad centre; user = approved user submission. */
  source?: 'platform' | 'user';
  userSubmissionId?: string;
  submittedByUserId?: string;
  campaignDurationDays?: number;
  /** When the ad was set live; used with campaignDurationDays for expiry. */
  campaignStartedAt?: number;
  campaignEndsAt?: number;
}

export interface ExploreCarouselConfig {
  /** Order matches carousel sequence on Explore. */
  ads: ExploreCarouselAd[];
}

/** In-app notification stored per recipient user id (e.g. Super Like). */
export type AppNotificationType = 'super_like' | 'system';

export interface AppNotification {
  id: string;
  type: AppNotificationType;
  createdAt: number;
  read: boolean;
  /** Super Like sender */
  fromUserId?: string;
  fromName?: string;
  fromAvatar?: string;
  /** system — user ads, moderation, etc. */
  systemKind?: 'user_ad_expired' | 'user_ad_rejected' | 'user_ad_approved' | 'admin_broadcast';
  systemMessage?: string;
}

export interface Message {
  id: string;
  senderId: string;
  text?: string;
  imageUrl?: string;
  videoUrl?: string;
  /** Voice note (e.g. blob: URL from MediaRecorder). */
  audioUrl?: string;
  timestamp: number;
}

export enum View {
  EXPLORE = 'explore',
  FOLLOWING = 'following', // People I'm following
  CHATS = 'chats',
  CHAT_ROOM = 'chat_room',
  VIDEO_CALL = 'video_call',
  LIVE_STREAM = 'live_stream',
  HOST_LIVE = 'host_live', // Added for hosting own stream
  PROFILE = 'profile',
  TOKEN_SHOP = 'token_shop',
  USER_DETAIL = 'user_detail',
  HOME = 'home',
  CASH_OUT = 'cash_out',
}

export interface AppState {
  currentUser: User;
  tokens: number;
  matches: User[];
  followingIds: string[]; // User IDs the current user is following
  currentView: View;
  selectedChatPartner?: User;
  selectedLiveHost?: User;
  selectedUserForDetail?: User;
  profileReturnView?: View; // Where to go when backing from user profile
  liveStreamParticipants?: User[]; // Host + up to 3 guests for multi-person live
  /** Host mic/camera — synced so viewers see the same overlays when watching your id */
  liveHostBroadcastMedia?: { micOn: boolean; camOn: boolean };
}

export interface TokenPackage {
  id: string;
  tokens: number;
  price: string;
}

export interface Gift {
  id: string;
  name: string;
  icon: string;
  value: number;
}

/** Admin-managed monetization: token costs and feature flags. */
export interface MonetizationSettings {
  starterTokens: number;
  liveStreamEntryTokens: number;
  videoCallTokens: number;
  /** Tokens charged each billing tick (~10s) during an active call, after the upfront connection cost. */
  videoCallPerIntervalTokens: number;
  superLikeTokens: number;
  /** Token cost per calendar-day duration for user-submitted Explore ads (tiers are fixed; admin sets prices). */
  userAdDurationTiers: UserAdDurationTier[];
  liveStreamingEnabled: boolean;
  giftingEnabled: boolean;
  videoCallEnabled: boolean;
  vipBadgesEnabled: boolean;
  creatorCashoutEnabled: boolean;
  creatorRevenueSharePercent: number;
  /** Earnings points a creator gets per gifted token, before the revenue share (100 points = US$1). */
  earningsPointsPerToken: number;
}

/** What a token spend is for. The server looks up the price, so the app never sends an amount. */
export type SpendPurpose =
  | 'gift'
  | 'super_like'
  | 'live_entry'
  | 'video_call_start'
  | 'video_call_tick'
  | 'audio_call'
  | 'explore_ad'
  | 'badge_purchase'
  | 'badge_claim';

export interface SpendRequest {
  purpose: SpendPurpose;
  giftId?: string;
  /** Profile receiving a gift; only real members earn from it. */
  recipientId?: string;
  tierId?: string;
  badgeId?: string;
  context?: 'chat' | 'live' | 'profile';
}

/** Resolves true once the server has charged the tokens (or, in demo mode, the local balance). */
export type SpendTokensFn = (req: SpendRequest) => Promise<boolean>;
