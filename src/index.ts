import {
  initCurrencyOfflineSync,
  loadLiveExchangeRates,
} from './services/currencyService.ts';
import {
  ensureUserProfile,
  formatAuthErrorMessage,
  isExplicitAuthInFlight,
  logoutUser,
  subscribeAuthState,
  testFirestoreConnection,
} from './services/firebaseService.ts';
import { registerMapsQuotaDefense } from './services/mapsService.ts';
import {
  appState,
  navigate,
  notifyStore,
  refreshPublicCatalog,
  refreshSignedInUserData,
  subscribeStore,
} from './state/store.ts';
import { applyInstantBookingFromUrl } from './utils/bookingQr.ts';
import { escapeHtml, showToast } from './utils/ui.ts';
import {
  bindAuthAndBookingEvents,
  renderBookingPage,
  renderLoginPage,
  renderMyBookingsPage,
  renderRegisterPage,
  renderWishlistPage,
} from './views/authAndBookingPages.ts';
import {
  bindDashboardEvents,
  renderAdminDashboard,
  renderOwnerDashboard,
  renderTouristDashboard,
} from './views/dashboards.ts';
import {
  bindPublicPageEvents,
  renderAboutPage,
  renderBusinessDetailPage,
  renderContactPage,
  renderDestinationDetailPage,
  renderDestinationsPage,
  renderExperiencesPage,
  renderFaqPage,
  renderGuideDetailPage,
  renderGuidesPage,
  renderHomePage,
  renderHomestayDetailPage,
  renderHomestaysPage,
  renderLegalPage,
  renderSearchResultsPage,
} from './views/publicPages.ts';
import {
  bindSmartModuleEvents,
  renderAiStudioPage,
  renderMapExplorerPage,
  renderWorkspaceHubPage,
  teardownSmartModules,
} from './views/smartModules.ts';
import { openXrTourismShowcase } from './xr/xrTourismShowcase.ts';
import type { PageRoute } from './types.ts';

// Register Google Maps Platform Case A Demo Key quota defense at module root
registerMapsQuotaDefense();

let lastRenderedRoute: PageRoute | null = null;

function launchXrShowcase() {
  teardownSmartModules();
  openXrTourismShowcase(() => {
    notifyStore();
  }).catch((err) => {
    showToast(err instanceof Error ? err.message : 'Unable to launch 3D XR Showcase.', 'error');
  });
}

function renderHeader(): string {
  const r = appState.route;
  const u = appState.user;
  const navLinks: Array<{ route: PageRoute; label: string }> = [
    { route: 'destinations', label: 'Destinations' },
    { route: 'homestays', label: 'Homestays' },
    { route: 'guides', label: 'Tour Guides' },
    { route: 'experiences', label: 'Culture' },
    { route: 'ai-studio', label: 'Smart Tools' },
  ];

  const dashboardRoute: PageRoute = u?.isAdmin
    ? 'admin-dashboard'
    : u?.role === 'owner'
      ? 'owner-dashboard'
      : 'tourist-dashboard';

  return `
    <header class="sticky top-0 z-40 bg-[#F8FAF7]/95 backdrop-blur-md border-b border-stone-200/80">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
        <!-- Zone 1: Single-line brand wordmark -->
        <button data-nav="home" class="font-display font-semibold text-xl tracking-tight text-[#1A241E] hover:text-[#1E5631] transition-colors whitespace-nowrap shrink-0">
          Smart Local Tourism
        </button>

        <!-- Zone 2: Clean 5-link single-line typography nav -->
        <nav class="hidden md:flex items-center gap-7" aria-label="Primary">
          ${navLinks
            .map(
              (item) => `
            <button
              data-nav="${item.route}"
              class="py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                r === item.route
                  ? 'text-[#1E5631] border-[#1E5631] font-semibold'
                  : 'text-stone-700 border-transparent hover:text-[#1E5631] hover:border-[#1E5631]/40'
              }"
            >
              ${item.label}
            </button>
          `
            )
            .join('')}
        </nav>

        <!-- Zone 3: Single primary action -->
        <div class="hidden md:flex items-center gap-4 shrink-0">
          ${
            u
              ? `
                <button id="header-logout-btn" class="text-sm font-medium text-stone-600 hover:text-[#1A241E] transition-colors whitespace-nowrap shrink-0">
                  Sign Out
                </button>
                <button data-nav="${dashboardRoute}" class="px-4 py-2 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0">
                  ${u.isAdmin ? 'Admin Console' : u.role === 'owner' ? 'Owner Studio' : escapeHtml(u.displayName.split(' ')[0])}
                </button>
              `
              : `
                <button data-nav="login" class="px-4 py-2 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0">
                  Sign In
                </button>
              `
          }
        </div>

        <!-- Mobile Menu Toggle -->
        <button id="mobile-menu-toggle" class="md:hidden px-3.5 py-2 rounded-xl border border-stone-300 text-xs font-semibold whitespace-nowrap shrink-0 min-h-[40px]">
          ${appState.mobileMenuOpen ? 'Close' : 'Menu'}
        </button>
      </div>

      <!-- Mobile Drawer -->
      ${
        appState.mobileMenuOpen
          ? `
          <div class="md:hidden border-t border-stone-200 bg-white px-4 py-4 space-y-2 text-sm">
            ${navLinks
              .map(
                (item) =>
                  `<button data-nav="${item.route}" class="block w-full text-left px-3 py-2 rounded-lg font-medium hover:bg-[#F8FAF7]">${item.label}</button>`
              )
              .join('')}
            <button data-nav="map-explorer" class="block w-full text-left px-3 py-2 rounded-lg font-medium hover:bg-[#F8FAF7]">Google Map Explorer</button>
            <button data-nav="workspace-hub" class="block w-full text-left px-3 py-2 rounded-lg font-medium hover:bg-[#F8FAF7]">Google Workspace Hub</button>
            <button data-launch-xr class="block w-full text-left px-3 py-2 rounded-lg font-semibold text-[#1E5631] bg-emerald-50">3D XR Valley Showcase</button>
            <div class="pt-2 border-t border-stone-100 flex gap-2">
              ${
                u
                  ? `<button data-nav="${dashboardRoute}" class="flex-1 py-2 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Dashboard</button>
                     <button id="mobile-logout-btn" class="flex-1 py-2 rounded-xl border border-stone-300 text-xs font-semibold">Sign Out</button>`
                  : `<button data-nav="login" class="flex-1 py-2 rounded-xl border border-stone-300 text-xs font-semibold">Sign In</button>
                     <button data-nav="register" class="flex-1 py-2 rounded-xl bg-[#1E5631] text-white text-xs font-semibold">Register</button>`
              }
            </div>
          </div>
          `
          : ''
      }
    </header>
  `;
}

function renderFooter(): string {
  return `
    <footer class="bg-[#122619] text-emerald-50/85 mt-16 border-t border-emerald-950">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8 text-sm">
        <div>
          <div class="font-display text-xl font-semibold text-white">Smart Local Tourism</div>
          <p class="text-xs text-emerald-100/75 mt-2.5 leading-relaxed">
            Empowering independent homestay hosts, certified neighborhood tour guides, village craft guilds, and sustainable cultural tourism.
          </p>
          <div class="mt-4 text-xs text-emerald-200/80 space-y-1">
            <div>hello@smartlocaltourism.example</div>
            <div>+91 4936 220 410 • Wayanad &amp; Highland Belt</div>
          </div>
        </div>

        <div>
          <div class="text-xs font-semibold uppercase tracking-wider text-emerald-300">Discover</div>
          <ul class="mt-3 space-y-2 text-xs">
            <li><button data-nav="destinations" class="hover:text-white">Explore Destinations</button></li>
            <li><button data-nav="homestays" class="hover:text-white">Local Homestays</button></li>
            <li><button data-nav="guides" class="hover:text-white">Certified Tour Guides</button></li>
            <li><button data-nav="experiences" class="hover:text-white">Cultural Experiences &amp; Shops</button></li>
            <li><button data-nav="search" class="hover:text-white">Smart Search &amp; AI Match</button></li>
          </ul>
        </div>

        <div>
          <div class="text-xs font-semibold uppercase tracking-wider text-emerald-300">Smart Platform</div>
          <ul class="mt-3 space-y-2 text-xs">
            <li><button data-nav="map-explorer" class="hover:text-white">Interactive Google Map</button></li>
            <li><button data-nav="ai-studio" class="hover:text-white">Gemini AI Concierge &amp; Studio</button></li>
            <li><button data-nav="workspace-hub" class="hover:text-white">Google Workspace Trip Hub</button></li>
            <li><button data-launch-xr class="hover:text-white">3D XR Valley Showcase &amp; Game</button></li>
            <li><button data-nav="owner-dashboard" class="hover:text-white">Business Owner Portal</button></li>
          </ul>
        </div>

        <div>
          <div class="text-xs font-semibold uppercase tracking-wider text-emerald-300">Portal &amp; Support</div>
          <ul class="mt-3 space-y-2 text-xs">
            <li><button data-nav="about" class="hover:text-white">About Us</button></li>
            <li><button data-nav="my-bookings" class="hover:text-white">My Bookings &amp; Receipts</button></li>
            <li><button data-nav="wishlist" class="hover:text-white">Saved Wishlist</button></li>
            <li><button data-nav="faq" class="hover:text-white">FAQ</button></li>
            <li><button data-nav="contact" class="hover:text-white">Contact Us</button></li>
            <li><button data-nav="privacy" class="hover:text-white">Privacy Policy</button> • <button data-nav="terms" class="hover:text-white">Terms</button></li>
          </ul>
        </div>
      </div>

      <div class="border-t border-white/10 py-5 px-4 text-center text-xs text-emerald-200/60">
        &copy; ${new Date().getFullYear()} Smart Local Tourism Business Portal. Payments operate in transparent Test Mode.
      </div>
    </footer>
  `;
}

function renderActiveRoute(): string {
  switch (appState.route) {
    case 'home':
      return renderHomePage();
    case 'about':
      return renderAboutPage();
    case 'destinations':
      return renderDestinationsPage();
    case 'destination-detail':
      return renderDestinationDetailPage();
    case 'homestays':
      return renderHomestaysPage();
    case 'homestay-detail':
      return renderHomestayDetailPage();
    case 'guides':
      return renderGuidesPage();
    case 'guide-detail':
      return renderGuideDetailPage();
    case 'experiences':
      return renderExperiencesPage();
    case 'business-detail':
      return renderBusinessDetailPage();
    case 'search':
      return renderSearchResultsPage();
    case 'login':
      return renderLoginPage();
    case 'register':
      return renderRegisterPage();
    case 'booking':
      return renderBookingPage();
    case 'my-bookings':
      return renderMyBookingsPage();
    case 'wishlist':
      return renderWishlistPage();
    case 'tourist-dashboard':
      return renderTouristDashboard();
    case 'owner-dashboard':
      return renderOwnerDashboard();
    case 'admin-dashboard':
      return renderAdminDashboard();
    case 'contact':
      return renderContactPage();
    case 'faq':
      return renderFaqPage();
    case 'privacy':
      return renderLegalPage('privacy');
    case 'terms':
      return renderLegalPage('terms');
    case 'map-explorer':
      return renderMapExplorerPage();
    case 'ai-studio':
      return renderAiStudioPage();
    case 'workspace-hub':
      return renderWorkspaceHubPage();
    default:
      return renderHomePage();
  }
}

function renderApp() {
  const root = document.getElementById('portal-root');
  if (!root) return;

  if (lastRenderedRoute && lastRenderedRoute !== appState.route) {
    teardownSmartModules();
  }
  lastRenderedRoute = appState.route;

  root.innerHTML = `
    <div class="min-h-screen flex flex-col">
      ${renderHeader()}
      <main class="flex-1">
        ${renderActiveRoute()}
      </main>
      ${renderFooter()}
    </div>
  `;

  // Global navigation bindings
  root.querySelectorAll('[data-nav]').forEach((el) => {
    el.addEventListener('click', () => {
      const target = (el.getAttribute('data-nav') || 'home') as PageRoute;
      if (target === 'destinations' || target === 'homestays' || target === 'experiences') {
        appState.searchFilters.category = 'all';
        appState.searchFilters.location = 'all';
      }
      navigate(target);
    });
  });

  root.querySelector('#mobile-menu-toggle')?.addEventListener('click', () => {
    appState.mobileMenuOpen = !appState.mobileMenuOpen;
    notifyStore();
  });

  const handleSignOut = async () => {
    await logoutUser();
    appState.user = null;
    await refreshSignedInUserData();
    showToast('Signed out cleanly.', 'info');
    navigate('home');
  };
  root.querySelector('#header-logout-btn')?.addEventListener('click', handleSignOut);
  root.querySelector('#mobile-logout-btn')?.addEventListener('click', handleSignOut);

  bindPublicPageEvents(root, launchXrShowcase);
  bindAuthAndBookingEvents(root);
  bindDashboardEvents(root);
  bindSmartModuleEvents(root);
}

document.addEventListener('DOMContentLoaded', () => {
  subscribeStore(renderApp);
  renderApp();

  const initialSearch = window.location.search;
  const hasInstantQr = new URLSearchParams(initialSearch).has('instantBook');
  let instantResolved = hasInstantQr ? applyInstantBookingFromUrl(initialSearch) : false;

  testFirestoreConnection()
    .then((res) => {
      appState.firestoreStatus = res.connected ? 'connected' : 'error';
      appState.firestoreMessage = res.detail;
      notifyStore();
    })
    .catch(() => {
      appState.firestoreStatus = 'error';
      appState.firestoreMessage = 'Unable to verify Cloud Firestore connection.';
    });

  initCurrencyOfflineSync(() => notifyStore());
  loadLiveExchangeRates()
    .then(() => notifyStore())
    .catch(() => {});

  refreshPublicCatalog()
    .then(() => {
      if (hasInstantQr && !instantResolved) {
        instantResolved = applyInstantBookingFromUrl(initialSearch);
      }
      if (hasInstantQr && window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    })
    .catch(() => {});

  subscribeAuthState(async (firebaseUser) => {
    appState.authReady = true;
    if (isExplicitAuthInFlight()) {
      return;
    }
    if (firebaseUser) {
      try {
        appState.user = await ensureUserProfile(firebaseUser, 'tourist');
        appState.authError = null;
      } catch (err) {
        appState.user = null;
        appState.authError = formatAuthErrorMessage(err);
      }
    } else {
      appState.user = null;
    }
    await refreshSignedInUserData();
  });
});
