import {
  convertCurrency,
  formatCurrencyCode,
  getPortalDisplayCurrency,
} from '../services/currencyService.ts';

export function escapeHtml(input: unknown): string {
  return String(input ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatCurrency(usdAmount: number, explicitCurrencyCode?: string): string {
  const code = explicitCurrencyCode || getPortalDisplayCurrency();
  const val = code === 'USD' ? Number(usdAmount) || 0 : convertCurrency(usdAmount, 'USD', code);
  return formatCurrencyCode(val, code, code === 'USD' || code === 'INR' || code === 'JPY' || code === 'KRW' ? 0 : 2);
}

export function renderStars(rating: number): string {
  const full = Math.round(Math.max(0, Math.min(5, rating)));
  return '★'.repeat(full) + '☆'.repeat(5 - full);
}

export function statusColorClass(status: string): string {
  switch (status) {
    case 'confirmed':
    case 'approved':
    case 'completed':
    case 'test_recorded':
    case 'resolved':
      return 'text-[#1E5631] bg-[#1E5631]/10 border-[#1E5631]/20';
    case 'pending':
    case 'test_pending':
    case 'open':
      return 'text-[#8C5214] bg-[#D97736]/12 border-[#D97736]/25';
    case 'cancelled':
    case 'rejected':
    case 'refunded':
      return 'text-rose-800 bg-rose-50 border-rose-200';
    default:
      return 'text-stone-700 bg-stone-100 border-stone-200';
  }
}

export const GOOGLE_LOGO_SVG = `
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
    <path fill="#4285F4" d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615Z"/>
    <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18Z"/>
    <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332Z"/>
    <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58Z"/>
  </svg>
`;

export function showToast(message: string, variant: 'success' | 'error' | 'info' = 'info') {
  let stack = document.getElementById('portal-toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'portal-toast-stack';
    stack.className = 'fixed bottom-5 right-5 z-[110] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0';
    document.body.appendChild(stack);
  }

  const palette =
    variant === 'success'
      ? 'bg-[#143D22] text-white border-emerald-700'
      : variant === 'error'
        ? 'bg-rose-900 text-white border-rose-700'
        : 'bg-[#1F2922] text-white border-stone-700';

  const el = document.createElement('div');
  el.className = `pointer-events-auto rounded-xl border px-4 py-3 text-sm shadow-lg transition-opacity duration-200 ${palette}`;
  el.textContent = message;
  stack.appendChild(el);

  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 220);
  }, 4200);
}

export function openConfirmModal(params: {
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
}): Promise<boolean> {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className =
      'fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4';
    const confirmTone =
      params.tone === 'danger'
        ? 'bg-rose-700 hover:bg-rose-800 text-white'
        : 'bg-[#1E5631] hover:bg-[#143D22] text-white';

    backdrop.innerHTML = `
      <div role="dialog" aria-modal="true" class="bg-white rounded-2xl border border-stone-200 max-w-md w-full p-6 shadow-2xl">
        <h3 class="font-display text-xl font-semibold text-[#1A241E]">${escapeHtml(params.title)}</h3>
        <p class="text-sm text-stone-600 mt-2 leading-relaxed">${escapeHtml(params.description)}</p>
        <div class="mt-6 flex items-center justify-end gap-2.5">
          <button id="modal-cancel-btn" class="px-4 py-2 rounded-xl border border-stone-300 text-sm font-medium text-stone-700 hover:bg-stone-50">
            ${escapeHtml(params.cancelLabel || 'Cancel')}
          </button>
          <button id="modal-confirm-btn" class="px-4 py-2 rounded-xl text-sm font-semibold ${confirmTone}">
            ${escapeHtml(params.confirmLabel || 'Confirm')}
          </button>
        </div>
      </div>
    `;

    const cleanup = (val: boolean) => {
      backdrop.remove();
      resolve(val);
    };

    backdrop.querySelector('#modal-cancel-btn')?.addEventListener('click', () => cleanup(false));
    backdrop.querySelector('#modal-confirm-btn')?.addEventListener('click', () => cleanup(true));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) cleanup(false);
    });
    document.body.appendChild(backdrop);
  });
}

export function readFileAsBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      resolve({ base64, mimeType: file.type || 'application/octet-stream' });
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}
