import { PORTAL_IMAGES } from '../data/catalog.ts';
import {
  createDestinationListing,
  createExperienceListing,
  createGuideListing,
  createHomestayListing,
  deleteListingDoc,
  deleteReviewDoc,
  deleteTravelNote,
  markNotificationRead,
  moderateListing,
  resolveInquiry,
  saveTravelNote,
  updateBookingStatus,
  updateListingFields,
  updateUserProfileData,
} from '../services/firebaseService.ts';
import {
  createTravelItineraryDoc,
  createTripChecklistTask,
  exportBookingsToSheet,
} from '../services/workspaceService.ts';
import {
  appState,
  navigate,
  notifyStore,
  refreshPublicCatalog,
  refreshSignedInUserData,
} from '../state/store.ts';
import {
  getQrTargetForGuide,
  getQrTargetForHomestay,
  openBookingQrModal,
} from '../utils/bookingQr.ts';
import {
  escapeHtml,
  formatCurrency,
  openConfirmModal,
  renderStars,
  showToast,
  statusColorClass,
} from '../utils/ui.ts';
import type { ExperienceCategory } from '../types.ts';

let ownerCreateTab: 'homestay' | 'guide' | 'experience' | 'destination' = 'homestay';

export function renderTouristDashboard(): string {
  const u = appState.user;
  if (!u) {
    return `
      <div class="max-w-xl mx-auto px-4 py-16 text-center">
        <h1 class="font-display text-3xl font-semibold">Tourist Dashboard</h1>
        <p class="text-sm text-stone-600 mt-2">Sign in to manage your travel profile, bookings, saved wishlist, notes, and notifications.</p>
        <button data-nav="login" class="mt-6 px-6 py-3 rounded-xl bg-[#1E5631] text-white text-sm font-semibold">Sign In</button>
      </div>
    `;
  }

  const unreadCount = appState.myNotifications.filter((n) => !n.read).length;

  return `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Tourist Workspace</p>
          <h1 class="font-display text-4xl font-semibold mt-1">Welcome, ${escapeHtml(u.displayName)}</h1>
        </div>
        <div class="flex flex-wrap gap-2">
          <button data-nav="my-bookings" class="px-4 py-2 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">My Bookings (${appState.myBookings.length})</button>
          <button data-nav="wishlist" class="px-4 py-2 rounded-xl border border-stone-300 bg-white text-xs font-semibold">Wishlist (${appState.myWishlist.length})</button>
          ${u.role === 'owner' || u.isAdmin ? `<button data-nav="owner-dashboard" class="px-4 py-2 rounded-xl bg-[#D97736] text-white text-xs font-semibold">Business Owner Studio</button>` : ''}
          ${u.isAdmin ? `<button data-nav="admin-dashboard" class="px-4 py-2 rounded-xl bg-[#1A241E] text-white text-xs font-semibold">Admin Console</button>` : ''}
        </div>
      </div>

      <!-- Summary Metrics -->
      <div class="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
          <div class="text-xs text-stone-500">Total Bookings</div>
          <div class="font-mono text-2xl font-semibold text-[#1E5631] mt-1">${appState.myBookings.length}</div>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
          <div class="text-xs text-stone-500">Saved Wishlist</div>
          <div class="font-mono text-2xl font-semibold text-[#1E5631] mt-1">${appState.myWishlist.length}</div>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
          <div class="text-xs text-stone-500">Travel Notes</div>
          <div class="font-mono text-2xl font-semibold text-[#1E5631] mt-1">${appState.myTravelNotes.length}</div>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
          <div class="text-xs text-stone-500">Unread Alerts</div>
          <div class="font-mono text-2xl font-semibold text-[#D97736] mt-1">${unreadCount}</div>
        </div>
      </div>

      <div class="mt-8 grid grid-cols-1 lg:grid-cols-3 gap-8">
        <!-- Profile Management -->
        <section class="bg-white rounded-2xl border border-stone-200 p-6">
          <h2 class="font-display text-xl font-semibold">Profile Settings</h2>
          <form id="tourist-profile-form" class="mt-4 space-y-3 text-sm">
            <div>
              <label class="block text-xs font-semibold text-stone-600 mb-1">Display Name</label>
              <input name="displayName" required value="${escapeHtml(u.displayName)}" class="w-full px-3 py-2 rounded-xl border border-stone-300" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-stone-600 mb-1">Phone</label>
              <input name="phone" value="${escapeHtml(u.phone || '')}" class="w-full px-3 py-2 rounded-xl border border-stone-300" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-stone-600 mb-1">Home City / Location</label>
              <input name="location" value="${escapeHtml(u.location || '')}" class="w-full px-3 py-2 rounded-xl border border-stone-300" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-stone-600 mb-1">Account Role</label>
              <select name="role" class="w-full px-3 py-2 rounded-xl border border-stone-300 bg-[#F8FAF7]">
                <option value="tourist" ${u.role === 'tourist' ? 'selected' : ''}>Tourist / Traveler</option>
                <option value="owner" ${u.role === 'owner' ? 'selected' : ''}>Business Owner (Host / Guide)</option>
              </select>
            </div>
            <button type="submit" class="w-full py-2.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold text-xs">
              Save Profile Changes
            </button>
          </form>
        </section>

        <!-- Travel Notes (Firestore-backed + Docs/Tasks export) -->
        <section class="bg-white rounded-2xl border border-stone-200 p-6">
          <h2 class="font-display text-xl font-semibold">Trip Notes &amp; Packing Ideas</h2>
          <p class="text-xs text-stone-500 mt-1">Stored in Firestore; export any note to Google Docs or Google Tasks.</p>
          <form id="travel-note-form" class="mt-4 space-y-2.5 text-sm">
            <input name="title" required placeholder="Note title (e.g. Wayanad Packing List)" class="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs" />
            <textarea name="content" required rows="2" placeholder="Rain poncho, binoculars, organic tea shop address..." class="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs"></textarea>
            <button type="submit" class="px-4 py-2 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Save Note</button>
          </form>

          <div class="mt-4 space-y-2.5 max-h-64 overflow-y-auto">
            ${
              appState.myTravelNotes.length === 0
                ? `<div class="text-xs text-stone-400">No travel notes yet.</div>`
                : appState.myTravelNotes
                    .map(
                      (n) => `
                    <div class="bg-[#F8FAF7] rounded-xl p-3 border border-stone-200/80">
                      <div class="flex items-start justify-between gap-2">
                        <strong class="text-xs">${escapeHtml(n.title)}</strong>
                        <button data-del-note="${escapeHtml(n.id)}" class="text-[11px] text-rose-700 hover:underline">Delete</button>
                      </div>
                      <p class="text-xs text-stone-600 mt-1 whitespace-pre-line">${escapeHtml(n.content)}</p>
                      <div class="mt-2 flex gap-2">
                        <button data-note-doc="${escapeHtml(n.id)}" class="text-[11px] font-semibold text-[#1E5631] hover:underline">Export to Docs</button>
                        <button data-note-task="${escapeHtml(n.id)}" class="text-[11px] font-semibold text-[#6B4F3B] hover:underline">Add to Google Tasks</button>
                      </div>
                    </div>
                  `
                    )
                    .join('')
            }
          </div>
        </section>

        <!-- Notifications -->
        <section class="bg-white rounded-2xl border border-stone-200 p-6">
          <h2 class="font-display text-xl font-semibold">Notifications</h2>
          <div class="mt-4 space-y-2.5 max-h-80 overflow-y-auto">
            ${
              appState.myNotifications.length === 0
                ? `<div class="text-xs text-stone-400">No notifications yet.</div>`
                : appState.myNotifications
                    .map(
                      (n) => `
                    <div class="rounded-xl p-3 border ${n.read ? 'bg-white border-stone-200' : 'bg-emerald-50/60 border-emerald-200'}">
                      <div class="flex items-center justify-between gap-2">
                        <strong class="text-xs">${escapeHtml(n.title)}</strong>
                        ${
                          !n.read
                            ? `<button data-read-notif="${escapeHtml(n.id)}" class="text-[10px] font-semibold text-[#1E5631] hover:underline">Mark read</button>`
                            : ''
                        }
                      </div>
                      <p class="text-xs text-stone-600 mt-1">${escapeHtml(n.message)}</p>
                    </div>
                  `
                    )
                    .join('')
            }
          </div>
        </section>
      </div>
    </div>
  `;
}

export function renderOwnerDashboard(): string {
  const u = appState.user;
  if (!u || (u.role !== 'owner' && !u.isAdmin)) {
    return `
      <div class="max-w-xl mx-auto px-4 py-16 text-center">
        <h1 class="font-display text-3xl font-semibold">Business Owner Portal</h1>
        <p class="text-sm text-stone-600 mt-2">Switch your account role to Business Owner in your Tourist Dashboard or register as a Business Owner to list homestays, tour guide services, and cultural experiences.</p>
        <div class="mt-6 flex justify-center gap-3">
          <button data-nav="${u ? 'tourist-dashboard' : 'register'}" class="px-5 py-2.5 rounded-xl bg-[#1E5631] text-white text-sm font-semibold">
            ${u ? 'Switch Role in Profile' : 'Register as Business Owner'}
          </button>
        </div>
      </div>
    `;
  }

  const totalListings =
    appState.ownerHomestays.length +
    appState.ownerGuides.length +
    appState.ownerExperiences.length +
    appState.ownerDestinations.length;
  const totalRevenue = appState.ownerBookings
    .filter((b) => b.status !== 'cancelled')
    .reduce((acc, b) => acc + (Number(b.totalAmount) || 0), 0);

  return `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Local Business Studio</p>
          <h1 class="font-display text-4xl font-semibold mt-1">${escapeHtml(u.businessName || `${u.displayName}'s Tourism Business`)}</h1>
        </div>
        <button id="owner-export-sheet" class="px-4 py-2.5 rounded-xl border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold">
          Export Bookings Ledger to Google Sheets
        </button>
      </div>

      <!-- KPI Strip -->
      <div class="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
          <div class="text-xs text-stone-500">My Published / Pending Listings</div>
          <div class="font-mono text-2xl font-semibold text-[#1E5631] mt-1">${totalListings}</div>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
          <div class="text-xs text-stone-500">Customer Bookings</div>
          <div class="font-mono text-2xl font-semibold text-[#1E5631] mt-1">${appState.ownerBookings.length}</div>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
          <div class="text-xs text-stone-500">Test-Mode Revenue</div>
          <div class="font-mono text-2xl font-semibold text-[#1E5631] mt-1">${formatCurrency(totalRevenue)}</div>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-5">
          <div class="text-xs text-stone-500">Approval Policy</div>
          <div class="text-sm font-semibold text-[#6B4F3B] mt-1.5">Admin Verified</div>
        </div>
      </div>

      <!-- Create New Listing Panel -->
      <section class="mt-8 bg-white rounded-3xl border border-stone-200 p-6 sm:p-7">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-display text-2xl font-semibold">Add New Tourism Listing</h2>
          <div class="flex flex-wrap gap-2 text-xs">
            ${(['homestay', 'guide', 'experience', 'destination'] as const)
              .map(
                (t) => `
              <button data-owner-tab="${t}" class="px-3.5 py-2 rounded-lg font-semibold ${
                ownerCreateTab === t ? 'bg-[#1E5631] text-white' : 'bg-[#F8FAF7] border border-stone-200 text-stone-700'
              }">
                + ${t.charAt(0).toUpperCase() + t.slice(1)}
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <form id="owner-create-form" class="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
          <div>
            <label class="block text-xs font-semibold text-stone-600 mb-1">${ownerCreateTab === 'experience' ? 'Business Name' : 'Listing Title / Name'}</label>
            <input name="title" required placeholder="e.g. Pine Hollow Family Homestay" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-stone-600 mb-1">Location / Region</label>
            <input name="location" required placeholder="Wayanad Highlands" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-stone-600 mb-1">Price (USD)</label>
            <input name="price" type="number" min="0" required value="75" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 font-mono" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-stone-600 mb-1">Cover Photo Preset</label>
            <select name="imageKey" class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300 bg-[#F8FAF7]">
              <option value="homestay">Cedar Timber Veranda Homestay</option>
              <option value="waterfall">Emerald Forest Waterfall</option>
              <option value="hero">Highland Tea Valley Ridge</option>
              <option value="guide">Local Mountain Guide Portrait</option>
              <option value="pottery">Village Artisan Pottery Courtyard</option>
              <option value="culinary">Banana-Leaf Farm Feast</option>
            </select>
          </div>
          <div class="md:col-span-2">
            <label class="block text-xs font-semibold text-stone-600 mb-1">Description</label>
            <textarea name="description" required minlength="12" rows="3" placeholder="Describe amenities, authentic local details, included meals or activities..." class="w-full px-3.5 py-2.5 rounded-xl border border-stone-300"></textarea>
          </div>
          <div class="md:col-span-2 flex items-center justify-between">
            <span class="text-xs text-stone-500">Listings created by admins auto-approve; owner listings enter the Admin Approval Queue.</span>
            <button type="submit" class="px-6 py-2.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white font-semibold text-xs">
              Publish ${ownerCreateTab.charAt(0).toUpperCase() + ownerCreateTab.slice(1)}
            </button>
          </div>
        </form>
      </section>

      <!-- Owner's Existing Listings -->
      <section class="mt-8 bg-white rounded-3xl border border-stone-200 p-6">
        <h2 class="font-display text-2xl font-semibold">Manage My Listings</h2>
        <div class="mt-4 space-y-3">
          ${[
            ...appState.ownerHomestays.map((h) => ({ col: 'homestays' as const, id: h.id, name: h.name, meta: `${h.location} • ${formatCurrency(h.pricePerNight)}/night`, status: h.approvalStatus, available: h.available })),
            ...appState.ownerGuides.map((g) => ({ col: 'guides' as const, id: g.id, name: g.name, meta: `${g.location} • ${formatCurrency(g.pricePerTour)}/tour`, status: g.approvalStatus, available: g.available })),
            ...appState.ownerExperiences.map((e) => ({ col: 'experiences' as const, id: e.id, name: e.businessName, meta: `${e.location} • ${formatCurrency(e.pricing)}`, status: e.approvalStatus, available: true })),
            ...appState.ownerDestinations.map((d) => ({ col: 'destinations' as const, id: d.id, name: d.name, meta: `${d.region} • Entry ${formatCurrency(d.entryFee)}`, status: d.approvalStatus, available: true })),
          ].length === 0
            ? `<div class="text-sm text-stone-500">No Firestore listings added yet. Use the form above to add your first listing.</div>`
            : [
                ...appState.ownerHomestays.map((h) => ({ col: 'homestays' as const, id: h.id, name: h.name, meta: `${h.location} • ${formatCurrency(h.pricePerNight)}/night`, status: h.approvalStatus, available: h.available })),
                ...appState.ownerGuides.map((g) => ({ col: 'guides' as const, id: g.id, name: g.name, meta: `${g.location} • ${formatCurrency(g.pricePerTour)}/tour`, status: g.approvalStatus, available: g.available })),
                ...appState.ownerExperiences.map((e) => ({ col: 'experiences' as const, id: e.id, name: e.businessName, meta: `${e.location} • ${formatCurrency(e.pricing)}`, status: e.approvalStatus, available: true })),
                ...appState.ownerDestinations.map((d) => ({ col: 'destinations' as const, id: d.id, name: d.name, meta: `${d.region} • Entry ${formatCurrency(d.entryFee)}`, status: d.approvalStatus, available: true })),
              ]
                .map(
                  (item) => `
                <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 p-4 bg-[#F8FAF7]">
                  <div>
                    <div class="flex items-center gap-2">
                      <span class="text-[11px] uppercase font-semibold text-[#6B4F3B]">${item.col}</span>
                      <span class="px-2 py-0.5 rounded border text-[11px] font-semibold ${statusColorClass(item.status)}">${item.status}</span>
                    </div>
                    <div class="font-semibold text-sm mt-0.5">${escapeHtml(item.name)}</div>
                    <div class="text-xs text-stone-500">${escapeHtml(item.meta)}</div>
                  </div>
                  <div class="flex items-center gap-2">
                    ${
                      item.col === 'homestays' || item.col === 'guides'
                        ? `<button data-owner-qr="${item.col}:${escapeHtml(item.id)}" class="px-3 py-1.5 rounded-lg border border-[#1E5631] bg-white hover:bg-emerald-50 text-[#1E5631] text-xs font-semibold">
                            Booking QR
                          </button>
                          <button data-toggle-avail="${item.col}:${escapeHtml(item.id)}:${item.available ? '0' : '1'}" class="px-3 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-semibold">
                            ${item.available ? 'Mark Unavailable' : 'Mark Available'}
                          </button>`
                        : ''
                    }
                    <button data-delete-listing="${item.col}:${escapeHtml(item.id)}" class="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold hover:bg-rose-50">
                      Delete
                    </button>
                  </div>
                </div>
              `
                )
                .join('')}
        </div>
      </section>

      <!-- Incoming Customer Bookings -->
      <section class="mt-8 bg-white rounded-3xl border border-stone-200 p-6">
        <h2 class="font-display text-2xl font-semibold">Incoming Customer Bookings (${appState.ownerBookings.length})</h2>
        <div class="mt-4 space-y-3">
          ${
            appState.ownerBookings.length === 0
              ? `<div class="text-sm text-stone-500">No bookings assigned to your listings yet.</div>`
              : appState.ownerBookings
                  .map(
                    (b) => `
                  <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 p-4 bg-[#F8FAF7]">
                    <div>
                      <div class="flex items-center gap-2 text-xs">
                        <strong class="font-mono">${escapeHtml(b.referenceNumber)}</strong>
                        <span class="px-2 py-0.5 rounded border font-semibold ${statusColorClass(b.status)}">${escapeHtml(b.status)}</span>
                      </div>
                      <div class="font-semibold text-sm mt-1">${escapeHtml(b.listingTitle)}</div>
                      <div class="text-xs text-stone-600">Guest: ${escapeHtml(b.userName)} • ${escapeHtml(b.checkInDate)} • ${b.guests} guests • ${formatCurrency(b.totalAmount)}</div>
                    </div>
                    <div class="flex gap-2">
                      <button data-owner-book-status="${escapeHtml(b.id)}:confirmed:${escapeHtml(b.userId)}" class="px-3 py-1.5 rounded-lg bg-[#1E5631] text-white text-xs font-semibold">Accept / Confirm</button>
                      <button data-owner-book-status="${escapeHtml(b.id)}:completed:${escapeHtml(b.userId)}" class="px-3 py-1.5 rounded-lg border border-emerald-700 text-[#1E5631] text-xs font-semibold">Complete</button>
                      <button data-owner-book-status="${escapeHtml(b.id)}:cancelled:${escapeHtml(b.userId)}" class="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold">Decline</button>
                    </div>
                  </div>
                `
                  )
                  .join('')
          }
        </div>
      </section>
    </div>
  `;
}

export function renderAdminDashboard(): string {
  const u = appState.user;
  if (!u?.isAdmin) {
    return `
      <div class="max-w-xl mx-auto px-4 py-16 text-center">
        <h1 class="font-display text-3xl font-semibold">Admin Access Required</h1>
        <p class="text-sm text-stone-600 mt-2">This console is restricted to portal administrators verified in Firestore rules.</p>
        <button data-nav="home" class="mt-6 px-5 py-2.5 rounded-xl bg-[#1E5631] text-white text-sm font-semibold">Return Home</button>
      </div>
    `;
  }

  const data = appState.adminData;
  if (!data) {
    return `<div class="max-w-4xl mx-auto px-4 py-16 text-center text-stone-500">Loading platform analytics &amp; moderation queue...</div>`;
  }

  const ownerCount = data.users.filter((x) => x.role === 'owner').length;
  const totalTestRevenue = data.payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  const allListings = [
    ...data.homestays.map((x) => ({ col: 'homestays' as const, id: x.id, title: x.name, ownerId: x.ownerId, status: x.approvalStatus })),
    ...data.guides.map((x) => ({ col: 'guides' as const, id: x.id, title: x.name, ownerId: x.ownerId, status: x.approvalStatus })),
    ...data.experiences.map((x) => ({ col: 'experiences' as const, id: x.id, title: x.businessName, ownerId: x.ownerId, status: x.approvalStatus })),
    ...data.destinations.map((x) => ({ col: 'destinations' as const, id: x.id, title: x.name, ownerId: x.ownerId, status: x.approvalStatus })),
  ];

  return `
    <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      <p class="text-xs font-semibold uppercase tracking-[0.16em] text-[#6B4F3B]">Platform Governance</p>
      <h1 class="font-display text-4xl font-semibold mt-1">Admin Dashboard &amp; Moderation</h1>

      <!-- Live KPI Row -->
      <div class="mt-8 grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div class="bg-white rounded-2xl border border-stone-200 p-4">
          <div class="text-xs text-stone-500">Registered Users</div>
          <div class="font-mono text-2xl font-semibold text-[#1E5631] mt-1">${data.users.length}</div>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-4">
          <div class="text-xs text-stone-500">Business Owners</div>
          <div class="font-mono text-2xl font-semibold text-[#1E5631] mt-1">${ownerCount}</div>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-4">
          <div class="text-xs text-stone-500">Firestore Listings</div>
          <div class="font-mono text-2xl font-semibold text-[#1E5631] mt-1">${allListings.length}</div>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-4">
          <div class="text-xs text-stone-500">Total Bookings</div>
          <div class="font-mono text-2xl font-semibold text-[#1E5631] mt-1">${data.bookings.length}</div>
        </div>
        <div class="bg-white rounded-2xl border border-stone-200 p-4">
          <div class="text-xs text-stone-500">Test-Mode Revenue</div>
          <div class="font-mono text-2xl font-semibold text-[#D97736] mt-1">${formatCurrency(totalTestRevenue)}</div>
        </div>
      </div>

      <!-- Listing Approval Queue -->
      <section class="mt-8 bg-white rounded-3xl border border-stone-200 p-6">
        <h2 class="font-display text-2xl font-semibold">Listing Moderation Queue (${allListings.length})</h2>
        <div class="mt-4 space-y-2.5">
          ${
            allListings.length === 0
              ? `<div class="text-sm text-stone-500">No owner-submitted Firestore listings yet.</div>`
              : allListings
                  .map(
                    (l) => `
                  <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 p-3.5 bg-[#F8FAF7]">
                    <div>
                      <span class="text-[11px] uppercase font-semibold text-[#6B4F3B]">${l.col}</span>
                      <span class="ml-2 px-2 py-0.5 rounded border text-[11px] font-semibold ${statusColorClass(l.status)}">${l.status}</span>
                      <div class="font-semibold text-sm mt-0.5">${escapeHtml(l.title)}</div>
                    </div>
                    <div class="flex gap-2">
                      <button data-admin-mod="${l.col}:${escapeHtml(l.id)}:approved:${escapeHtml(l.ownerId)}" class="px-3 py-1.5 rounded-lg bg-[#1E5631] text-white text-xs font-semibold">Approve</button>
                      <button data-admin-mod="${l.col}:${escapeHtml(l.id)}:rejected:${escapeHtml(l.ownerId)}" class="px-3 py-1.5 rounded-lg border border-amber-400 text-amber-900 text-xs font-semibold">Reject</button>
                      <button data-admin-del="${l.col}:${escapeHtml(l.id)}" class="px-3 py-1.5 rounded-lg border border-rose-300 text-rose-700 text-xs font-semibold">Delete</button>
                    </div>
                  </div>
                `
                  )
                  .join('')
          }
        </div>
      </section>

      <!-- Reviews & Inquiries -->
      <div class="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section class="bg-white rounded-3xl border border-stone-200 p-6">
          <h2 class="font-display text-xl font-semibold">Verified Reviews (${data.reviews.length})</h2>
          <div class="mt-4 space-y-2.5 max-h-72 overflow-y-auto">
            ${
              data.reviews.length === 0
                ? `<div class="text-xs text-stone-500">No reviews recorded yet.</div>`
                : data.reviews
                    .map(
                      (r) => `
                    <div class="rounded-xl border border-stone-200 p-3 bg-[#F8FAF7] text-xs">
                      <div class="flex justify-between">
                        <strong>${escapeHtml(r.userName)}</strong>
                        <span class="text-[#D97736]">${renderStars(r.rating)}</span>
                      </div>
                      <p class="text-stone-600 mt-1">${escapeHtml(r.comment)}</p>
                      <button data-admin-del-review="${escapeHtml(r.id)}" class="mt-2 text-rose-700 font-semibold hover:underline">Remove Review</button>
                    </div>
                  `
                    )
                    .join('')
            }
          </div>
        </section>

        <section class="bg-white rounded-3xl border border-stone-200 p-6">
          <h2 class="font-display text-xl font-semibold">Support Inquiries (${data.inquiries.length})</h2>
          <div class="mt-4 space-y-2.5 max-h-72 overflow-y-auto">
            ${
              data.inquiries.length === 0
                ? `<div class="text-xs text-stone-500">No customer inquiries yet.</div>`
                : data.inquiries
                    .map(
                      (q) => `
                    <div class="rounded-xl border border-stone-200 p-3 bg-[#F8FAF7] text-xs">
                      <div class="flex justify-between items-center">
                        <strong>${escapeHtml(q.subject)}</strong>
                        <span class="px-2 py-0.5 rounded border ${statusColorClass(q.status)}">${q.status}</span>
                      </div>
                      <div class="text-stone-500 mt-0.5">${escapeHtml(q.name)} (${escapeHtml(q.email)})</div>
                      <p class="text-stone-700 mt-1">${escapeHtml(q.message)}</p>
                      ${
                        q.status === 'open'
                          ? `<button data-admin-resolve-inq="${escapeHtml(q.id)}" class="mt-2 text-[#1E5631] font-semibold hover:underline">Mark Resolved</button>`
                          : ''
                      }
                    </div>
                  `
                    )
                    .join('')
            }
          </div>
        </section>
      </div>
    </div>
  `;
}

export function bindDashboardEvents(root: HTMLElement) {
  // Tourist profile update
  const profForm = root.querySelector('#tourist-profile-form') as HTMLFormElement | null;
  profForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!appState.user) return;
    const fd = new FormData(profForm);
    const nextRole = String(fd.get('role')) === 'owner' ? 'owner' : 'tourist';
    try {
      await updateUserProfileData(appState.user.uid, {
        displayName: String(fd.get('displayName') || appState.user.displayName),
        phone: String(fd.get('phone') || ''),
        location: String(fd.get('location') || ''),
        role: nextRole,
      });
      appState.user = {
        ...appState.user,
        displayName: String(fd.get('displayName') || appState.user.displayName),
        phone: String(fd.get('phone') || ''),
        location: String(fd.get('location') || ''),
        role: nextRole,
      };
      await refreshSignedInUserData();
      showToast('Profile saved.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Profile update failed.', 'error');
    }
  });

  // Travel Notes CRUD + Docs/Tasks export
  const noteForm = root.querySelector('#travel-note-form') as HTMLFormElement | null;
  noteForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!appState.user) return;
    const fd = new FormData(noteForm);
    try {
      await saveTravelNote({
        userId: appState.user.uid,
        title: String(fd.get('title') || ''),
        content: String(fd.get('content') || ''),
      });
      noteForm.reset();
      await refreshSignedInUserData();
      showToast('Travel note saved to Firestore.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save note.', 'error');
    }
  });

  root.querySelectorAll('[data-del-note]').forEach((el) => {
    el.addEventListener('click', async () => {
      try {
        await deleteTravelNote(el.getAttribute('data-del-note') || '');
        await refreshSignedInUserData();
        showToast('Note deleted.', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
      }
    });
  });

  root.querySelectorAll('[data-note-doc]').forEach((el) => {
    el.addEventListener('click', async () => {
      const note = appState.myTravelNotes.find((n) => n.id === el.getAttribute('data-note-doc'));
      if (!note) return;
      const ok = await openConfirmModal({
        title: 'Export Note to Google Docs?',
        description: `Create a Google Doc titled "${note.title}" in your Google Drive?`,
        confirmLabel: 'Export to Docs',
      });
      if (!ok) return;
      try {
        await createTravelItineraryDoc({ title: note.title, bodyText: note.content, confirmed: true });
        showToast('Exported note to Google Docs!', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Google Docs export failed.', 'error');
      }
    });
  });

  root.querySelectorAll('[data-note-task]').forEach((el) => {
    el.addEventListener('click', async () => {
      const note = appState.myTravelNotes.find((n) => n.id === el.getAttribute('data-note-task'));
      if (!note) return;
      const ok = await openConfirmModal({
        title: 'Add to Google Tasks?',
        description: `Add "${note.title}" to your default Google Tasks checklist?`,
        confirmLabel: 'Create Task',
      });
      if (!ok) return;
      try {
        await createTripChecklistTask({ title: note.title, notes: note.content, confirmed: true });
        showToast('Added checklist item to Google Tasks!', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Google Tasks failed.', 'error');
      }
    });
  });

  root.querySelectorAll('[data-read-notif]').forEach((el) => {
    el.addEventListener('click', async () => {
      await markNotificationRead(el.getAttribute('data-read-notif') || '');
      await refreshSignedInUserData();
    });
  });

  // Business Owner Studio
  root.querySelectorAll('[data-owner-tab]').forEach((el) => {
    el.addEventListener('click', () => {
      ownerCreateTab = (el.getAttribute('data-owner-tab') || 'homestay') as typeof ownerCreateTab;
      notifyStore();
    });
  });

  const createForm = root.querySelector('#owner-create-form') as HTMLFormElement | null;
  createForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const u = appState.user;
    if (!u) return;
    const fd = new FormData(createForm);
    const title = String(fd.get('title') || '').trim();
    const location = String(fd.get('location') || '').trim();
    const price = Math.max(0, Number(fd.get('price') || 0));
    const description = String(fd.get('description') || '').trim();
    const imgKey = String(fd.get('imageKey') || 'homestay') as keyof typeof PORTAL_IMAGES;
    const imageUrl = PORTAL_IMAGES[imgKey] || PORTAL_IMAGES.homestay;
    const approvalStatus = u.isAdmin ? 'approved' : 'pending';

    try {
      if (ownerCreateTab === 'homestay') {
        await createHomestayListing({
          ownerId: u.uid,
          ownerName: u.displayName,
          ownerContact: u.email,
          name: title,
          location,
          address: location,
          description,
          roomType: 'Local Eco-Suite',
          facilities: ['Home-Cooked Breakfast', 'Fiber Wi-Fi', 'Local Host Support'],
          pricePerNight: Math.max(1, price),
          guestCapacity: 4,
          imageUrl,
          lat: 11.68,
          lng: 76.13,
          rating: 5.0,
          reviewCount: 0,
          available: true,
          featured: false,
          approvalStatus,
        });
      } else if (ownerCreateTab === 'guide') {
        await createGuideListing({
          ownerId: u.uid,
          name: title,
          location,
          bio: description,
          experienceYears: 5,
          languages: ['English'],
          expertise: ['Local Heritage', 'Nature Walks'],
          packages: ['Half-Day Local Discovery Tour'],
          pricePerTour: Math.max(1, price),
          available: true,
          contactInfo: u.email,
          imageUrl,
          lat: 11.68,
          lng: 76.13,
          rating: 5.0,
          reviewCount: 0,
          featured: false,
          approvalStatus,
        });
      } else if (ownerCreateTab === 'experience') {
        await createExperienceListing({
          ownerId: u.uid,
          businessName: title,
          category: 'Cultural Activity' as ExperienceCategory,
          description,
          location,
          address: location,
          pricing: price,
          contactInfo: u.email,
          operatingHours: 'Daily, 9:00 AM – 6:00 PM',
          imageUrl,
          lat: 11.68,
          lng: 76.13,
          rating: 5.0,
          reviewCount: 0,
          featured: false,
          approvalStatus,
        });
      } else {
        await createDestinationListing({
          ownerId: u.uid,
          name: title,
          region: location,
          category: 'Nature',
          description,
          bestTimeToVisit: 'October to March',
          entryFee: price,
          attractions: ['Scenic Overlook'],
          nearbyRestaurants: ['Local Village Kitchen'],
          activities: ['Guided Walk'],
          imageUrl,
          lat: 11.68,
          lng: 76.13,
          rating: 5.0,
          reviewCount: 0,
          featured: false,
          seasonalTag: 'Community Highlight',
          approvalStatus,
        });
      }
      createForm.reset();
      await Promise.all([refreshPublicCatalog(), refreshSignedInUserData()]);
      showToast(
        approvalStatus === 'approved'
          ? 'Listing published live!'
          : 'Listing submitted to the Admin Approval Queue!',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to publish listing.', 'error');
    }
  });

  root.querySelectorAll('[data-owner-qr]').forEach((el) => {
    el.addEventListener('click', () => {
      const [col, id] = (el.getAttribute('data-owner-qr') || '').split(':');
      if (col === 'homestays') {
        const target = getQrTargetForHomestay(id);
        if (target) openBookingQrModal(target);
      } else if (col === 'guides') {
        const target = getQrTargetForGuide(id);
        if (target) openBookingQrModal(target);
      }
    });
  });

  root.querySelectorAll('[data-toggle-avail]').forEach((el) => {
    el.addEventListener('click', async () => {
      const [col, id, flag] = (el.getAttribute('data-toggle-avail') || '').split(':');
      try {
        await updateListingFields(col as 'homestays' | 'guides', id, { available: flag === '1' });
        await Promise.all([refreshPublicCatalog(), refreshSignedInUserData()]);
        showToast('Availability updated.', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Update failed.', 'error');
      }
    });
  });

  root.querySelectorAll('[data-delete-listing]').forEach((el) => {
    el.addEventListener('click', async () => {
      const [col, id] = (el.getAttribute('data-delete-listing') || '').split(':');
      const ok = await openConfirmModal({
        title: 'Delete Listing?',
        description: 'This permanently removes the listing from Firestore.',
        confirmLabel: 'Delete',
        tone: 'danger',
      });
      if (!ok) return;
      try {
        await deleteListingDoc(col as 'homestays' | 'guides' | 'experiences' | 'destinations', id);
        await Promise.all([refreshPublicCatalog(), refreshSignedInUserData()]);
        showToast('Listing deleted.', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
      }
    });
  });

  root.querySelectorAll('[data-owner-book-status]').forEach((el) => {
    el.addEventListener('click', async () => {
      const [bookingId, status, userId] = (el.getAttribute('data-owner-book-status') || '').split(':');
      try {
        await updateBookingStatus(
          bookingId,
          status as 'confirmed' | 'completed' | 'cancelled',
          userId,
          'your reservation'
        );
        await refreshSignedInUserData();
        showToast(`Booking marked ${status}.`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Status update failed.', 'error');
      }
    });
  });

  root.querySelector('#owner-export-sheet')?.addEventListener('click', async () => {
    const ok = await openConfirmModal({
      title: 'Export Bookings to Google Sheets?',
      description: 'Create a new Google Sheet containing your bookings ledger and test-mode revenue summary.',
      confirmLabel: 'Export to Sheets',
    });
    if (!ok) return;
    try {
      const rows = [
        ['Reference', 'Listing', 'Guest', 'Check-in', 'Guests', 'Total (USD)', 'Status'],
        ...appState.ownerBookings.map((b) => [
          b.referenceNumber,
          b.listingTitle,
          b.userName,
          b.checkInDate,
          String(b.guests),
          String(b.totalAmount),
          b.status,
        ]),
      ];
      const sheet = await exportBookingsToSheet({
        title: `Tourism Bookings Ledger - ${new Date().toISOString().slice(0, 10)}`,
        rows,
        confirmed: true,
      });
      showToast(`Exported Google Sheet (${sheet.spreadsheetId})!`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Sheets export failed.', 'error');
    }
  });

  // Admin moderation handlers
  root.querySelectorAll('[data-admin-mod]').forEach((el) => {
    el.addEventListener('click', async () => {
      const [col, id, status, ownerId] = (el.getAttribute('data-admin-mod') || '').split(':');
      try {
        await moderateListing(
          col as 'homestays' | 'guides' | 'experiences' | 'destinations',
          id,
          status as 'approved' | 'rejected',
          ownerId
        );
        await Promise.all([refreshPublicCatalog(), refreshSignedInUserData()]);
        showToast(`Listing ${status}.`, 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Moderation failed.', 'error');
      }
    });
  });

  root.querySelectorAll('[data-admin-del]').forEach((el) => {
    el.addEventListener('click', async () => {
      const [col, id] = (el.getAttribute('data-admin-del') || '').split(':');
      const ok = await openConfirmModal({
        title: 'Remove Listing as Admin?',
        description: 'Permanently delete this listing from the portal.',
        confirmLabel: 'Delete Listing',
        tone: 'danger',
      });
      if (!ok) return;
      try {
        await deleteListingDoc(col as 'homestays' | 'guides' | 'experiences' | 'destinations', id);
        await Promise.all([refreshPublicCatalog(), refreshSignedInUserData()]);
        showToast('Listing removed.', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Delete failed.', 'error');
      }
    });
  });

  root.querySelectorAll('[data-admin-del-review]').forEach((el) => {
    el.addEventListener('click', async () => {
      try {
        await deleteReviewDoc(el.getAttribute('data-admin-del-review') || '');
        await Promise.all([refreshPublicCatalog(), refreshSignedInUserData()]);
        showToast('Review removed.', 'info');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not delete review.', 'error');
      }
    });
  });

  root.querySelectorAll('[data-admin-resolve-inq]').forEach((el) => {
    el.addEventListener('click', async () => {
      try {
        await resolveInquiry(el.getAttribute('data-admin-resolve-inq') || '');
        await refreshSignedInUserData();
        showToast('Inquiry marked resolved.', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not resolve inquiry.', 'error');
      }
    });
  });

  void navigate;
}
