export type UserRole = 'tourist' | 'owner' | 'admin';

export type PageRoute =
  | 'home'
  | 'about'
  | 'destinations'
  | 'destination-detail'
  | 'homestays'
  | 'homestay-detail'
  | 'guides'
  | 'guide-detail'
  | 'experiences'
  | 'business-detail'
  | 'search'
  | 'login'
  | 'register'
  | 'tourist-dashboard'
  | 'owner-dashboard'
  | 'admin-dashboard'
  | 'booking'
  | 'my-bookings'
  | 'wishlist'
  | 'contact'
  | 'faq'
  | 'privacy'
  | 'terms'
  | 'ai-studio'
  | 'workspace-hub'
  | 'map-explorer'
  | 'xr-showcase';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  phone?: string;
  role: 'tourist' | 'owner';
  bio?: string;
  location?: string;
  businessName?: string;
  isAdmin?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface Destination {
  id: string;
  ownerId: string;
  name: string;
  region: string;
  category: 'Nature' | 'Heritage' | 'Adventure' | 'Wellness' | 'Culinary' | 'Village';
  description: string;
  bestTimeToVisit: string;
  entryFee: number;
  attractions: string[];
  nearbyRestaurants: string[];
  activities: string[];
  imageUrl: string;
  lat: number;
  lng: number;
  rating: number;
  reviewCount: number;
  featured: boolean;
  seasonalTag: string;
  approvalStatus: ApprovalStatus;
  source?: 'curated' | 'firestore';
}

export interface Homestay {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerContact: string;
  name: string;
  location: string;
  address: string;
  description: string;
  roomType: string;
  facilities: string[];
  pricePerNight: number;
  guestCapacity: number;
  imageUrl: string;
  lat: number;
  lng: number;
  rating: number;
  reviewCount: number;
  available: boolean;
  featured: boolean;
  approvalStatus: ApprovalStatus;
  bookedDates?: string[];
  source?: 'curated' | 'firestore';
}

export interface TourGuide {
  id: string;
  ownerId: string;
  name: string;
  location: string;
  bio: string;
  experienceYears: number;
  languages: string[];
  expertise: string[];
  packages: string[];
  pricePerTour: number;
  available: boolean;
  contactInfo: string;
  imageUrl: string;
  lat: number;
  lng: number;
  rating: number;
  reviewCount: number;
  featured: boolean;
  approvalStatus: ApprovalStatus;
  source?: 'curated' | 'firestore';
}

export type ExperienceCategory =
  | 'Cultural Activity'
  | 'Festival & Event'
  | 'Handicraft Shop'
  | 'Traditional Food'
  | 'Art & Craft'
  | 'Workshop'
  | 'Village Life'
  | 'Performance'
  | 'Local Shopping';

export interface CulturalExperience {
  id: string;
  ownerId: string;
  businessName: string;
  category: ExperienceCategory;
  description: string;
  location: string;
  address: string;
  pricing: number;
  contactInfo: string;
  operatingHours: string;
  imageUrl: string;
  lat: number;
  lng: number;
  rating: number;
  reviewCount: number;
  featured: boolean;
  approvalStatus: ApprovalStatus;
  source?: 'curated' | 'firestore';
}

export interface TourismPackage {
  id: string;
  title: string;
  duration: string;
  region: string;
  price: number;
  originalPrice: number;
  includes: string[];
  imageUrl: string;
  description: string;
  ownerId: string;
}

export type BookingStatus = 'pending' | 'confirmed' | 'cancelled' | 'completed';
export type PaymentMethod = 'test_card' | 'test_upi' | 'pay_at_property';
export type PaymentStatus = 'test_pending' | 'test_recorded' | 'refunded';

export interface Booking {
  id: string;
  referenceNumber: string;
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
  status: BookingStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  specialRequests?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentRecord {
  id: string;
  bookingId: string;
  referenceNumber: string;
  userId: string;
  ownerId: string;
  amount: number;
  currency: string;
  method: PaymentMethod;
  mode: 'test_mode';
  status: PaymentStatus;
  createdAt?: unknown;
}

export interface Review {
  id: string;
  userId: string;
  userName: string;
  bookingId: string;
  listingId: string;
  listingType: 'homestay' | 'guide' | 'experience';
  rating: number;
  comment: string;
  createdAt?: unknown;
}

export interface NotificationItem {
  id: string;
  userId: string;
  type: 'registration' | 'booking' | 'cancellation' | 'status_update' | 'approval';
  title: string;
  message: string;
  read: boolean;
  relatedId?: string;
  createdAt?: unknown;
}

export interface WishlistItem {
  id: string;
  userId: string;
  listingId: string;
  listingType: 'destination' | 'homestay' | 'guide' | 'experience';
  title: string;
  location: string;
  imageUrl: string;
  price?: number;
  createdAt?: unknown;
}

export interface TravelNote {
  id: string;
  userId: string;
  title: string;
  content: string;
  destination?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SupportInquiry {
  id: string;
  userId: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: 'open' | 'resolved';
  createdAt?: unknown;
}
