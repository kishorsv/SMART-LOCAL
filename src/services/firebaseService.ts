import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  signOut,
  onAuthStateChanged,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  type Firestore,
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
} from 'firebase/firestore/lite';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  ApprovalStatus,
  Booking,
  BookingStatus,
  CulturalExperience,
  Destination,
  Homestay,
  NotificationItem,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  Review,
  SupportInquiry,
  TourGuide,
  TravelNote,
  UserProfile,
  WishlistItem,
} from '../types.ts';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export const ADMIN_BOOTSTRAP_EMAIL = 'kishukishorsv123@gmail.com';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/chat.spaces.readonly',
  'https://www.googleapis.com/auth/chat.messages.create',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/contacts.readonly',
];

const configWithDb = firebaseConfig as typeof firebaseConfig & { firestoreDatabaseId?: string };
const DATABASE_ID = configWithDb.firestoreDatabaseId || 'ai-studio-b3456719-55f8-4901-b37a-4cf4c2de0b18';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

function initFirestoreDb(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        ignoreUndefinedProperties: true,
      },
      DATABASE_ID
    );
  } catch {
    return getFirestore(app, DATABASE_ID);
  }
}

export const db = initFirestoreDb();

// In-memory only OAuth token cache for Google Workspace APIs (never persisted to storage)
let workspaceAccessToken: string | null = null;
let workspaceTokenExpiresAt = 0;

export function getWorkspaceAccessToken(): string | null {
  if (!workspaceAccessToken) return null;
  if (Date.now() > workspaceTokenExpiresAt) {
    workspaceAccessToken = null;
    return null;
  }
  return workspaceAccessToken;
}

export function clearWorkspaceAccessToken() {
  workspaceAccessToken = null;
  workspaceTokenExpiresAt = 0;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: auth.currentUser?.uid || null,
      email: auth.currentUser?.email || null,
      emailVerified: auth.currentUser?.emailVerified || false,
      isAnonymous: auth.currentUser?.isAnonymous || false,
      tenantId: auth.currentUser?.tenantId || null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let explicitAuthInFlight = false;
const pendingProfileSyncs = new Map<string, Promise<UserProfile>>();

export function isExplicitAuthInFlight(): boolean {
  return explicitAuthInFlight;
}

export function getFirebaseProjectInfo() {
  return {
    projectId: firebaseConfig.projectId,
    databaseId: DATABASE_ID,
    authDomain: firebaseConfig.authDomain,
  };
}

export function formatAuthErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Authentication failed.');
  if (raw.includes('auth/popup-blocked')) {
    return 'Browser blocked the Google sign-in popup. Please allow popups for this site (or open the app in a new tab) and try again.';
  }
  if (raw.includes('auth/popup-closed-by-user') || raw.includes('auth/cancelled-popup-request')) {
    return 'Google sign-in window was closed before completing. Click Continue with Google to try again.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Domain "${host}" is not authorized in Firebase Auth. Add it under Firebase Console → Authentication → Settings → Authorized domains.`;
  }
  if (raw.includes('auth/operation-not-allowed') || raw.includes('OPERATION_NOT_ALLOWED')) {
    return 'Email/Password sign-up is not enabled in Firebase Authentication yet. Please use "Continue with Google" above, or enable Email/Password under Firebase Console → Authentication → Sign-in method.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Please sign in instead.';
  }
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password') || raw.includes('auth/user-not-found')) {
    return 'Invalid email or password. If you previously signed up with Google, use Sign in with Google.';
  }
  if (raw.includes('auth/network-request-failed')) {
    return 'Network error while reaching Firebase Authentication. Check your internet connection and retry.';
  }
  if (raw.includes('Missing or insufficient permissions') || raw.includes('PERMISSION_DENIED')) {
    return 'Firestore database rules rejected writing your user profile. Check Firebase Firestore rules or sign in with a verified Google account.';
  }
  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string };
      return parsed.error || `Database sync error on ${parsed.path || 'users'}.`;
    } catch {
      return raw;
    }
  }
  return raw;
}

export async function testFirestoreConnection(): Promise<{ connected: boolean; detail: string }> {
  try {
    await getDoc(doc(db, 'test', 'connection'));
    return {
      connected: true,
      detail: `Cloud Firestore ready (${firebaseConfig.projectId} / ${DATABASE_ID})`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('client is offline') || msg.includes('Failed to get document') || msg.includes('network')) {
      console.warn('Firestore connection check warning:', msg);
      return {
        connected: false,
        detail: `Could not reach Cloud Firestore (${msg}).`,
      };
    }
    return {
      connected: true,
      detail: `Cloud Firestore reachable (${firebaseConfig.projectId})`,
    };
  }
}

export function subscribeAuthState(cb: (user: User | null) => void) {
  return onAuthStateChanged(auth, cb);
}

export async function checkIsAdmin(user: User | null): Promise<boolean> {
  if (!user) return false;
  if (user.email?.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

export async function ensureUserProfile(
  user: User,
  preferredRole: 'tourist' | 'owner' = 'tourist',
  extra?: Partial<UserProfile>,
  options?: { forceRoleUpdate?: boolean }
): Promise<UserProfile> {
  const existingInFlight = pendingProfileSyncs.get(user.uid);
  if (existingInFlight && !options?.forceRoleUpdate) {
    return existingInFlight;
  }

  const run = (async (): Promise<UserProfile> => {
    if (existingInFlight) {
      await existingInFlight.catch(() => {});
    }
    const ref = doc(db, 'users', user.uid);
    try {
      const [snap, isAdmin] = await Promise.all([getDoc(ref), checkIsAdmin(user)]);
      if (snap.exists()) {
        const data = snap.data() as UserProfile;
        if (options?.forceRoleUpdate) {
          const patch: Record<string, unknown> = {};
          if (preferredRole && preferredRole !== data.role) patch.role = preferredRole;
          if (extra?.businessName && extra.businessName.trim() && extra.businessName.trim() !== data.businessName) {
            patch.businessName = extra.businessName.trim().slice(0, 140);
          }
          if (extra?.phone && extra.phone.trim() && extra.phone.trim() !== data.phone) {
            patch.phone = extra.phone.trim().slice(0, 40);
          }
          if (extra?.displayName && extra.displayName.trim() && extra.displayName.trim() !== data.displayName) {
            patch.displayName = extra.displayName.trim().slice(0, 120);
          }
          if (Object.keys(patch).length > 0) {
            patch.uid = user.uid;
            patch.updatedAt = serverTimestamp();
            await updateDoc(ref, patch);
            return { ...data, ...patch, uid: user.uid, isAdmin } as UserProfile;
          }
        }
        return { ...data, uid: user.uid, isAdmin };
      }

      const fallbackEmail = (
        user.email ||
        user.providerData?.find((p) => p.email)?.email ||
        `${user.uid}@users.local`
      ).slice(0, 200);
      const safeDisplayName = (
        extra?.displayName?.trim() ||
        user.displayName?.trim() ||
        fallbackEmail.split('@')[0] ||
        'Traveler'
      ).slice(0, 120);

      const profile: UserProfile = {
        uid: user.uid,
        displayName: safeDisplayName,
        email: fallbackEmail,
        role: preferredRole,
        phone: (extra?.phone || '').trim().slice(0, 40),
        location: (extra?.location || '').trim().slice(0, 140),
        bio: (extra?.bio || '').trim().slice(0, 600),
        businessName: (extra?.businessName || '').trim().slice(0, 140),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(ref, profile);
      await createNotification({
        userId: user.uid,
        type: 'registration',
        title: 'Welcome to Smart Local Tourism Business Portal',
        message: `Your ${preferredRole === 'owner' ? 'Business Owner' : 'Tourist'} account is synced with Cloud Firestore.`,
        read: false,
      });
      return { ...profile, isAdmin };
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
    }
  })();

  pendingProfileSyncs.set(user.uid, run);
  try {
    return await run;
  } finally {
    if (pendingProfileSyncs.get(user.uid) === run) {
      pendingProfileSyncs.delete(user.uid);
    }
  }
}

export async function signInWithGoogleWorkspace(
  preferredRole: 'tourist' | 'owner' = 'tourist',
  requestWorkspaceScopes = false,
  extra?: Partial<UserProfile>,
  options?: { forceRoleUpdate?: boolean }
): Promise<{ user: User; profile: UserProfile; hasWorkspaceToken: boolean }> {
  const provider = new GoogleAuthProvider();
  if (requestWorkspaceScopes) {
    for (const scope of WORKSPACE_SCOPES) {
      provider.addScope(scope);
    }
  }
  provider.setCustomParameters({ prompt: 'select_account' });

  explicitAuthInFlight = true;
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (requestWorkspaceScopes && credential?.accessToken) {
      workspaceAccessToken = credential.accessToken;
      workspaceTokenExpiresAt = Date.now() + 50 * 60 * 1000;
    }
    const profile = await ensureUserProfile(result.user, preferredRole, extra, {
      forceRoleUpdate: options?.forceRoleUpdate ?? false,
    });
    return {
      user: result.user,
      profile,
      hasWorkspaceToken: Boolean(workspaceAccessToken),
    };
  } finally {
    explicitAuthInFlight = false;
  }
}

export async function registerWithEmail(params: {
  email: string;
  password: string;
  displayName: string;
  role: 'tourist' | 'owner';
  phone?: string;
  businessName?: string;
}): Promise<{ user: User; profile: UserProfile }> {
  explicitAuthInFlight = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, params.email.trim(), params.password);
    await updateProfile(cred.user, { displayName: params.displayName.trim() });
    const profile = await ensureUserProfile(
      cred.user,
      params.role,
      {
        displayName: params.displayName.trim(),
        phone: params.phone?.trim(),
        businessName: params.businessName?.trim(),
      },
      { forceRoleUpdate: true }
    );
    return { user: cred.user, profile };
  } finally {
    explicitAuthInFlight = false;
  }
}

export async function loginWithEmail(email: string, password: string): Promise<{ user: User; profile: UserProfile }> {
  explicitAuthInFlight = true;
  try {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    const profile = await ensureUserProfile(cred.user, 'tourist');
    return { user: cred.user, profile };
  } finally {
    explicitAuthInFlight = false;
  }
}

export async function resetUserPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function logoutUser(): Promise<void> {
  clearWorkspaceAccessToken();
  await signOut(auth);
}

export async function updateUserProfileData(uid: string, patch: Partial<UserProfile>): Promise<void> {
  const ref = doc(db, 'users', uid);
  try {
    const cleanPatch: Record<string, unknown> = {
      uid,
      updatedAt: serverTimestamp(),
    };
    if (patch.displayName !== undefined) cleanPatch.displayName = patch.displayName.slice(0, 120);
    if (patch.phone !== undefined) cleanPatch.phone = patch.phone.slice(0, 40);
    if (patch.location !== undefined) cleanPatch.location = patch.location.slice(0, 120);
    if (patch.bio !== undefined) cleanPatch.bio = patch.bio.slice(0, 600);
    if (patch.businessName !== undefined) cleanPatch.businessName = patch.businessName.slice(0, 140);
    if (patch.role === 'tourist' || patch.role === 'owner') cleanPatch.role = patch.role;
    await updateDoc(ref, cleanPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

// Public & Owner Listings
export async function fetchApprovedCollection<T>(colName: string): Promise<T[]> {
  try {
    const q = query(collection(db, colName), where('approvalStatus', '==', 'approved'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id, source: 'firestore' } as T));
  } catch (err) {
    console.warn(`Could not load approved ${colName}:`, err);
    return [];
  }
}

export async function fetchOwnerCollection<T>(colName: string, ownerId: string): Promise<T[]> {
  try {
    const q = query(collection(db, colName), where('ownerId', '==', ownerId), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id, source: 'firestore' } as T));
  } catch (err) {
    console.warn(`Could not load owner ${colName}:`, err);
    return [];
  }
}

export async function fetchAllCollectionForAdmin<T>(colName: string): Promise<T[]> {
  try {
    const q = query(collection(db, colName), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id, source: 'firestore' } as T));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

export async function createDestinationListing(
  data: Omit<Destination, 'id' | 'source'>
): Promise<string> {
  try {
    const docRef = await addDoc(collection(db, 'destinations'), {
      ...data,
      name: data.name.slice(0, 140),
      description: data.description.slice(0, 2000),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'destinations');
  }
}

export async function createHomestayListing(data: Omit<Homestay, 'id' | 'source'>): Promise<string> {
  try {
    const docRef = await addDoc(collection(db, 'homestays'), {
      ...data,
      name: data.name.slice(0, 140),
      description: data.description.slice(0, 2000),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'homestays');
  }
}

export async function createGuideListing(data: Omit<TourGuide, 'id' | 'source'>): Promise<string> {
  try {
    const docRef = await addDoc(collection(db, 'guides'), {
      ...data,
      name: data.name.slice(0, 140),
      bio: data.bio.slice(0, 2000),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'guides');
  }
}

export async function createExperienceListing(
  data: Omit<CulturalExperience, 'id' | 'source'>
): Promise<string> {
  try {
    const docRef = await addDoc(collection(db, 'experiences'), {
      ...data,
      businessName: data.businessName.slice(0, 140),
      description: data.description.slice(0, 2000),
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'experiences');
  }
}

export async function updateListingFields(
  colName: 'destinations' | 'homestays' | 'guides' | 'experiences',
  docId: string,
  patch: Record<string, unknown>
): Promise<void> {
  try {
    await updateDoc(doc(db, colName, docId), { ...patch, updatedAt: serverTimestamp() });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${colName}/${docId}`);
  }
}

export async function moderateListing(
  colName: 'destinations' | 'homestays' | 'guides' | 'experiences',
  docId: string,
  approvalStatus: ApprovalStatus,
  ownerId?: string,
  listingTitle?: string
): Promise<void> {
  try {
    await updateDoc(doc(db, colName, docId), { approvalStatus, updatedAt: serverTimestamp() });
    if (ownerId && ownerId !== 'curated-portal') {
      await createNotification({
        userId: ownerId,
        type: 'approval',
        title: `Listing ${approvalStatus === 'approved' ? 'Approved' : 'Updated'}`,
        message: `${listingTitle || 'Your listing'} status is now ${approvalStatus}.`,
        read: false,
        relatedId: docId,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${colName}/${docId}`);
  }
}

export async function deleteListingDoc(
  colName: 'destinations' | 'homestays' | 'guides' | 'experiences',
  docId: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, colName, docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${colName}/${docId}`);
  }
}

// Bookings & Test Mode Payments
export async function createBookingWithTestPayment(params: {
  userId: string;
  userName: string;
  ownerId: string;
  listingId: string;
  listingType: 'homestay' | 'guide' | 'experience' | 'package';
  listingTitle: string;
  checkInDate: string;
  checkOutDate?: string;
  guests: number;
  unitPrice: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  specialRequests?: string;
}): Promise<{ booking: Booking; payment: PaymentRecord }> {
  const referenceNumber = `SLT-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
  const paymentStatus: PaymentStatus =
    params.paymentMethod === 'pay_at_property' ? 'test_pending' : 'test_recorded';
  const initialStatus: BookingStatus = params.paymentMethod === 'pay_at_property' ? 'pending' : 'confirmed';

  try {
    const bookingPayload = {
      referenceNumber,
      userId: params.userId,
      userName: params.userName.slice(0, 120),
      ownerId: params.ownerId,
      listingId: params.listingId,
      listingType: params.listingType,
      listingTitle: params.listingTitle.slice(0, 160),
      checkInDate: params.checkInDate,
      checkOutDate: params.checkOutDate || '',
      guests: params.guests,
      unitPrice: params.unitPrice,
      totalAmount: params.totalAmount,
      status: initialStatus,
      paymentMethod: params.paymentMethod,
      paymentStatus,
      specialRequests: (params.specialRequests || '').slice(0, 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const bookingRef = await addDoc(collection(db, 'bookings'), bookingPayload);

    const paymentPayload = {
      bookingId: bookingRef.id,
      referenceNumber,
      userId: params.userId,
      ownerId: params.ownerId,
      amount: params.totalAmount,
      currency: 'USD',
      method: params.paymentMethod,
      mode: 'test_mode' as const,
      status: paymentStatus,
      createdAt: serverTimestamp(),
    };
    const paymentRef = await addDoc(collection(db, 'payments'), paymentPayload);

    await createNotification({
      userId: params.userId,
      type: 'booking',
      title: `Booking ${initialStatus === 'confirmed' ? 'Confirmed' : 'Requested'} (${referenceNumber})`,
      message: `${params.listingTitle} for ${params.guests} guest(s) starting ${params.checkInDate}. Test Mode payment status: ${paymentStatus}.`,
      read: false,
      relatedId: bookingRef.id,
    });

    if (params.ownerId && params.ownerId !== params.userId && !params.ownerId.startsWith('curated') && !params.ownerId.startsWith('owner-') && !params.ownerId.startsWith('guide-') && !params.ownerId.startsWith('biz-')) {
      await createNotification({
        userId: params.ownerId,
        type: 'booking',
        title: `New Customer Booking (${referenceNumber})`,
        message: `${params.userName} booked ${params.listingTitle} (${params.checkInDate}).`,
        read: false,
        relatedId: bookingRef.id,
      });
    }

    return {
      booking: { ...bookingPayload, id: bookingRef.id },
      payment: { ...paymentPayload, id: paymentRef.id },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'bookings');
  }
}

export async function fetchUserBookings(userId: string): Promise<Booking[]> {
  try {
    const q = query(collection(db, 'bookings'), where('userId', '==', userId), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as Booking))
      .sort((a, b) => (b.referenceNumber || '').localeCompare(a.referenceNumber || ''));
  } catch (err) {
    console.warn('Error fetching user bookings:', err);
    return [];
  }
}

export async function fetchOwnerBookings(ownerId: string): Promise<Booking[]> {
  try {
    const q = query(collection(db, 'bookings'), where('ownerId', '==', ownerId), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as Booking));
  } catch (err) {
    console.warn('Error fetching owner bookings:', err);
    return [];
  }
}

export async function updateBookingStatus(
  bookingId: string,
  status: BookingStatus,
  notifyUserId?: string,
  listingTitle?: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      status,
      updatedAt: serverTimestamp(),
    });
    if (notifyUserId) {
      await createNotification({
        userId: notifyUserId,
        type: status === 'cancelled' ? 'cancellation' : 'status_update',
        title: `Booking ${status.charAt(0).toUpperCase() + status.slice(1)}`,
        message: `Your booking for ${listingTitle || 'your reservation'} is now marked as ${status}.`,
        read: false,
        relatedId: bookingId,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bookings/${bookingId}`);
  }
}

export async function fetchUserPayments(userId: string): Promise<PaymentRecord[]> {
  try {
    const q = query(collection(db, 'payments'), where('userId', '==', userId), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as PaymentRecord));
  } catch {
    return [];
  }
}

// Verified Reviews (Firestore rules require a completed booking for bookingId)
export async function fetchAllReviews(): Promise<Review[]> {
  try {
    const q = query(collection(db, 'reviews'), limit(150));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as Review));
  } catch {
    return [];
  }
}

export async function submitVerifiedReview(params: {
  userId: string;
  userName: string;
  bookingId: string;
  listingId: string;
  listingType: 'homestay' | 'guide' | 'experience';
  rating: number;
  comment: string;
}): Promise<string> {
  try {
    const ref = await addDoc(collection(db, 'reviews'), {
      ...params,
      rating: Math.max(1, Math.min(5, Math.round(params.rating))),
      comment: params.comment.trim().slice(0, 1500),
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'reviews');
  }
}

export async function deleteReviewDoc(reviewId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'reviews', reviewId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `reviews/${reviewId}`);
  }
}

// Notifications
export async function createNotification(data: Omit<NotificationItem, 'id'>): Promise<void> {
  try {
    await addDoc(collection(db, 'notifications'), {
      ...data,
      title: data.title.slice(0, 140),
      message: data.message.slice(0, 600),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Notification creation skipped:', err);
  }
}

export async function fetchUserNotifications(userId: string): Promise<NotificationItem[]> {
  try {
    const q = query(collection(db, 'notifications'), where('userId', '==', userId), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as NotificationItem));
  } catch {
    return [];
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  } catch {
    // Ignore
  }
}

// Wishlists
export async function fetchUserWishlist(userId: string): Promise<WishlistItem[]> {
  try {
    const q = query(collection(db, 'wishlists'), where('userId', '==', userId), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as WishlistItem));
  } catch {
    return [];
  }
}

export async function addToWishlist(item: Omit<WishlistItem, 'id'>): Promise<string> {
  try {
    const ref = await addDoc(collection(db, 'wishlists'), {
      ...item,
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'wishlists');
  }
}

export async function removeFromWishlist(wishId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'wishlists', wishId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `wishlists/${wishId}`);
  }
}

// Travel Notes (Firestore-backed notes + Google Docs/Tasks export)
export async function fetchTravelNotes(userId: string): Promise<TravelNote[]> {
  try {
    const q = query(collection(db, 'travelNotes'), where('userId', '==', userId), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as Record<string, unknown>), id: d.id } as TravelNote));
  } catch {
    return [];
  }
}

export async function saveTravelNote(note: Omit<TravelNote, 'id'>): Promise<string> {
  try {
    const ref = await addDoc(collection(db, 'travelNotes'), {
      userId: note.userId,
      title: note.title.trim().slice(0, 160),
      content: note.content.trim().slice(0, 4000),
      destination: (note.destination || '').slice(0, 120),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'travelNotes');
  }
}

export async function deleteTravelNote(noteId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'travelNotes', noteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `travelNotes/${noteId}`);
  }
}

// Contact & Support Inquiries
export async function createSupportInquiry(params: {
  userId: string;
  name: string;
  email: string;
  subject: string;
  message: string;
}): Promise<string> {
  try {
    const ref = await addDoc(collection(db, 'inquiries'), {
      ...params,
      subject: params.subject.trim().slice(0, 160),
      message: params.message.trim().slice(0, 2000),
      status: 'open',
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'inquiries');
  }
}

export async function resolveInquiry(inquiryId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'inquiries', inquiryId), { status: 'resolved' });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `inquiries/${inquiryId}`);
  }
}

// Admin Overview Bundle
export async function fetchAdminSnapshot() {
  const [users, destinations, homestays, guides, experiences, bookings, payments, reviews, inquiries] =
    await Promise.all([
      fetchAllCollectionForAdmin<UserProfile>('users'),
      fetchAllCollectionForAdmin<Destination>('destinations'),
      fetchAllCollectionForAdmin<Homestay>('homestays'),
      fetchAllCollectionForAdmin<TourGuide>('guides'),
      fetchAllCollectionForAdmin<CulturalExperience>('experiences'),
      fetchAllCollectionForAdmin<Booking>('bookings'),
      fetchAllCollectionForAdmin<PaymentRecord>('payments'),
      fetchAllCollectionForAdmin<Review>('reviews'),
      fetchAllCollectionForAdmin<SupportInquiry>('inquiries'),
    ]);

  // Keep orderBy imported so linter is happy if extended
  void orderBy;
  return { users, destinations, homestays, guides, experiences, bookings, payments, reviews, inquiries };
}
