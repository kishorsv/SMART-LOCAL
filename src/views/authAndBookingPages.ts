import { SPECIAL_OFFERS } from '../data/catalog.ts';
import {
  createBookingWithTestPayment,
  formatAuthErrorMessage,
  loginWithEmail,
  registerWithEmail,
  resetUserPassword,
  signInWithGoogleWorkspace,
  submitVerifiedReview,
  updateBookingStatus,
} from '../services/firebaseService.ts';
import {
  createCalendarTripEvent,
  createTravelItineraryDoc,
  sendGmailMessage,
} from '../services/workspaceService.ts';
import {
  appState,
  navigate,
  notifyStore,
  refreshPublicCatalog,
  refreshSignedInUserData,
  startBookingFlow,
  toggleWishlistItem,
} from '../state/store.ts';
import {
  convertCurrency,
  formatCurrencyCode,
  getPortalDisplayCurrency,
} from '../services/currencyService.ts';
import {
  escapeHtml,
  formatCurrency,
  GOOGLE_LOGO_SVG,
  openConfirmModal,
  renderStars,
  showToast,
  statusColorClass,
} from '../utils/ui.ts';
import {
  bindCurrencyConverterEvents,
  renderPortalCurrencyBar,
} from './currencyConverterWidget.ts';
import { openCurrencyConverterTab } from './smartModules.ts';
import type { PaymentMethod } from '../types.ts';

let authSelectedRole: 'tourist' | 'owner' = 'tourist';
let showForgotForm = false;
let regBusinessDraft = '';
let regPhoneDraft = '';

function renderAuthErrorBanner(): string {
  if (!appState.authError) return '';
  return `
    <div role="alert" class="mt-4 rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-xs text-rose-900 leading-relaxed">
      <strong class="block font-semibold text-rose-950 mb-0.5">Sign-in notice</strong>
      <span>${escapeHtml(appState.authError)}</span>
    </div>
  `;
}

export function renderLoginPage(): string {
  const busy = appState.authBusy;
  return `
    <div class="max-w-md mx-auto px-4 py-14">
      <div class="bg-white rounded-3xl border border-stone-200 p-7 shadow-xs">
        <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Welcome Back</p>
        <h1 class="font-display text-3xl font-semibold text-[#1A241E] mt-1">Sign In to Portal</h1>
        <p class="text-sm text-stone-600 mt-1.5">Access your bookings, wishlists, business dashboard, and saved travel plans in Cloud Firestore.</p>

        ${renderAuthErrorBanner()}

        <div class="mt-6 space-y-3">
          <button id="btn-google-login" type="button" ${busy ? 'disabled' : ''} class="google-signin-btn w-full disabled:opacity-60">
            ${GOOGLE_LOGO_SVG}
            <span>${busy ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>

          <label class="flex items-start gap-2.5 rounded-xl bg-[#F8FAF7] border border-stone-200/80 px-3 py-2.5 text-xs text-stone-600 cursor-pointer">
            <input id="login-workspace-toggle" type="checkbox" class="mt-0.5 accent-[#1E5631]" />
            <span>Also request Google Workspace permissions (Calendar, Docs, Drive &amp; Gmail sync). Leave unchecked if you only need portal &amp; database sign-in.</span>
          </label>
        </div>

        <details class="mt-6 pt-5 border-t border-stone-200 text-sm">
          <summary class="cursor-pointer text-xs font-semibold text-stone-600 hover:text-[#1E5631] select-none">
            Sign in with Email &amp; Password (if enabled in Firebase Console)
          </summary>

          <div class="mt-4">
            ${
              showForgotForm
                ? `
                <form id="forgot-password-form" class="space-y-4">
                  <div>
                    <label class="block text-xs font-semibold text-stone-600 mb-1">Account Email</label>
                    <input name="email" type="email" required placeholder="you@example.com" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
                  </div>
                  <button type="submit" ${busy ? 'disabled' : ''} class="w-full py-2.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold text-sm disabled:opacity-60">
                    Send Password Reset Email
                  </button>
                  <button type="button" id="toggle-forgot-btn" class="w-full text-xs font-semibold text-stone-600 hover:underline">
                    Back to Email Login
                  </button>
                </form>
                `
                : `
                <form id="email-login-form" class="space-y-4">
                  <div>
                    <label class="block text-xs font-semibold text-stone-600 mb-1">Email Address</label>
                    <input name="email" type="email" required placeholder="traveler@example.com" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
                  </div>
                  <div>
                    <label class="block text-xs font-semibold text-stone-600 mb-1">Password</label>
                    <input name="password" type="password" required minlength="6" placeholder="••••••••" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
                  </div>
                  <div class="flex justify-end">
                    <button type="button" id="toggle-forgot-btn" class="text-xs font-semibold text-[#1E5631] hover:underline">
                      Forgot password?
                    </button>
                  </div>
                  <button type="submit" ${busy ? 'disabled' : ''} class="w-full py-2.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold text-sm disabled:opacity-60">
                    Sign In with Email
                  </button>
                </form>
                `
            }
          </div>
        </details>

        <p class="mt-6 text-center text-xs text-stone-600">
          New to Smart Local Tourism Portal?
          <button data-nav="register" class="font-semibold text-[#1E5631] hover:underline ml-1">Create an account</button>
        </p>
      </div>
    </div>
  `;
}

export function renderRegisterPage(): string {
  const busy = appState.authBusy;
  return `
    <div class="max-w-lg mx-auto px-4 py-14">
      <div class="bg-white rounded-3xl border border-stone-200 p-7 shadow-xs">
        <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Join the Community</p>
        <h1 class="font-display text-3xl font-semibold text-[#1A241E] mt-1">Create Your Account</h1>
        <p class="text-sm text-stone-600 mt-1.5">Choose your account type and sign up with Google. Your profile is created directly in Cloud Firestore.</p>

        <!-- Role Selector -->
        <div class="mt-5 grid grid-cols-2 gap-3">
          <button type="button" data-pick-role="tourist" class="p-3.5 rounded-2xl border text-left transition-colors ${
            authSelectedRole === 'tourist'
              ? 'border-[#1E5631] bg-[#1E5631]/8 text-[#143D22]'
              : 'border-stone-200 hover:bg-stone-50'
          }">
            <div class="font-semibold text-sm">Tourist / Traveler</div>
            <div class="text-xs text-stone-500 mt-0.5">Book stays, guides &amp; cultural workshops</div>
          </button>
          <button type="button" data-pick-role="owner" class="p-3.5 rounded-2xl border text-left transition-colors ${
            authSelectedRole === 'owner'
              ? 'border-[#1E5631] bg-[#1E5631]/8 text-[#143D22]'
              : 'border-stone-200 hover:bg-stone-50'
          }">
            <div class="font-semibold text-sm">Business Owner</div>
            <div class="text-xs text-stone-500 mt-0.5">List homestays, tours &amp; manage bookings</div>
          </button>
        </div>

        <div class="mt-4 space-y-3">
          ${
            authSelectedRole === 'owner'
              ? `<div>
                  <label class="block text-xs font-semibold text-stone-600 mb-1">Business / Homestay Name (optional)</label>
                  <input id="reg-business-name" value="${escapeHtml(regBusinessDraft)}" placeholder="Cedar Ridge Homestay" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
                </div>`
              : ''
          }
          <div>
            <label class="block text-xs font-semibold text-stone-600 mb-1">Phone Number (optional)</label>
            <input id="reg-phone" value="${escapeHtml(regPhoneDraft)}" placeholder="+91 98450 00000" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
          </div>
        </div>

        ${renderAuthErrorBanner()}

        <div class="mt-5 space-y-3">
          <button id="btn-google-register" type="button" ${busy ? 'disabled' : ''} class="google-signin-btn w-full disabled:opacity-60">
            ${GOOGLE_LOGO_SVG}
            <span>${busy ? 'Creating account...' : `Continue with Google as ${authSelectedRole === 'owner' ? 'Business Owner' : 'Tourist'}`}</span>
          </button>

          <label class="flex items-start gap-2.5 rounded-xl bg-[#F8FAF7] border border-stone-200/80 px-3 py-2.5 text-xs text-stone-600 cursor-pointer">
            <input id="reg-workspace-toggle" type="checkbox" class="mt-0.5 accent-[#1E5631]" />
            <span>Also authorize Google Workspace sync (Calendar, Docs, Drive &amp; Gmail). Optional — leave unchecked for quick portal registration.</span>
          </label>
        </div>

        <details class="mt-6 pt-5 border-t border-stone-200 text-sm">
          <summary class="cursor-pointer text-xs font-semibold text-stone-600 hover:text-[#1E5631] select-none">
            Optional: Register with Email &amp; Password (requires Email/Password enabled in Firebase Auth)
          </summary>

          <form id="email-register-form" class="mt-4 space-y-3.5">
            <div>
              <label class="block text-xs font-semibold text-stone-600 mb-1">Full Name</label>
              <input name="displayName" required placeholder="Priya Nair" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
            </div>
            ${
              authSelectedRole === 'owner'
                ? `<div>
                    <label class="block text-xs font-semibold text-stone-600 mb-1">Business / Homestay Name</label>
                    <input name="businessName" required placeholder="Cedar Ridge Homestay" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
                  </div>`
                : ''
            }
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-semibold text-stone-600 mb-1">Email</label>
                <input name="email" type="email" required placeholder="you@example.com" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-stone-600 mb-1">Phone (optional)</label>
                <input name="phone" placeholder="+91 98450 00000" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
              </div>
            </div>
            <div>
              <label class="block text-xs font-semibold text-stone-600 mb-1">Password (min 6 chars)</label>
              <input name="password" type="password" required minlength="6" placeholder="Create a strong password" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm" />
            </div>
            <button type="submit" ${busy ? 'disabled' : ''} class="w-full py-2.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold text-sm disabled:opacity-60">
              Create ${authSelectedRole === 'owner' ? 'Business Owner' : 'Tourist'} Account
            </button>
          </form>
        </details>

        <p class="mt-5 text-center text-xs text-stone-600">
          Already registered?
          <button data-nav="login" class="font-semibold text-[#1E5631] hover:underline ml-1">Sign in</button>
        </p>
      </div>
    </div>
  `;
}

export function renderBookingPage(): string {
  const confirmed = appState.lastCreatedBooking;
  if (confirmed) {
    const { booking, payment } = confirmed;
    return `
      <div class="max-w-3xl mx-auto px-4 py-12">
        <div class="bg-white rounded-3xl border border-emerald-200 p-7 sm:p-9 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-widest text-[#1E5631]">Booking Confirmation &amp; Test Receipt</div>
          <h1 class="font-display text-3xl font-semibold mt-1 text-[#1A241E]">Your Reservation is Recorded</h1>
          <p class="text-sm text-stone-600 mt-2">
            Reference <strong class="font-mono text-[#1E5631]">${escapeHtml(booking.referenceNumber)}</strong> has been saved to Firestore.
          </p>

          <div class="mt-5 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-900">
            <strong>Test Mode Payment Receipt:</strong> No real credit card or bank account was charged. Payment status is recorded as <code class="font-mono">${escapeHtml(payment.status)}</code> for demonstration and reservation tracking.
          </div>

          <div class="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#F8FAF7] rounded-2xl p-5 border border-stone-200 text-sm">
            <div><span class="text-stone-500 text-xs block">Service</span><strong>${escapeHtml(booking.listingTitle)}</strong></div>
            <div><span class="text-stone-500 text-xs block">Booking Status</span><span class="inline-block px-2 py-0.5 rounded border text-xs font-semibold ${statusColorClass(booking.status)}">${escapeHtml(booking.status)}</span></div>
            <div><span class="text-stone-500 text-xs block">Check-in / Date</span><strong class="font-mono">${escapeHtml(booking.checkInDate)}</strong></div>
            ${booking.checkOutDate ? `<div><span class="text-stone-500 text-xs block">Check-out</span><strong class="font-mono">${escapeHtml(booking.checkOutDate)}</strong></div>` : ''}
            <div><span class="text-stone-500 text-xs block">Guests</span><strong>${booking.guests}</strong></div>
            <div><span class="text-stone-500 text-xs block">Total Amount (Test Mode)</span><strong class="font-mono text-lg text-[#1E5631]">${formatCurrency(booking.totalAmount)}</strong></div>
          </div>

          <div class="mt-6 flex flex-wrap gap-2.5">
            <button id="receipt-sync-cal" class="px-4 py-2.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-xs font-semibold">
              Add to Google Calendar
            </button>
            <button id="receipt-sync-doc" class="px-4 py-2.5 rounded-xl border border-stone-300 hover:bg-stone-50 text-xs font-semibold">
              Export Itinerary to Google Docs
            </button>
            <button id="receipt-sync-gmail" class="px-4 py-2.5 rounded-xl border border-stone-300 hover:bg-stone-50 text-xs font-semibold">
              Email Receipt via Gmail
            </button>
            <button data-nav="my-bookings" class="px-4 py-2.5 rounded-xl bg-[#D97736] hover:bg-[#c36629] text-white text-xs font-semibold">
              View My Bookings
            </button>
          </div>
        </div>
      </div>
    `;
  }

  const draft = appState.bookingDraft;
  if (!draft) {
    return `
      <div class="max-w-2xl mx-auto px-4 py-16 text-center">
        <h1 class="font-display text-3xl font-semibold">Select a Homestay, Guide, or Experience</h1>
        <p class="text-sm text-stone-600 mt-2">Choose any listing first to calculate dates, guests, and test-mode checkout.</p>
        <div class="mt-6 flex justify-center gap-3">
          <button data-nav="homestays" class="px-5 py-2.5 rounded-xl bg-[#1E5631] text-white text-sm font-semibold">Browse Homestays</button>
          <button data-nav="guides" class="px-5 py-2.5 rounded-xl border border-stone-300 text-sm font-semibold">Browse Guides</button>
        </div>
      </div>
    `;
  }

  const defaultIn =
    draft.defaultCheckIn || new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const defaultOut =
    draft.defaultCheckOut ||
    new Date(new Date(defaultIn).getTime() + 2 * 86400000).toISOString().slice(0, 10);
  const todayMin = new Date().toISOString().slice(0, 10);
  const defaultGuests = Math.max(1, Math.min(draft.maxGuests || 10, draft.defaultGuests || 2));
  const defaultPromo = draft.defaultPromo || '';
  const isHomestay = draft.listingType === 'homestay';

  return `
    <div class="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <h1 class="font-display text-3xl sm:text-4xl font-semibold text-[#1A241E]">Complete Your Reservation</h1>
      <p class="text-sm text-stone-600 mt-1">Review dates, guest count, and confirm via Test Mode checkout.</p>

      ${renderPortalCurrencyBar('Reservation Checkout')}

      ${
        draft.viaQr
          ? `<div class="mt-5 bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-[#143D22]">
              <div>
                <div class="font-semibold">Instant Booking QR Activated</div>
                <div class="text-xs text-stone-600 mt-0.5">
                  ${escapeHtml(
                    draft.qrNote ||
                      'Your eco-homestay or local guide reservation details were pre-filled from this QR code.'
                  )}
                </div>
              </div>
              ${
                defaultPromo
                  ? `<span class="text-xs font-mono font-semibold text-[#D97736]">Promo: ${escapeHtml(defaultPromo)}</span>`
                  : ''
              }
            </div>`
          : ''
      }

      ${
        !appState.user
          ? `<div class="mt-5 bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-950">
              <span>Sign in to save your booking to Firestore and receive a confirmation reference number.</span>
              <button data-nav="login" class="px-4 py-2 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Sign In Now</button>
            </div>`
          : ''
      }

      <div class="mt-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        <form id="booking-checkout-form" class="lg:col-span-2 bg-white rounded-3xl border border-stone-200 p-6 sm:p-7 space-y-5">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label class="block text-xs font-semibold text-stone-600 mb-1">${isHomestay ? 'Check-in Date' : 'Preferred Date'}</label>
              <input id="bk-checkin" name="checkInDate" type="date" required value="${escapeHtml(defaultIn)}" min="${todayMin}" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm font-mono" />
            </div>
            ${
              isHomestay
                ? `<div>
                    <label class="block text-xs font-semibold text-stone-600 mb-1">Check-out Date</label>
                    <input id="bk-checkout" name="checkOutDate" type="date" required value="${escapeHtml(defaultOut)}" min="${todayMin}" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm font-mono" />
                  </div>`
                : `<div>
                    <label class="block text-xs font-semibold text-stone-600 mb-1">Promo Code (Optional)</label>
                    <input id="bk-promo" name="promo" value="${escapeHtml(defaultPromo)}" placeholder="GREENSTAY15 or CULTUREBUNDLE" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm uppercase font-mono" />
                  </div>`
            }
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label class="block text-xs font-semibold text-stone-600 mb-1">Number of Guests (max ${draft.maxGuests || 10})</label>
              <input id="bk-guests" name="guests" type="number" min="1" max="${draft.maxGuests || 10}" value="${defaultGuests}" required class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm font-mono" />
            </div>
            ${
              isHomestay
                ? `<div>
                    <label class="block text-xs font-semibold text-stone-600 mb-1">Promo Code (Optional)</label>
                    <input id="bk-promo" name="promo" value="${escapeHtml(defaultPromo)}" placeholder="GREENSTAY15" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm uppercase font-mono" />
                  </div>`
                : ''
            }
          </div>

          <div>
            <label class="block text-xs font-semibold text-stone-600 mb-1">Special Requests / Dietary Notes</label>
            <textarea name="specialRequests" rows="2" placeholder="Early arrival, vegetarian meals, local pickup request..." class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 text-sm"></textarea>
          </div>

          <!-- Test Mode Payment Section -->
          <div class="pt-4 border-t border-stone-200">
            <div class="flex items-center justify-between">
              <h2 class="font-display text-lg font-semibold">Payment Method (Test Mode)</h2>
              <span class="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">TEST MODE ONLY</span>
            </div>
            <p class="text-xs text-stone-500 mt-1">
              No real financial transaction is processed. Selecting a test method generates an instant test booking receipt and reference number.
            </p>
            <div class="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <label class="border border-stone-200 rounded-xl p-3 flex items-center gap-2 cursor-pointer hover:border-[#1E5631]">
                <input type="radio" name="paymentMethod" value="test_card" checked class="accent-[#1E5631]" />
                <span><strong>Test Card</strong> (Demo)</span>
              </label>
              <label class="border border-stone-200 rounded-xl p-3 flex items-center gap-2 cursor-pointer hover:border-[#1E5631]">
                <input type="radio" name="paymentMethod" value="test_upi" class="accent-[#1E5631]" />
                <span><strong>Test UPI / Wallet</strong></span>
              </label>
              <label class="border border-stone-200 rounded-xl p-3 flex items-center gap-2 cursor-pointer hover:border-[#1E5631]">
                <input type="radio" name="paymentMethod" value="pay_at_property" class="accent-[#1E5631]" />
                <span><strong>Pay Local Host</strong></span>
              </label>
            </div>
          </div>

          <button type="submit" class="w-full py-3.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold text-sm shadow-xs">
            Confirm Test Booking &amp; Generate Receipt
          </button>
        </form>

        <!-- Summary Card -->
        <aside class="bg-white rounded-3xl border border-stone-200 p-6 h-fit">
          <img src="${draft.imageUrl}" alt="${escapeHtml(draft.listingTitle)}" class="w-full aspect-[4/3] rounded-2xl object-cover" />
          <div class="mt-4 text-xs uppercase tracking-wider text-[#6B4F3B] font-semibold">${escapeHtml(draft.listingType)} • ${escapeHtml(draft.location)}</div>
          <h3 class="font-display text-xl font-semibold mt-1">${escapeHtml(draft.listingTitle)}</h3>
          <div id="bk-price-summary" class="mt-5 pt-4 border-t border-stone-200 space-y-2 text-sm">
            <div class="flex justify-between"><span class="text-stone-500">Base Rate</span><span class="font-mono tabular-nums">${formatCurrency(draft.unitPrice)}</span></div>
            <div class="flex justify-between font-semibold text-base pt-2 border-t border-stone-100"><span>Estimated Total</span><span id="bk-total-display" class="font-mono tabular-nums text-[#1E5631]">${formatCurrency(draft.unitPrice * 2)}</span></div>
            <div id="bk-inr-equiv" class="text-xs font-mono tabular-nums text-stone-500 text-right"></div>
          </div>
        </aside>
      </div>
    </div>
  `;
}

export function renderMyBookingsPage(): string {
  if (!appState.user) {
    return `
      <div class="max-w-xl mx-auto px-4 py-16 text-center">
        <h1 class="font-display text-3xl font-semibold">Sign In to View Your Bookings</h1>
        <p class="text-sm text-stone-600 mt-2">Track booking confirmations, cancellations, test-mode receipts, and submit verified reviews.</p>
        <button data-nav="login" class="mt-6 px-6 py-3 rounded-xl bg-[#1E5631] text-white text-sm font-semibold">Sign In</button>
      </div>
    `;
  }

  return `
    <div class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Reservation History</p>
          <h1 class="font-display text-4xl font-semibold mt-1">My Bookings &amp; Receipts</h1>
        </div>
        <button data-nav="homestays" class="px-4 py-2.5 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Book Another Experience</button>
      </div>

      ${
        appState.myBookings.length === 0
          ? `<div class="mt-8 bg-white rounded-2xl border border-stone-200 p-10 text-center text-stone-600">
              You have no bookings yet. Explore local homestays, certified guides, or cultural workshops to make your first reservation.
            </div>`
          : `<div class="mt-8 space-y-5">
              ${appState.myBookings
                .map((b) => {
                  const alreadyReviewed = appState.reviews.some((r) => r.bookingId === b.id);
                  const canReview = b.status === 'completed' && !alreadyReviewed && b.listingType !== 'package';
                  return `
                  <article class="bg-white rounded-2xl border border-stone-200 p-6">
                    <div class="flex flex-wrap items-start justify-between gap-4">
                      <div>
                        <div class="flex items-center gap-2">
                          <span class="font-mono text-xs font-semibold text-stone-500">${escapeHtml(b.referenceNumber)}</span>
                          <span class="px-2 py-0.5 rounded border text-xs font-semibold ${statusColorClass(b.status)}">${escapeHtml(b.status)}</span>
                          <span class="px-2 py-0.5 rounded border text-xs font-mono ${statusColorClass(b.paymentStatus)}">${escapeHtml(b.paymentStatus)}</span>
                        </div>
                        <h2 class="font-display text-xl font-semibold mt-1.5">${escapeHtml(b.listingTitle)}</h2>
                        <div class="text-xs text-stone-600 mt-1">
                          Date: <strong class="font-mono">${escapeHtml(b.checkInDate)}</strong>
                          ${b.checkOutDate ? ` to <strong class="font-mono">${escapeHtml(b.checkOutDate)}</strong>` : ''}
                          • Guests: <strong>${b.guests}</strong> • Method: <span class="font-mono">${escapeHtml(b.paymentMethod)}</span>
                        </div>
                      </div>
                      <div class="text-right">
                        <div class="font-mono text-xl font-semibold text-[#1E5631]">${formatCurrency(b.totalAmount)}</div>
                        <div class="text-[11px] text-stone-400">Test Mode Total</div>
                      </div>
                    </div>

                    <div class="mt-4 pt-4 border-t border-stone-100 flex flex-wrap items-center gap-2">
                      ${
                        b.status === 'pending' || b.status === 'confirmed'
                          ? `<button data-mark-complete="${escapeHtml(b.id)}" class="px-3.5 py-2 rounded-xl bg-[#1E5631] text-white text-xs font-semibold hover:bg-[#143D22]">
                              Mark Trip Completed
                            </button>
                            <button data-cancel-booking="${escapeHtml(b.id)}" class="px-3.5 py-2 rounded-xl border border-rose-300 text-rose-700 text-xs font-semibold hover:bg-rose-50">
                              Cancel Booking
                            </button>`
                          : ''
                      }
                      <button data-booking-cal="${escapeHtml(b.id)}" class="px-3.5 py-2 rounded-xl border border-stone-300 text-xs font-semibold hover:bg-stone-50">
                        Sync to Google Calendar
                      </button>
                    </div>

                    ${
                      canReview
                        ? `
                        <form data-review-form="${escapeHtml(b.id)}" data-listing-id="${escapeHtml(b.listingId)}" data-listing-type="${escapeHtml(b.listingType)}" class="mt-4 bg-[#F8FAF7] rounded-2xl p-4 border border-emerald-200 space-y-3">
                          <div class="text-xs font-semibold text-[#1E5631]">Leave a Verified Review (Unlocked by Completed Booking)</div>
                          <div class="flex flex-col sm:flex-row gap-3">
                            <select name="rating" class="px-3 py-2 rounded-xl border border-stone-300 bg-white text-xs font-semibold">
                              <option value="5">5 Stars — Exceptional</option>
                              <option value="4">4 Stars — Great</option>
                              <option value="3">3 Stars — Good</option>
                              <option value="2">2 Stars — Fair</option>
                              <option value="1">1 Star — Needs Improvement</option>
                            </select>
                            <input name="comment" required minlength="5" placeholder="Share your experience with future travelers..." class="flex-1 px-3 py-2 rounded-xl border border-stone-300 bg-white text-xs" />
                            <button type="submit" class="px-4 py-2 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Submit Review</button>
                          </div>
                        </form>
                        `
                        : alreadyReviewed
                          ? `<div class="mt-3 text-xs text-[#1E5631] font-medium">✓ Verified review submitted for this stay.</div>`
                          : ''
                    }
                  </article>
                `;
                })
                .join('')}
            </div>`
      }
    </div>
  `;
}

export function renderWishlistPage(): string {
  if (!appState.user) {
    return `
      <div class="max-w-xl mx-auto px-4 py-16 text-center">
        <h1 class="font-display text-3xl font-semibold">Your Saved Travel Wishlist</h1>
        <p class="text-sm text-stone-600 mt-2">Sign in to bookmark destinations, eco-homestays, tour guides, and workshops across devices.</p>
        <button data-nav="login" class="mt-6 px-6 py-3 rounded-xl bg-[#1E5631] text-white text-sm font-semibold">Sign In</button>
      </div>
    `;
  }

  return `
    <div class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Saved Places</p>
      <h1 class="font-display text-4xl font-semibold mt-1">My Wishlist (${appState.myWishlist.length})</h1>

      ${
        appState.myWishlist.length === 0
          ? `<div class="mt-8 bg-white rounded-2xl border border-stone-200 p-10 text-center text-stone-500">
              No saved items yet. Tap "Save to Wishlist" on any destination, homestay, guide, or cultural business.
            </div>`
          : `<div class="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              ${appState.myWishlist
                .map(
                  (w) => `
                  <article class="bg-white rounded-2xl border border-stone-200 overflow-hidden flex flex-col">
                    <img src="${w.imageUrl}" alt="${escapeHtml(w.title)}" class="w-full aspect-[4/3] object-cover" />
                    <div class="p-5 flex-1 flex flex-col">
                      <span class="text-xs uppercase font-semibold text-[#6B4F3B]">${escapeHtml(w.listingType)} • ${escapeHtml(w.location)}</span>
                      <h2 class="font-display text-lg font-semibold mt-1">${escapeHtml(w.title)}</h2>
                      <div class="mt-4 pt-3 border-t border-stone-100 flex items-center justify-between">
                        <span class="font-mono text-sm font-semibold">${w.price ? formatCurrency(w.price) : 'Saved'}</span>
                        <div class="flex gap-2">
                          <button data-wish-open="${escapeHtml(w.listingType)}:${escapeHtml(w.listingId)}" class="px-3 py-1.5 rounded-lg bg-[#1E5631] text-white text-xs font-semibold">Open</button>
                          <button data-wish-remove="${escapeHtml(w.listingId)}" class="px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold text-stone-600">Remove</button>
                        </div>
                      </div>
                    </div>
                  </article>
                `
                )
                .join('')}
            </div>`
      }
    </div>
  `;
}

export function bindAuthAndBookingEvents(root: HTMLElement) {
  // Role selector & draft inputs on Register
  root.querySelector('#reg-business-name')?.addEventListener('input', (e) => {
    regBusinessDraft = (e.target as HTMLInputElement).value;
  });
  root.querySelector('#reg-phone')?.addEventListener('input', (e) => {
    regPhoneDraft = (e.target as HTMLInputElement).value;
  });

  root.querySelectorAll('[data-pick-role]').forEach((el) => {
    el.addEventListener('click', () => {
      authSelectedRole = el.getAttribute('data-pick-role') === 'owner' ? 'owner' : 'tourist';
      appState.authError = null;
      notifyStore();
    });
  });

  // Google Sign-In / Register (standard reliable Firebase Google Auth by default; optional Workspace scopes)
  const doGoogleAuth = async (role: 'tourist' | 'owner', isRegisterFlow: boolean) => {
    if (appState.authBusy) return;
    const wsCheckbox = root.querySelector(
      isRegisterFlow ? '#reg-workspace-toggle' : '#login-workspace-toggle'
    ) as HTMLInputElement | null;
    const requestWorkspaceScopes = Boolean(wsCheckbox?.checked);

    const extra = isRegisterFlow
      ? {
          businessName: regBusinessDraft.trim() || undefined,
          phone: regPhoneDraft.trim() || undefined,
        }
      : undefined;

    appState.authBusy = true;
    appState.authError = null;
    notifyStore();

    try {
      const res = await signInWithGoogleWorkspace(role, requestWorkspaceScopes, extra, {
        forceRoleUpdate: isRegisterFlow,
      });
      appState.user = res.profile;
      appState.authBusy = false;
      appState.authError = null;
      await refreshSignedInUserData();
      showToast(
        `Signed in as ${res.profile.displayName}${res.hasWorkspaceToken ? ' (Google Workspace connected)' : ''}`,
        'success'
      );
      navigate(res.profile.isAdmin ? 'admin-dashboard' : res.profile.role === 'owner' ? 'owner-dashboard' : 'tourist-dashboard');
    } catch (err) {
      const friendly = formatAuthErrorMessage(err);
      appState.authBusy = false;
      appState.authError = requestWorkspaceScopes
        ? `${friendly} Tip: Try unchecking "Also authorize Google Workspace sync" to sign in directly.`
        : friendly;
      notifyStore();
      showToast(friendly, 'error');
    }
  };

  root.querySelector('#btn-google-login')?.addEventListener('click', () => doGoogleAuth('tourist', false));
  root.querySelector('#btn-google-register')?.addEventListener('click', () => doGoogleAuth(authSelectedRole, true));

  root.querySelector('#toggle-forgot-btn')?.addEventListener('click', () => {
    showForgotForm = !showForgotForm;
    appState.authError = null;
    notifyStore();
  });

  const loginForm = root.querySelector('#email-login-form') as HTMLFormElement | null;
  loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (appState.authBusy) return;
    const fd = new FormData(loginForm);
    appState.authBusy = true;
    appState.authError = null;
    notifyStore();
    try {
      const res = await loginWithEmail(String(fd.get('email') || ''), String(fd.get('password') || ''));
      appState.user = res.profile;
      appState.authBusy = false;
      appState.authError = null;
      await refreshSignedInUserData();
      showToast(`Welcome back, ${res.profile.displayName}!`, 'success');
      navigate(res.profile.isAdmin ? 'admin-dashboard' : res.profile.role === 'owner' ? 'owner-dashboard' : 'tourist-dashboard');
    } catch (err) {
      const friendly = formatAuthErrorMessage(err);
      appState.authBusy = false;
      appState.authError = friendly;
      notifyStore();
      showToast(friendly, 'error');
    }
  });

  const forgotForm = root.querySelector('#forgot-password-form') as HTMLFormElement | null;
  forgotForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(forgotForm);
    try {
      await resetUserPassword(String(fd.get('email') || ''));
      showToast('Password reset link sent to your email address.', 'success');
      showForgotForm = false;
      appState.authError = null;
      notifyStore();
    } catch (err) {
      const friendly = formatAuthErrorMessage(err);
      appState.authError = friendly;
      notifyStore();
      showToast(friendly, 'error');
    }
  });

  const regForm = root.querySelector('#email-register-form') as HTMLFormElement | null;
  regForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (appState.authBusy) return;
    const fd = new FormData(regForm);
    appState.authBusy = true;
    appState.authError = null;
    notifyStore();
    try {
      const res = await registerWithEmail({
        email: String(fd.get('email') || ''),
        password: String(fd.get('password') || ''),
        displayName: String(fd.get('displayName') || ''),
        role: authSelectedRole,
        phone: String(fd.get('phone') || ''),
        businessName: String(fd.get('businessName') || ''),
      });
      appState.user = res.profile;
      appState.authBusy = false;
      appState.authError = null;
      await refreshSignedInUserData();
      showToast(`Account created! Welcome, ${res.profile.displayName}.`, 'success');
      navigate(authSelectedRole === 'owner' ? 'owner-dashboard' : 'tourist-dashboard');
    } catch (err) {
      const friendly = formatAuthErrorMessage(err);
      appState.authBusy = false;
      appState.authError = friendly;
      notifyStore();
      showToast(friendly, 'error');
    }
  });

  bindCurrencyConverterEvents(root, () => openCurrencyConverterTab());

  // Live Booking Cost Calculation + Submission
  const checkoutForm = root.querySelector('#booking-checkout-form') as HTMLFormElement | null;
  const draft = appState.bookingDraft;
  if (checkoutForm && draft) {
    const computeTotal = () => {
      const checkIn = (root.querySelector('#bk-checkin') as HTMLInputElement | null)?.value || '';
      const checkOut = (root.querySelector('#bk-checkout') as HTMLInputElement | null)?.value || '';
      const guests = Math.max(1, Number((root.querySelector('#bk-guests') as HTMLInputElement | null)?.value || 1));
      const promo = ((root.querySelector('#bk-promo') as HTMLInputElement | null)?.value || '').trim().toUpperCase();

      let units = guests;
      if (draft.listingType === 'homestay' && checkIn && checkOut) {
        const diff = Math.round((new Date(checkOut).getTime() - new Date(checkIn).getTime()) / 86400000);
        units = Math.max(1, diff);
      }
      let subtotal = draft.unitPrice * units;
      const offer = SPECIAL_OFFERS.find((o) => o.code === promo);
      if (offer) {
        subtotal = Math.round(subtotal * (1 - offer.discountPercent / 100));
      }
      const totalEl = root.querySelector('#bk-total-display');
      if (totalEl) totalEl.textContent = formatCurrency(subtotal);
      const equivEl = root.querySelector('#bk-inr-equiv');
      if (equivEl) {
        const activeCode = getPortalDisplayCurrency();
        const altCode = activeCode === 'INR' ? 'USD' : 'INR';
        const altAmt = convertCurrency(subtotal, 'USD', altCode);
        equivEl.textContent = `Local reference: ≈ ${formatCurrencyCode(altAmt, altCode)}`;
      }
      return { checkIn, checkOut, guests, totalAmount: subtotal };
    };

    ['#bk-checkin', '#bk-checkout', '#bk-guests', '#bk-promo'].forEach((sel) => {
      root.querySelector(sel)?.addEventListener('input', computeTotal);
      root.querySelector(sel)?.addEventListener('change', computeTotal);
    });
    computeTotal();

    checkoutForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!appState.user) {
        showToast('Please sign in first to confirm your booking.', 'info');
        navigate('login');
        return;
      }
      const fd = new FormData(checkoutForm);
      const { checkIn, checkOut, guests, totalAmount } = computeTotal();
      const paymentMethod = (String(fd.get('paymentMethod') || 'test_card') as PaymentMethod);

      try {
        const created = await createBookingWithTestPayment({
          userId: appState.user.uid,
          userName: appState.user.displayName,
          ownerId: draft.ownerId,
          listingId: draft.listingId,
          listingType: draft.listingType,
          listingTitle: draft.listingTitle,
          checkInDate: checkIn,
          checkOutDate: checkOut || undefined,
          guests,
          unitPrice: draft.unitPrice,
          totalAmount,
          paymentMethod,
          specialRequests: String(fd.get('specialRequests') || ''),
        });
        appState.lastCreatedBooking = created;
        await refreshSignedInUserData();
        showToast(`Booking ${created.booking.referenceNumber} confirmed in Test Mode!`, 'success');
        notifyStore();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Booking failed.', 'error');
      }
    });
  }

  // Receipt Google Workspace actions (each gated behind explicit confirmation dialog!)
  const confirmed = appState.lastCreatedBooking;
  if (confirmed) {
    root.querySelector('#receipt-sync-cal')?.addEventListener('click', async () => {
      const ok = await openConfirmModal({
        title: 'Add Booking to Google Calendar?',
        description: `Create a calendar event for "${confirmed.booking.listingTitle}" starting ${confirmed.booking.checkInDate} in your primary Google Calendar.`,
        confirmLabel: 'Create Calendar Event',
      });
      if (!ok) return;
      try {
        await createCalendarTripEvent({
          summary: `Trip: ${confirmed.booking.listingTitle} (${confirmed.booking.referenceNumber})`,
          location: appState.bookingDraft?.location || 'Local Tourism Destination',
          description: `Ref: ${confirmed.booking.referenceNumber}\nGuests: ${confirmed.booking.guests}\nTest Mode Total: ${formatCurrency(confirmed.booking.totalAmount)}`,
          startDate: confirmed.booking.checkInDate,
          endDate: confirmed.booking.checkOutDate || confirmed.booking.checkInDate,
          confirmed: true,
        });
        showToast('Added trip booking to your Google Calendar!', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Google Calendar sync failed.', 'error');
      }
    });

    root.querySelector('#receipt-sync-doc')?.addEventListener('click', async () => {
      const ok = await openConfirmModal({
        title: 'Export Itinerary to Google Docs?',
        description: `Create a new Google Doc summarizing booking ${confirmed.booking.referenceNumber} and your travel checklist.`,
        confirmLabel: 'Create Google Doc',
      });
      if (!ok) return;
      try {
        const doc = await createTravelItineraryDoc({
          title: `Trip Itinerary - ${confirmed.booking.listingTitle} (${confirmed.booking.referenceNumber})`,
          bodyText: `Smart Local Tourism Business Portal\nBooking Reference: ${confirmed.booking.referenceNumber}\nService: ${confirmed.booking.listingTitle}\nDate: ${confirmed.booking.checkInDate}\nGuests: ${confirmed.booking.guests}\nTotal (Test Mode): ${formatCurrency(confirmed.booking.totalAmount)}\n`,
          confirmed: true,
        });
        showToast(`Created Google Doc (${doc.documentId})!`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Google Docs export failed.', 'error');
      }
    });

    root.querySelector('#receipt-sync-gmail')?.addEventListener('click', async () => {
      const email = appState.user?.email;
      if (!email) return;
      const ok = await openConfirmModal({
        title: 'Send Receipt via Gmail?',
        description: `Send a booking confirmation email for ${confirmed.booking.referenceNumber} to ${email} from your connected Gmail account.`,
        confirmLabel: 'Send Email',
      });
      if (!ok) return;
      try {
        await sendGmailMessage({
          to: email,
          subject: `Booking Receipt ${confirmed.booking.referenceNumber} — ${confirmed.booking.listingTitle}`,
          body: `Hello ${confirmed.booking.userName},\n\nYour booking for ${confirmed.booking.listingTitle} on ${confirmed.booking.checkInDate} (${confirmed.booking.guests} guests) is recorded under reference ${confirmed.booking.referenceNumber}.\n\nTest Mode Total: ${formatCurrency(confirmed.booking.totalAmount)}\n\nSafe travels,\nSmart Local Tourism Business Portal`,
          confirmed: true,
        });
        showToast(`Receipt emailed to ${email} via Gmail!`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gmail send failed.', 'error');
      }
    });
  }

  // My Bookings actions
  root.querySelectorAll('[data-cancel-booking]').forEach((el) => {
    el.addEventListener('click', async () => {
      const id = el.getAttribute('data-cancel-booking') || '';
      const b = appState.myBookings.find((x) => x.id === id);
      if (!b) return;
      const ok = await openConfirmModal({
        title: 'Cancel This Booking?',
        description: `Cancel reservation ${b.referenceNumber} for "${b.listingTitle}"?`,
        confirmLabel: 'Cancel Booking',
        tone: 'danger',
      });
      if (!ok) return;
      try {
        await updateBookingStatus(b.id, 'cancelled', b.userId, b.listingTitle);
        await refreshSignedInUserData();
        showToast('Booking cancelled.', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not cancel booking.', 'error');
      }
    });
  });

  root.querySelectorAll('[data-mark-complete]').forEach((el) => {
    el.addEventListener('click', async () => {
      const id = el.getAttribute('data-mark-complete') || '';
      const b = appState.myBookings.find((x) => x.id === id);
      if (!b) return;
      try {
        await updateBookingStatus(b.id, 'completed', b.userId, b.listingTitle);
        await refreshSignedInUserData();
        showToast('Trip marked Completed — Verified Review form is now unlocked!', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not update booking.', 'error');
      }
    });
  });

  root.querySelectorAll('[data-booking-cal]').forEach((el) => {
    el.addEventListener('click', async () => {
      const id = el.getAttribute('data-booking-cal') || '';
      const b = appState.myBookings.find((x) => x.id === id);
      if (!b) return;
      const ok = await openConfirmModal({
        title: 'Sync Booking to Google Calendar?',
        description: `Add "${b.listingTitle}" (${b.checkInDate}) to your primary Google Calendar.`,
        confirmLabel: 'Add Event',
      });
      if (!ok) return;
      try {
        await createCalendarTripEvent({
          summary: `${b.listingTitle} (${b.referenceNumber})`,
          location: 'Smart Local Tourism Destination',
          description: `Booking Reference: ${b.referenceNumber}\nGuests: ${b.guests}`,
          startDate: b.checkInDate,
          endDate: b.checkOutDate || b.checkInDate,
          confirmed: true,
        });
        showToast('Synced to Google Calendar!', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Calendar sync failed.', 'error');
      }
    });
  });

  root.querySelectorAll('[data-review-form]').forEach((formEl) => {
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!appState.user) return;
      const form = formEl as HTMLFormElement;
      const bookingId = form.getAttribute('data-review-form') || '';
      const listingId = form.getAttribute('data-listing-id') || '';
      const listingType = (form.getAttribute('data-listing-type') || 'homestay') as
        | 'homestay'
        | 'guide'
        | 'experience';
      const fd = new FormData(form);
      try {
        await submitVerifiedReview({
          userId: appState.user.uid,
          userName: appState.user.displayName,
          bookingId,
          listingId,
          listingType,
          rating: Number(fd.get('rating') || 5),
          comment: String(fd.get('comment') || ''),
        });
        await Promise.all([refreshPublicCatalog(), refreshSignedInUserData()]);
        showToast('Verified review published!', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Review submission failed.', 'error');
      }
    });
  });

  // Wishlist actions
  root.querySelectorAll('[data-wish-open]').forEach((el) => {
    el.addEventListener('click', () => {
      const [type, id] = (el.getAttribute('data-wish-open') || '').split(':');
      if (type === 'destination') navigate('destination-detail', id);
      else if (type === 'homestay') navigate('homestay-detail', id);
      else if (type === 'guide') navigate('guide-detail', id);
      else if (type === 'experience') navigate('business-detail', id);
    });
  });

  root.querySelectorAll('[data-wish-remove]').forEach((el) => {
    el.addEventListener('click', async () => {
      const listingId = el.getAttribute('data-wish-remove') || '';
      const existing = appState.myWishlist.find((w) => w.listingId === listingId);
      if (!existing) return;
      await toggleWishlistItem({
        listingId: existing.listingId,
        listingType: existing.listingType,
        title: existing.title,
        location: existing.location,
        imageUrl: existing.imageUrl,
        price: existing.price,
      });
      showToast('Removed from wishlist.', 'info');
    });
  });

  // Keep unused imports referenced safely
  void startBookingFlow;
  void renderStars;
}
