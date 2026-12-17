import {
  CURATED_DESTINATIONS,
  CURATED_EXPERIENCES,
  CURATED_GUIDES,
  CURATED_HOMESTAYS,
} from '../data/catalog.ts';
import {
  addToWishlist,
  fetchAdminSnapshot,
  fetchAllReviews,
  fetchApprovedCollection,
  fetchOwnerBookings,
  fetchOwnerCollection,
  fetchTravelNotes,
  fetchUserBookings,
  fetchUserNotifications,
  fetchUserPayments,
  fetchUserWishlist,
  removeFromWishlist,
} from '../services/firebaseService.ts';
import type {
  Booking,
  CulturalExperience,
  Destination,
  Homestay,
  NotificationItem,
  PageRoute,
  PaymentRecord,
  Review,
  SupportInquiry,
  TourGuide,
  TravelNote,
  UserProfile,
  WishlistItem,
} from '../types.ts';

export interface BookingDraft {
  listingId: string;
  listingType: 'homestay' | 'guide' | 'experience' | 'package';
  listingTitle: string;
  ownerId: string;
  unitPrice: number;
  location: string;
  imageUrl: string;
  maxGuests?: number;
  defaultGuests?: number;
  defaultPromo?: string;
  defaultCheckIn?: string;
  defaultCheckOut?: string;
  qrNote?: string;
  viaQr?: boolean;
}

export interface SearchFilterState {
  query: string;
  location: string;
  category: string;
  type: 'all' | 'destination' | 'homestay' | 'guide' | 'experience';
  maxPrice: number;
  minRating: number;
  availableOnly: boolean;
}

export interface PortalState {
  route: PageRoute;
  selectedId: string | null;
  bookingDraft: BookingDraft | null;
  lastCreatedBooking: { booking: Booking; payment: PaymentRecord } | null;

  user: UserProfile | null;
  authReady: boolean;
  authBusy: boolean;
  authError: string | null;
  firestoreStatus: 'checking' | 'connected' | 'error';
  firestoreMessage: string;

  destinations: Destination[];
  homestays: Homestay[];
  guides: TourGuide[];
  experiences: CulturalExperience[];
  reviews: Review[];

  // Signed-in user state
  myBookings: Booking[];
  myPayments: PaymentRecord[];
  myNotifications: NotificationItem[];
  myWishlist: WishlistItem[];
  myTravelNotes: TravelNote[];

  // Business owner state
  ownerDestinations: Destination[];
  ownerHomestays: Homestay[];
  ownerGuides: TourGuide[];
  ownerExperiences: CulturalExperience[];
  ownerBookings: Booking[];

  // Admin snapshot
  adminData: {
    users: UserProfile[];
    destinations: Destination[];
    homestays: Homestay[];
    guides: TourGuide[];
    experiences: CulturalExperience[];
    bookings: Booking[];
    payments: PaymentRecord[];
    reviews: Review[];
    inquiries: SupportInquiry[];
  } | null;

  recentlyViewedIds: string[];
  searchFilters: SearchFilterState;
  mobileMenuOpen: boolean;
}

const RECENT_KEY = 'sltb_recently_viewed_dests';

function loadRecentlyViewed(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
  } catch {
    return [];
  }
}

export const appState: PortalState = {
  route: 'home',
  selectedId: null,
  bookingDraft: null,
  lastCreatedBooking: null,

  user: null,
  authReady: false,
  authBusy: false,
  authError: null,
  firestoreStatus: 'checking',
  firestoreMessage: 'Checking Cloud Firestore connection...',

  destinations: [...CURATED_DESTINATIONS],
  homestays: [...CURATED_HOMESTAYS],
  guides: [...CURATED_GUIDES],
  experiences: [...CURATED_EXPERIENCES],
  reviews: [],

  myBookings: [],
  myPayments: [],
  myNotifications: [],
  myWishlist: [],
  myTravelNotes: [],

  ownerDestinations: [],
  ownerHomestays: [],
  ownerGuides: [],
  ownerExperiences: [],
  ownerBookings: [],

  adminData: null,

  recentlyViewedIds: loadRecentlyViewed(),
  searchFilters: {
    query: '',
    location: 'all',
    category: 'all',
    type: 'all',
    maxPrice: 500,
    minRating: 0,
    availableOnly: false,
  },
  mobileMenuOpen: false,
};

type Listener = () => void;
const listeners = new Set<Listener>();

export function subscribeStore(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notifyStore() {
  for (const fn of listeners) fn();
}

export function navigate(route: PageRoute, selectedId: string | null = null) {
  appState.route = route;
  appState.selectedId = selectedId;
  appState.mobileMenuOpen = false;
  appState.authError = null;
  if (route === 'destination-detail' && selectedId) {
    recordRecentlyViewed(selectedId);
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
  notifyStore();
}

export function startBookingFlow(draft: BookingDraft) {
  appState.bookingDraft = draft;
  appState.lastCreatedBooking = null;
  navigate('booking');
}

export function recordRecentlyViewed(destId: string) {
  const next = [destId, ...appState.recentlyViewedIds.filter((id) => id !== destId)].slice(0, 6);
  appState.recentlyViewedIds = next;
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function isWishlisted(listingId: string): WishlistItem | undefined {
  return appState.myWishlist.find((w) => w.listingId === listingId);
}

export async function toggleWishlistItem(item: Omit<WishlistItem, 'id' | 'userId'>): Promise<boolean> {
  if (!appState.user) {
    navigate('login');
    return false;
  }
  const existing = isWishlisted(item.listingId);
  if (existing) {
    await removeFromWishlist(existing.id);
    appState.myWishlist = appState.myWishlist.filter((w) => w.id !== existing.id);
    notifyStore();
    return false;
  }
  const id = await addToWishlist({ ...item, userId: appState.user.uid });
  appState.myWishlist = [{ ...item, id, userId: appState.user.uid }, ...appState.myWishlist];
  notifyStore();
  return true;
}

export async function refreshPublicCatalog() {
  const [fsDests, fsHomes, fsGuides, fsExps, fsReviews] = await Promise.all([
    fetchApprovedCollection<Destination>('destinations'),
    fetchApprovedCollection<Homestay>('homestays'),
    fetchApprovedCollection<TourGuide>('guides'),
    fetchApprovedCollection<CulturalExperience>('experiences'),
    fetchAllReviews(),
  ]);

  appState.destinations = [...fsDests, ...CURATED_DESTINATIONS];
  appState.homestays = [...fsHomes, ...CURATED_HOMESTAYS];
  appState.guides = [...fsGuides, ...CURATED_GUIDES];
  appState.experiences = [...fsExps, ...CURATED_EXPERIENCES];
  appState.reviews = fsReviews;
  notifyStore();
}

export async function refreshSignedInUserData() {
  const u = appState.user;
  if (!u) {
    appState.myBookings = [];
    appState.myPayments = [];
    appState.myNotifications = [];
    appState.myWishlist = [];
    appState.myTravelNotes = [];
    appState.ownerDestinations = [];
    appState.ownerHomestays = [];
    appState.ownerGuides = [];
    appState.ownerExperiences = [];
    appState.ownerBookings = [];
    appState.adminData = null;
    notifyStore();
    return;
  }

  const [bookings, payments, notifications, wishlist, notes] = await Promise.all([
    fetchUserBookings(u.uid),
    fetchUserPayments(u.uid),
    fetchUserNotifications(u.uid),
    fetchUserWishlist(u.uid),
    fetchTravelNotes(u.uid),
  ]);

  appState.myBookings = bookings;
  appState.myPayments = payments;
  appState.myNotifications = notifications;
  appState.myWishlist = wishlist;
  appState.myTravelNotes = notes;

  if (u.role === 'owner' || u.isAdmin) {
    const [oDests, oHomes, oGuides, oExps, oBooks] = await Promise.all([
      fetchOwnerCollection<Destination>('destinations', u.uid),
      fetchOwnerCollection<Homestay>('homestays', u.uid),
      fetchOwnerCollection<TourGuide>('guides', u.uid),
      fetchOwnerCollection<CulturalExperience>('experiences', u.uid),
      fetchOwnerBookings(u.uid),
    ]);
    appState.ownerDestinations = oDests;
    appState.ownerHomestays = oHomes;
    appState.ownerGuides = oGuides;
    appState.ownerExperiences = oExps;
    appState.ownerBookings = oBooks;
  }

  if (u.isAdmin) {
    try {
      appState.adminData = await fetchAdminSnapshot();
    } catch {
      appState.adminData = null;
    }
  }

  notifyStore();
}
