import type { Store, UserSettings } from '../types';

export interface LatLng {
  lat: number;
  lng: number;
}

/** 直線距離を道路距離らしく補正する係数（概算用） */
const ROAD_FACTOR = 1.3;

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface TravelEstimate {
  /** 概算の走行距離（km）。基準地点→各店舗→基準地点の順に回る前提 */
  distanceKm: number;
  /** 概算のガソリン代（円） */
  costYen: number;
}

/**
 * 基準地点から店舗群を回って戻る移動費を見積もる。
 * 基準地点・いずれかの店舗の緯度経度、燃費、ガソリン単価のどれか欠けたら null。
 */
export function estimateTravel(storeIds: string[], stores: Store[], settings: UserSettings): TravelEstimate | null {
  const { baseLocation, fuelEfficiencyKmPerL, fuelPricePerL } = settings;
  if (baseLocation.lat === null || baseLocation.lng === null) return null;
  if (!fuelEfficiencyKmPerL || fuelEfficiencyKmPerL <= 0) return null;
  if (!fuelPricePerL || fuelPricePerL <= 0) return null;
  if (storeIds.length === 0) return null;

  const points: LatLng[] = [];
  for (const id of storeIds) {
    const store = stores.find((s) => s.storeId === id);
    if (!store || store.lat === null || store.lng === null) return null;
    points.push({ lat: store.lat, lng: store.lng });
  }

  const base: LatLng = { lat: baseLocation.lat, lng: baseLocation.lng };
  let straightKm = 0;
  let prev = base;
  for (const point of points) {
    straightKm += haversineKm(prev, point);
    prev = point;
  }
  straightKm += haversineKm(prev, base);

  const distanceKm = Math.round(straightKm * ROAD_FACTOR * 10) / 10;
  const costYen = Math.round((distanceKm / fuelEfficiencyKmPerL) * fuelPricePerL);
  return { distanceKm, costYen };
}
