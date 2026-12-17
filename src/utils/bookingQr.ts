import QRCode from 'qrcode';
import { SPECIAL_OFFERS } from '../data/catalog.ts';
import { appState, startBookingFlow } from '../state/store.ts';
import { escapeHtml, formatCurrency, showToast } from './ui.ts';

export interface QrBookingTarget {
  listingType: 'homestay' | 'guide';
  id: string;
  title: string;
  location: string;
  unitPrice: number;
  unitLabel: string;
  imageUrl: string;
  maxGuests: number;
  hostLabel: string;
}

export function getQrTargetForHomestay(id: string): QrBookingTarget | null {
  const h = appState.homestays.find((x) => x.id === id) || appState.ownerHomestays.find((x) => x.id === id);
  if (!h) return null;
  return {
    listingType: 'homestay',
    id: h.id,
    title: h.name,
    location: h.location,
    unitPrice: h.pricePerNight,
    unitLabel: 'night',
    imageUrl: h.imageUrl,
    maxGuests: Math.max(1, h.guestCapacity || 4),
    hostLabel: h.ownerName,
  };
}

export function getQrTargetForGuide(id: string): QrBookingTarget | null {
  const g = appState.guides.find((x) => x.id === id) || appState.ownerGuides.find((x) => x.id === id);
  if (!g) return null;
  return {
    listingType: 'guide',
    id: g.id,
    title: g.name,
    location: g.location,
    unitPrice: g.pricePerTour,
    unitLabel: 'tour',
    imageUrl: g.imageUrl,
    maxGuests: 10,
    hostLabel: `${g.experienceYears} yrs local guide`,
  };
}

export function buildInstantBookingUrl(params: {
  listingType: 'homestay' | 'guide';
  id: string;
  guests?: number;
  promo?: string;
  checkIn?: string;
  note?: string;
}): string {
  const base = `${window.location.origin}${window.location.pathname}`;
  const url = new URL(base);
  url.searchParams.set('instantBook', `${params.listingType}:${params.id}`);
  if (params.guests && params.guests > 0) {
    url.searchParams.set('guests', String(params.guests));
  }
  if (params.promo && params.promo.trim()) {
    url.searchParams.set('promo', params.promo.trim().toUpperCase());
  }
  if (params.checkIn && params.checkIn.trim()) {
    url.searchParams.set('checkin', params.checkIn.trim());
  }
  if (params.note && params.note.trim()) {
    url.searchParams.set('note', params.note.trim().slice(0, 120));
  }
  return url.toString();
}

export function applyInstantBookingFromUrl(search = window.location.search): boolean {
  const params = new URLSearchParams(search);
  const raw = params.get('instantBook');
  if (!raw) return false;

  const [kind, id] = raw.split(':');
  if (!id || (kind !== 'homestay' && kind !== 'guide')) return false;

  const guestsParam = Number(params.get('guests') || 0);
  const promoParam = (params.get('promo') || '').trim().toUpperCase();
  const checkInParam = (params.get('checkin') || '').trim();
  const noteParam = (params.get('note') || '').trim();

  if (kind === 'homestay') {
    const h = appState.homestays.find((x) => x.id === id);
    if (!h) return false;
    const guests =
      guestsParam > 0 ? Math.min(h.guestCapacity || 10, Math.max(1, guestsParam)) : 2;
    let checkOut: string | undefined;
    if (/^\d{4}-\d{2}-\d{2}$/.test(checkInParam)) {
      const dt = new Date(checkInParam);
      if (!Number.isNaN(dt.getTime())) {
        checkOut = new Date(dt.getTime() + 2 * 86400000).toISOString().slice(0, 10);
      }
    }
    startBookingFlow({
      listingId: h.id,
      listingType: 'homestay',
      listingTitle: h.name,
      ownerId: h.ownerId,
      unitPrice: h.pricePerNight,
      location: h.location,
      imageUrl: h.imageUrl,
      maxGuests: h.guestCapacity,
      defaultGuests: guests,
      defaultPromo: promoParam || undefined,
      defaultCheckIn: /^\d{4}-\d{2}-\d{2}$/.test(checkInParam) ? checkInParam : undefined,
      defaultCheckOut: checkOut,
      qrNote: noteParam || undefined,
      viaQr: true,
    });
    showToast(`Instant QR loaded for ${h.name}.`, 'success');
    return true;
  }

  const g = appState.guides.find((x) => x.id === id);
  if (!g) return false;
  const guests = guestsParam > 0 ? Math.min(10, Math.max(1, guestsParam)) : 2;
  startBookingFlow({
    listingId: g.id,
    listingType: 'guide',
    listingTitle: `Guided Tour with ${g.name}`,
    ownerId: g.ownerId,
    unitPrice: g.pricePerTour,
    location: g.location,
    imageUrl: g.imageUrl,
    maxGuests: 10,
    defaultGuests: guests,
    defaultPromo: promoParam || undefined,
    defaultCheckIn: /^\d{4}-\d{2}-\d{2}$/.test(checkInParam) ? checkInParam : undefined,
    qrNote: noteParam || undefined,
    viaQr: true,
  });
  showToast(`Instant QR loaded for Tour Guide ${g.name}.`, 'success');
  return true;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): number {
  const words = text.split(/\s+/);
  let line = '';
  let currentY = y;
  for (const word of words) {
    const testLine = line ? `${line} ${word}` : word;
    if (ctx.measureText(testLine).width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      line = word;
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, currentY);
    currentY += lineHeight;
  }
  return currentY;
}

async function downloadQrPlacardPng(params: {
  target: QrBookingTarget;
  url: string;
  guests: number;
  promo: string;
  note: string;
}) {
  const width = 760;
  const height = 980;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Unable to create export canvas.');

  // Background paper card
  ctx.fillStyle = '#F8FAF7';
  ctx.fillRect(0, 0, width, height);

  // Header band
  ctx.fillStyle = '#143D22';
  ctx.fillRect(0, 0, width, 168);

  ctx.fillStyle = '#A7F3D0';
  ctx.font = '600 18px sans-serif';
  ctx.fillText(
    params.target.listingType === 'homestay'
      ? 'SMART LOCAL TOURISM · VERIFIED ECO-HOMESTAY'
      : 'SMART LOCAL TOURISM · CERTIFIED LOCAL TOUR GUIDE',
    52,
    56
  );

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 34px Georgia, serif';
  wrapCanvasText(ctx, params.target.title, 52, 106, width - 104, 42);

  // White QR Container
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#D6D3D1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(120, 214, 520, 520, 24);
  ctx.fill();
  ctx.stroke();

  // Render QR onto offscreen canvas and draw centered
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, params.url, {
    width: 440,
    margin: 1,
    color: { dark: '#143D22', light: '#FFFFFF' },
    errorCorrectionLevel: 'M',
  });
  ctx.drawImage(qrCanvas, 160, 254, 440, 440);

  // Footer details
  ctx.fillStyle = '#1A241E';
  ctx.font = '600 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Scan to Book Instantly', width / 2, 792);

  ctx.fillStyle = '#44403C';
  ctx.font = '500 19px sans-serif';
  ctx.fillText(
    `${params.target.location}  ·  ${formatCurrency(params.target.unitPrice)} / ${params.target.unitLabel}  ·  ${params.guests} guest${params.guests > 1 ? 's' : ''} preset`,
    width / 2,
    830
  );

  if (params.promo) {
    ctx.fillStyle = '#D97736';
    ctx.font = '700 18px monospace';
    ctx.fillText(`Promo applied automatically: ${params.promo}`, width / 2, 868);
  }

  if (params.note) {
    ctx.fillStyle = '#57534E';
    ctx.font = '400 17px sans-serif';
    ctx.fillText(params.note.slice(0, 72), width / 2, 910);
  }

  ctx.fillStyle = '#78716C';
  ctx.font = '400 14px monospace';
  ctx.fillText('Direct community booking · Smart Local Tourism Business Portal', width / 2, 948);

  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  const slug = params.target.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  a.href = dataUrl;
  a.download = `instant-booking-qr-${slug || params.target.id}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function openBookingQrModal(target: QrBookingTarget) {
  const existing = document.getElementById('booking-qr-modal-backdrop');
  existing?.remove();

  const todayIso = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const typeBadge =
    target.listingType === 'homestay' ? 'Eco-Homestay Instant Booking QR' : 'Local Tour Guide Instant Booking QR';

  const backdrop = document.createElement('div');
  backdrop.id = 'booking-qr-modal-backdrop';
  backdrop.className =
    'fixed inset-0 z-[120] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto';

  backdrop.innerHTML = `
    <div role="dialog" aria-modal="true" aria-label="Instant Booking QR Code Generator" class="bg-white rounded-3xl border border-stone-200 max-w-2xl w-full overflow-hidden shadow-2xl my-auto">
      <div class="bg-[#143D22] text-white px-6 py-5 flex items-start justify-between gap-4">
        <div>
          <div class="text-xs font-medium text-emerald-200">${escapeHtml(typeBadge)}</div>
          <h3 class="font-display text-2xl font-semibold mt-0.5">${escapeHtml(target.title)}</h3>
          <p class="text-xs text-emerald-100/80 mt-0.5">
            ${escapeHtml(target.location)} · ${formatCurrency(target.unitPrice)} / ${escapeHtml(target.unitLabel)} · ${escapeHtml(target.hostLabel)}
          </p>
        </div>
        <button id="qr-modal-close" aria-label="Close modal" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white">
          Close
        </button>
      </div>

      <div class="p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        <!-- Left: Live Scannable QR Placard -->
        <div class="md:col-span-5 flex flex-col items-center text-center bg-[#F8FAF7] rounded-2xl border border-stone-200 p-5">
          <div class="bg-white p-3.5 rounded-2xl border border-stone-200 shadow-xs">
            <canvas id="booking-qr-canvas" width="220" height="220" class="block w-[200px] h-[200px]"></canvas>
          </div>
          <div class="mt-3 text-xs font-semibold text-[#1A241E]">Scan with any phone camera</div>
          <div id="qr-preset-caption" class="text-[11px] text-stone-500 mt-1 leading-relaxed"></div>
          <div class="mt-3 w-full">
            <input
              id="qr-encoded-url"
              type="text"
              readonly
              aria-label="Encoded instant booking URL"
              class="w-full px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-[10px] font-mono text-stone-600 select-all"
            />
          </div>
        </div>

        <!-- Right: Host / Traveler Preset Customization & Export Actions -->
        <div class="md:col-span-7 space-y-4 text-sm">
          <div>
            <h4 class="font-display text-lg font-semibold text-[#1A241E]">Customize QR Booking Preset</h4>
            <p class="text-xs text-stone-500 mt-0.5">
              Pre-fill guest count, preferred date, or promotional discount when guests scan this code at your homestay desk or trailhead badge.
            </p>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="qr-opt-guests" class="block text-xs font-semibold text-stone-600 mb-1">
                Default Guests (max ${target.maxGuests})
              </label>
              <input
                id="qr-opt-guests"
                type="number"
                min="1"
                max="${target.maxGuests}"
                value="${Math.min(2, target.maxGuests)}"
                class="w-full px-3 py-2 rounded-xl border border-stone-300 text-sm font-mono tabular-nums"
              />
            </div>
            <div>
              <label for="qr-opt-promo" class="block text-xs font-semibold text-stone-600 mb-1">
                Auto Promo Code
              </label>
              <select
                id="qr-opt-promo"
                class="w-full px-3 py-2 rounded-xl border border-stone-300 bg-[#F8FAF7] text-xs font-mono"
              >
                <option value="">None</option>
                ${SPECIAL_OFFERS.map(
                  (o) => `<option value="${escapeHtml(o.code)}">${escapeHtml(o.code)} (${o.discountPercent}% off)</option>`
                ).join('')}
              </select>
            </div>
          </div>

          <div>
            <label for="qr-opt-date" class="block text-xs font-semibold text-stone-600 mb-1">
              Pre-filled Date (Optional)
            </label>
            <input
              id="qr-opt-date"
              type="date"
              min="${todayIso}"
              class="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs font-mono"
            />
          </div>

          <div>
            <label for="qr-opt-note" class="block text-xs font-semibold text-stone-600 mb-1">
              Counter Card Message (Optional)
            </label>
            <input
              id="qr-opt-note"
              type="text"
              maxlength="90"
              placeholder="${target.listingType === 'homestay' ? 'Scan at veranda desk for instant stay reservation' : 'Scan trailhead badge to book guided walk'}"
              class="w-full px-3 py-2 rounded-xl border border-stone-300 text-xs"
            />
          </div>

          <div class="pt-2 flex flex-wrap gap-2">
            <button
              type="button"
              id="qr-download-png"
              class="px-4 py-2.5 rounded-xl bg-[#1E5631] hover:bg-[#143D22] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Download Printable Card (PNG)
            </button>
            <button
              type="button"
              id="qr-copy-link"
              class="px-4 py-2.5 rounded-xl border border-stone-300 hover:border-[#1E5631] text-xs font-semibold text-stone-700 transition-colors whitespace-nowrap"
            >
              Copy Booking Link
            </button>
            <button
              type="button"
              id="qr-test-scan"
              class="px-4 py-2.5 rounded-xl bg-[#D97736] hover:bg-[#c36629] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Test Instant Scan
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  const canvasEl = backdrop.querySelector('#booking-qr-canvas') as HTMLCanvasElement;
  const guestsEl = backdrop.querySelector('#qr-opt-guests') as HTMLInputElement;
  const promoEl = backdrop.querySelector('#qr-opt-promo') as HTMLSelectElement;
  const dateEl = backdrop.querySelector('#qr-opt-date') as HTMLInputElement;
  const noteEl = backdrop.querySelector('#qr-opt-note') as HTMLInputElement;
  const urlEl = backdrop.querySelector('#qr-encoded-url') as HTMLInputElement;
  const captionEl = backdrop.querySelector('#qr-preset-caption') as HTMLElement;

  const getCurrentConfig = () => {
    const guests = Math.max(1, Math.min(target.maxGuests, Number(guestsEl.value) || 2));
    const promo = promoEl.value.trim().toUpperCase();
    const checkIn = dateEl.value.trim();
    const note = noteEl.value.trim();
    const url = buildInstantBookingUrl({
      listingType: target.listingType,
      id: target.id,
      guests,
      promo,
      checkIn,
      note,
    });
    return { guests, promo, checkIn, note, url };
  };

  const renderQr = async () => {
    const cfg = getCurrentConfig();
    urlEl.value = cfg.url;
    captionEl.textContent = `${cfg.guests} guest${cfg.guests > 1 ? 's' : ''}${cfg.promo ? ` · Promo ${cfg.promo}` : ''}${cfg.checkIn ? ` · ${cfg.checkIn}` : ''}`;
    try {
      await QRCode.toCanvas(canvasEl, cfg.url, {
        width: 220,
        margin: 1,
        color: { dark: '#143D22', light: '#FFFFFF' },
        errorCorrectionLevel: 'M',
      });
    } catch {
      showToast('Unable to render QR matrix for this URL.', 'error');
    }
  };

  [guestsEl, promoEl, dateEl, noteEl].forEach((el) => {
    el.addEventListener('input', () => {
      renderQr().catch(() => {});
    });
    el.addEventListener('change', () => {
      renderQr().catch(() => {});
    });
  });

  backdrop.querySelector('#qr-download-png')?.addEventListener('click', async () => {
    const cfg = getCurrentConfig();
    try {
      await downloadQrPlacardPng({
        target,
        url: cfg.url,
        guests: cfg.guests,
        promo: cfg.promo,
        note: cfg.note,
      });
      showToast('Printable QR booking card downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download failed.', 'error');
    }
  });

  backdrop.querySelector('#qr-copy-link')?.addEventListener('click', async () => {
    const cfg = getCurrentConfig();
    try {
      await navigator.clipboard.writeText(cfg.url);
      showToast('Instant booking QR link copied to clipboard.', 'success');
    } catch {
      showToast('Clipboard permission blocked; copy directly from the URL box.', 'info');
    }
  });

  backdrop.querySelector('#qr-test-scan')?.addEventListener('click', () => {
    const cfg = getCurrentConfig();
    cleanup();
    const search = new URL(cfg.url).search;
    applyInstantBookingFromUrl(search);
  });

  const cleanup = () => {
    window.removeEventListener('keydown', onKey);
    backdrop.remove();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') cleanup();
  };

  backdrop.querySelector('#qr-modal-close')?.addEventListener('click', cleanup);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) cleanup();
  });
  window.addEventListener('keydown', onKey);

  document.body.appendChild(backdrop);
  renderQr().catch(() => {});
}
