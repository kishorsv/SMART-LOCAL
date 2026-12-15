import { setOptions, importLibrary } from '@googlemaps/js-api-loader';

const QUOTA_HELP_URL =
  'https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors';

let quotaDefenseInstalled = false;
let mapsOptionsConfigured = false;
let quotaBannerVisible = false;

export function showMapsQuotaBanner(detail?: string) {
  if (quotaBannerVisible) return;
  quotaBannerVisible = true;
  const root = document.getElementById('gmp-quota-banner-root');
  if (!root) return;
  root.innerHTML = `
    <div role="alert" class="sticky top-0 z-[100] w-full bg-amber-50 border-b border-amber-300 text-amber-950 px-4 py-2.5 text-sm shadow-xs">
      <div class="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2">
          <span class="inline-block w-2 h-2 rounded-full bg-amber-500 shrink-0"></span>
          <span>
            <strong>Google Maps Platform free demo quota or key limit reached.</strong>
            ${detail ? `(${detail}) ` : ''}Interactive map tiles or route queries may pause temporarily.
            <a href="${QUOTA_HELP_URL}" target="_blank" rel="noopener noreferrer" class="underline font-semibold text-amber-900 hover:text-amber-700 ml-1">
              Learn how to attach your own Google Cloud Maps key
            </a>
          </span>
        </div>
        <button id="dismiss-gmp-banner" class="text-xs font-semibold px-2.5 py-1 rounded border border-amber-400 hover:bg-amber-100">
          Dismiss
        </button>
      </div>
    </div>
  `;
  const btn = document.getElementById('dismiss-gmp-banner');
  btn?.addEventListener('click', () => {
    root.innerHTML = '';
    quotaBannerVisible = false;
  });
}

export function registerMapsQuotaDefense() {
  if (quotaDefenseInstalled || typeof window === 'undefined') return;
  quotaDefenseInstalled = true;

  (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
    showMapsQuotaBanner('Authentication or quota failure');
  };

  const originalError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      const joined = args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ');
      if (
        joined.includes('OverQuotaMapError') ||
        joined.includes('QuotaExceededError') ||
        joined.includes('RESOURCE_EXHAUSTED')
      ) {
        showMapsQuotaBanner('Demo key daily quota exceeded');
      }
    } catch {
      // ignore console inspection errors
    }
    originalError(...args);
  };
}

function checkQuotaException(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('OVER_QUERY_LIMIT') || msg.includes('Quota')) {
    showMapsQuotaBanner('API rate/quota limit');
  }
}

export function isMapsKeyAvailable(): boolean {
  const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  return Boolean(key && String(key).trim().length > 5);
}

function ensureMapsConfigured(): string {
  const apiKey = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('VITE_GOOGLE_MAPS_API_KEY is not configured in the environment.');
  }
  if (!mapsOptionsConfigured) {
    setOptions({
      key: apiKey,
      v: 'weekly',
      internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
    } as Parameters<typeof setOptions>[0]);
    mapsOptionsConfigured = true;
  }
  return apiKey;
}

export interface MapMarkerSpec {
  id: string;
  title: string;
  subtitle: string;
  category: 'destination' | 'homestay' | 'guide' | 'experience';
  lat: number;
  lng: number;
  priceLabel?: string;
}

export interface TourismMapController {
  map: google.maps.Map;
  focusPoint: (lat: number, lng: number, zoom?: number) => void;
  computeRouteBetween: (
    origin: { lat: number; lng: number },
    destination: { lat: number; lng: number }
  ) => Promise<{ distanceText: string; durationText: string }>;
  searchNearbyPlaces: (
    center: { lat: number; lng: number },
    includedTypes?: string[]
  ) => Promise<Array<{ name: string; address: string; rating?: number; lat?: number; lng?: number }>>;
  destroy: () => void;
}

export async function mountTourismMap(
  container: HTMLElement,
  markers: MapMarkerSpec[],
  onSelectMarker?: (spec: MapMarkerSpec) => void
): Promise<TourismMapController> {
  registerMapsQuotaDefense();
  ensureMapsConfigured();

  try {
    const mapsLib = (await importLibrary('maps')) as google.maps.MapsLibrary;
    const markerLib = (await importLibrary('marker')) as google.maps.MarkerLibrary;

    const initialCenter = markers[0]
      ? { lat: markers[0].lat, lng: markers[0].lng }
      : { lat: 11.6854, lng: 76.132 };

    const map = new mapsLib.Map(container, {
      center: initialCenter,
      zoom: 9,
      mapId: 'DEMO_MAP_ID',
      mapTypeControl: true,
      streetViewControl: false,
      fullscreenControl: true,
    });

    const infoWindow = new mapsLib.InfoWindow();
    const activeMarkers: google.maps.marker.AdvancedMarkerElement[] = [];
    let activePolyline: google.maps.Polyline | null = null;

    const colorMap: Record<MapMarkerSpec['category'], { bg: string; border: string }> = {
      destination: { bg: '#1E5631', border: '#12381F' },
      homestay: { bg: '#6B4F3B', border: '#4A3526' },
      guide: { bg: '#D97736', border: '#A8561F' },
      experience: { bg: '#2B6CB0', border: '#1E4E8C' },
    };

    for (const spec of markers) {
      const palette = colorMap[spec.category];
      const pin = new markerLib.PinElement({
        background: palette.bg,
        borderColor: palette.border,
        glyphColor: '#FFFFFF',
      });

      const marker = new markerLib.AdvancedMarkerElement({
        map,
        position: { lat: spec.lat, lng: spec.lng },
        title: spec.title,
        content: pin,
      });

      marker.addListener('gmp-click', () => {
        const safeTitle = spec.title.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const safeSub = spec.subtitle.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        infoWindow.setContent(`
          <div style="font-family: 'Plus Jakarta Sans', sans-serif; color:#1A241E; padding:4px 2px; max-width:220px;">
            <div style="font-size:11px; text-transform:uppercase; letter-spacing:0.06em; color:#6B4F3B; font-weight:600;">${spec.category}</div>
            <div style="font-size:14px; font-weight:700; margin-top:2px;">${safeTitle}</div>
            <div style="font-size:12px; color:#4A594F; margin-top:2px;">${safeSub}</div>
            ${spec.priceLabel ? `<div style="font-size:12px; font-weight:600; color:#1E5631; margin-top:4px;">${spec.priceLabel}</div>` : ''}
          </div>
        `);
        infoWindow.open({ anchor: marker, map });
        onSelectMarker?.(spec);
      });

      activeMarkers.push(marker);
    }

    const computeRouteBetween = async (
      origin: { lat: number; lng: number },
      destination: { lat: number; lng: number }
    ) => {
      try {
        const routesLib = (await importLibrary('routes')) as unknown as {
          Route: {
            computeRoutes: (req: Record<string, unknown>) => Promise<{
              routes?: Array<{
                distanceMeters?: number;
                durationMillis?: number;
                path?: google.maps.LatLng[];
                createPolylines?: () => google.maps.Polyline[];
              }>;
            }>;
          };
        };

        const result = await routesLib.Route.computeRoutes({
          origin,
          destination,
          travelMode: 'DRIVE',
          fields: ['path', 'distanceMeters', 'durationMillis'],
        });

        const route = result.routes?.[0];
        if (!route) {
          throw new Error('No drivable route found between these coordinates.');
        }

        if (activePolyline) {
          activePolyline.setMap(null);
          activePolyline = null;
        }

        if (route.path && route.path.length > 0) {
          activePolyline = new mapsLib.Polyline({
            path: route.path,
            geodesic: true,
            strokeColor: '#1E5631',
            strokeOpacity: 0.9,
            strokeWeight: 5,
            map,
          });
          const bounds = new google.maps.LatLngBounds();
          for (const pt of route.path) bounds.extend(pt);
          map.fitBounds(bounds, 48);
        } else if (route.createPolylines) {
          const lines = route.createPolylines();
          lines.forEach((l) => l.setMap(map));
          activePolyline = lines[0] || null;
        }

        const km = route.distanceMeters ? `${(route.distanceMeters / 1000).toFixed(1)} km` : 'N/A';
        const mins = route.durationMillis ? Math.round(route.durationMillis / 60000) : 0;
        const hrs = Math.floor(mins / 60);
        const remMins = mins % 60;
        const durationText = hrs > 0 ? `${hrs}h ${remMins}m` : `${mins} min`;

        return { distanceText: km, durationText };
      } catch (err) {
        checkQuotaException(err);
        throw err;
      }
    };

    const searchNearbyPlaces = async (
      center: { lat: number; lng: number },
      includedTypes: string[] = ['restaurant', 'tourist_attraction', 'cafe']
    ) => {
      try {
        const placesLib = (await importLibrary('places')) as unknown as {
          Place: {
            searchNearby: (req: Record<string, unknown>) => Promise<{
              places?: Array<{
                displayName?: string;
                formattedAddress?: string;
                rating?: number;
                location?: { lat: () => number; lng: () => number };
              }>;
            }>;
          };
        };

        const { places } = await placesLib.Place.searchNearby({
          fields: ['displayName', 'formattedAddress', 'rating', 'location'],
          locationRestriction: {
            center,
            radius: 15000,
          },
          includedPrimaryTypes: includedTypes,
          maxResultCount: 6,
        });

        return (places || []).map((p) => ({
          name: p.displayName || 'Local Place',
          address: p.formattedAddress || 'Nearby area',
          rating: p.rating,
          lat: p.location?.lat(),
          lng: p.location?.lng(),
        }));
      } catch (err) {
        checkQuotaException(err);
        throw err;
      }
    };

    return {
      map,
      focusPoint: (lat: number, lng: number, zoom = 12) => {
        map.panTo({ lat, lng });
        map.setZoom(zoom);
      },
      computeRouteBetween,
      searchNearbyPlaces,
      destroy: () => {
        if (activePolyline) activePolyline.setMap(null);
        for (const m of activeMarkers) m.map = null;
        infoWindow.close();
      },
    };
  } catch (err) {
    checkQuotaException(err);
    throw err;
  }
}
