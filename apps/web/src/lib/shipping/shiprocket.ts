/**
 * Shiprocket Courier & Shipping Adapter (REST API v2)
 *
 * Capabilities:
 * - Bearer token authentication & 9-day caching via SHIPROCKET_EMAIL + SHIPROCKET_PASSWORD
 * - Pincode serviceability & freight rate checks (with Surface-only option for LiPo batteries)
 * - Adhoc order creation (POST /v1/external/orders/create/adhoc)
 * - AWB assignment & shipping label PDF generation
 * - Real-time AWB tracking + webhook status normalization
 */

import { DEFAULT_COURIER_FALLBACK_FREIGHT_PAISE } from './constants';

const SHIPROCKET_BASE_URL = 'https://apiv2.shiprocket.in/v1/external';
const TOKEN_TTL_MS = 9 * 24 * 60 * 60 * 1000; // Shiprocket tokens remain valid for 10 days; refresh at 9 days

interface TokenCache {
  token: string;
  expiresAt: number;
}

let memoryTokenCache: TokenCache | null = null;

export interface PincodeServiceabilityResult {
  isServiceable: boolean;
  pincode: string;
  city: string;
  state: string;
  estimatedDays: { min: number; max: number };
  courierName: string;
  freightChargePaise: number;
  codAvailable: boolean;
  surfaceOnly?: boolean;
}

export interface AwbTrackingResult {
  awbCode: string;
  courierName: string;
  currentStatus: 'Confirmed' | 'Packed' | 'Shipped' | 'Out for Delivery' | 'Delivered';
  location: string;
  trackingUrl: string;
  updatedAt: string;
}

export interface ShiprocketOrderInput {
  orderNumber: string;
  createdAt: Date;
  paymentMethod: 'cod' | 'razorpay';
  subtotalPaise: number;
  discountPaise?: number;
  shippingAddress: {
    fullName?: string;
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    pincode?: string;
    phone?: string;
    email?: string;
  };
  billingAddress?: {
    fullName?: string;
    line1?: string;
    line2?: string;
    city?: string;
    state?: string;
    pincode?: string;
    phone?: string;
    email?: string;
  };
  guestEmail?: string;
  items: Array<{
    product_name: string;
    sku: string;
    quantity: number;
    unit_price: number; // paise
    hsn_code?: string;
  }>;
  weightKg?: number;
  dimensionsCm?: { length: number; breadth: number; height: number };
}

export interface ShiprocketCreateOrderResult {
  success: boolean;
  shiprocketOrderId?: number;
  shipmentId?: number;
  status?: string;
  awbCode?: string;
  courierName?: string;
  error?: string;
}

export interface ShiprocketAwbResult {
  success: boolean;
  awbCode?: string;
  courierName?: string;
  courierCompanyId?: number;
  error?: string;
}

export interface ShiprocketLabelResult {
  success: boolean;
  labelUrl?: string;
  error?: string;
}

export function isShiprocketConfigured(): boolean {
  return Boolean(
    process.env.SHIPROCKET_API_TOKEN ||
      (process.env.SHIPROCKET_EMAIL && process.env.SHIPROCKET_PASSWORD)
  );
}

function getPickupPincode(): string {
  return (process.env.SHIPROCKET_PICKUP_PINCODE || '641107').trim();
}

function getPickupLocation(): string {
  return (process.env.SHIPROCKET_PICKUP_LOCATION || 'Primary').trim();
}

/**
 * Authenticates against Shiprocket REST API and caches the Bearer token.
 */
export async function getShiprocketToken(forceRefresh = false): Promise<string | null> {
  const staticToken = process.env.SHIPROCKET_API_TOKEN?.trim();
  if (staticToken && !forceRefresh) {
    return staticToken;
  }

  if (!forceRefresh && memoryTokenCache && Date.now() < memoryTokenCache.expiresAt) {
    return memoryTokenCache.token;
  }

  const email = process.env.SHIPROCKET_EMAIL?.trim();
  const password = process.env.SHIPROCKET_PASSWORD?.trim();
  if (!email || !password) {
    return null;
  }

  try {
    const res = await fetch(`${SHIPROCKET_BASE_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.error(`[Shiprocket Auth] Failed HTTP ${res.status}: ${errText.slice(0, 200)}`);
      return null;
    }

    const data = (await res.json()) as { token?: string };
    if (!data.token) {
      console.error('[Shiprocket Auth] Token missing in login response');
      return null;
    }

    memoryTokenCache = {
      token: data.token,
      expiresAt: Date.now() + TOKEN_TTL_MS,
    };
    return data.token;
  } catch (err) {
    console.error('[Shiprocket Auth] Request error:', err);
    return null;
  }
}

/**
 * Authenticated fetch wrapper with single automatic retry on 401 token expiry.
 */
async function shiprocketRequest(
  endpoint: string,
  options: RequestInit = {}
): Promise<Response | null> {
  let token = await getShiprocketToken(false);
  if (!token) return null;

  const makeCall = (bearer: string) =>
    fetch(`${SHIPROCKET_BASE_URL}${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
        Authorization: `Bearer ${bearer}`,
      },
    });

  let response = await makeCall(token);
  if (response.status === 401) {
    token = await getShiprocketToken(true);
    if (!token) return response;
    response = await makeCall(token);
  }
  return response;
}

function isValidGeoLabel(val?: string | null): val is string {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return lower !== 'na' && lower !== 'n/a' && lower !== 'india' && lower !== 'unknown';
}

function resolveIndianPostalRegion(pincode: string): { city: string; state: string } {
  const prefixNum = parseInt(pincode.substring(0, 2), 10);
  if (prefixNum >= 60 && prefixNum <= 64) {
    return {
      state: 'Tamil Nadu',
      city: prefixNum === 64 ? 'Coimbatore' : prefixNum === 60 ? 'Chennai' : 'Tamil Nadu',
    };
  }
  if (prefixNum >= 56 && prefixNum <= 59) {
    return { state: 'Karnataka', city: prefixNum === 56 ? 'Bengaluru' : 'Karnataka' };
  }
  if (prefixNum >= 67 && prefixNum <= 69) {
    return { state: 'Kerala', city: 'Kerala' };
  }
  if (prefixNum >= 50 && prefixNum <= 53) {
    return {
      state: prefixNum <= 50 ? 'Telangana' : 'Andhra Pradesh',
      city: prefixNum === 50 ? 'Hyderabad' : 'Andhra Pradesh',
    };
  }
  if (prefixNum >= 40 && prefixNum <= 44) {
    return { state: 'Maharashtra', city: prefixNum === 40 ? 'Mumbai' : 'Maharashtra' };
  }
  if (prefixNum >= 11 && prefixNum <= 13) {
    return { state: prefixNum === 11 ? 'Delhi' : 'Haryana', city: 'Delhi NCR' };
  }
  if (prefixNum >= 36 && prefixNum <= 39) {
    return { state: 'Gujarat', city: 'Gujarat' };
  }
  if (prefixNum >= 70 && prefixNum <= 74) {
    return { state: 'West Bengal', city: prefixNum === 70 ? 'Kolkata' : 'West Bengal' };
  }
  if (prefixNum >= 20 && prefixNum <= 28) {
    return { state: 'Uttar Pradesh', city: 'Uttar Pradesh' };
  }
  return { state: 'Tamil Nadu', city: 'Regional Hub' };
}

/**
 * Check pincode serviceability and shipping rate via Shiprocket API or fallback.
 */
export async function checkPincodeServiceability(
  deliveryPincode: string,
  weightGrams = 500,
  isCod = false,
  surfaceOnly = false
): Promise<PincodeServiceabilityResult> {
  const cleanedPincode = deliveryPincode.trim();

  if (!/^\d{6}$/.test(cleanedPincode)) {
    return {
      isServiceable: false,
      pincode: cleanedPincode,
      city: 'Unknown',
      state: 'Unknown',
      estimatedDays: { min: 0, max: 0 },
      courierName: 'N/A',
      freightChargePaise: 0,
      codAvailable: false,
      surfaceOnly,
    };
  }

  const postalFallback = resolveIndianPostalRegion(cleanedPincode);

  if (isShiprocketConfigured()) {
    try {
      const pickupPostcode = getPickupPincode();
      const weightKg = Math.max(0.5, weightGrams / 1000);
      const [response, postcodeRes] = await Promise.all([
        shiprocketRequest(
          `/courier/serviceability/?pickup_postcode=${encodeURIComponent(pickupPostcode)}&delivery_postcode=${encodeURIComponent(cleanedPincode)}&weight=${weightKg}&cod=${isCod ? 1 : 0}`
        ),
        shiprocketRequest(`/open/postcode/details?postcode=${encodeURIComponent(cleanedPincode)}`).catch(
          () => null
        ),
      ]);

      let resolvedCity: string | undefined;
      let resolvedState: string | undefined;
      if (postcodeRes && postcodeRes.ok) {
        const pcData = (await postcodeRes.json().catch(() => null)) as {
          postcode_details?: { city?: string; state?: string };
        } | null;
        if (isValidGeoLabel(pcData?.postcode_details?.city)) {
          resolvedCity = pcData!.postcode_details!.city!.trim();
        }
        if (isValidGeoLabel(pcData?.postcode_details?.state)) {
          resolvedState = pcData!.postcode_details!.state!.trim();
        }
      }

      if (response && response.ok) {
        const data = (await response.json()) as {
          data?: {
            city?: string;
            state?: string;
            available_courier_companies?: Array<{
              courier_name?: string;
              city?: string;
              state?: string;
              estimated_delivery_days?: number | string;
              etd_min?: number | string;
              etd_max?: number | string;
              rate?: number;
              cod?: number | boolean;
              is_surface?: boolean;
              mode?: number;
            }>;
          };
        };

        const companies = data.data?.available_courier_companies || [];
        const filteredCompanies = surfaceOnly
          ? companies.filter(
              (c) =>
                c.is_surface === true ||
                c.mode === 0 ||
                (c.courier_name || '').toLowerCase().includes('surface')
            )
          : companies;

        const recommendedCourier = filteredCompanies[0] || companies[0];

        if (recommendedCourier) {
          const finalCity =
            resolvedCity ||
            (isValidGeoLabel(recommendedCourier.city) ? recommendedCourier.city!.trim() : undefined) ||
            (isValidGeoLabel(data.data?.city) ? data.data!.city!.trim() : undefined) ||
            postalFallback.city;

          const finalState =
            resolvedState ||
            (isValidGeoLabel(recommendedCourier.state) ? recommendedCourier.state!.trim() : undefined) ||
            (isValidGeoLabel(data.data?.state) ? data.data!.state!.trim() : undefined) ||
            postalFallback.state;

          const estDaysNum = Number(recommendedCourier.estimated_delivery_days);
          const minDays =
            Number(recommendedCourier.etd_min) ||
            (Number.isFinite(estDaysNum) && estDaysNum > 0 ? estDaysNum : surfaceOnly ? 3 : 2);
          const maxDays =
            Number(recommendedCourier.etd_max) ||
            (Number.isFinite(estDaysNum) && estDaysNum > 0
              ? estDaysNum + 1
              : surfaceOnly
              ? 6
              : 4);

          return {
            isServiceable: true,
            pincode: cleanedPincode,
            city: finalCity,
            state: finalState,
            estimatedDays: {
              min: minDays,
              max: Math.max(minDays, maxDays),
            },
            courierName: recommendedCourier.courier_name || 'Express Courier',
            freightChargePaise: Math.round(
              (Number(recommendedCourier.rate) || DEFAULT_COURIER_FALLBACK_FREIGHT_PAISE / 100) * 100
            ),
            codAvailable: false, // TTRC Store operates strictly prepaid (no Cash on Delivery)
            surfaceOnly,
          };
        }
      }
    } catch (err) {
      console.warn('[Shiprocket API Warning] Falling back to offline rate calculator:', err);
    }
  }

  // Fallback Serviceability Engine (Tamil Nadu / Pan-India)
  const isTN = cleanedPincode.startsWith('6');

  return {
    isServiceable: true,
    pincode: cleanedPincode,
    city: postalFallback.city,
    state: postalFallback.state,
    estimatedDays: isTN ? { min: 1, max: 3 } : { min: 3, max: 5 },
    courierName: surfaceOnly ? 'Shiprocket Surface' : 'Shiprocket Express',
    freightChargePaise: DEFAULT_COURIER_FALLBACK_FREIGHT_PAISE,
    codAvailable: false,
    surfaceOnly,
  };
}

function splitName(fullName?: string): { firstName: string; lastName: string } {
  const clean = (fullName || 'TTRC Customer').trim();
  const parts = clean.split(/\s+/);
  return {
    firstName: parts[0] || 'Customer',
    lastName: parts.slice(1).join(' ') || '.',
  };
}

function formatShiprocketDate(date: Date): string {
  const d = new Date(date);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Push a store order to Shiprocket (`POST /v1/external/orders/create/adhoc`).
 */
export async function createShiprocketOrder(
  input: ShiprocketOrderInput
): Promise<ShiprocketCreateOrderResult> {
  if (!isShiprocketConfigured()) {
    return {
      success: false,
      error: 'Shiprocket credentials (SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD) are not configured.',
    };
  }

  try {
    const shipName = splitName(input.shippingAddress.fullName);
    const billAddr = input.billingAddress || input.shippingAddress;
    const billName = splitName(billAddr.fullName || input.shippingAddress.fullName);

    const shipPhone = String(input.shippingAddress.phone || '').replace(/\D/g, '').slice(-10);
    const billPhone = String(billAddr.phone || shipPhone).replace(/\D/g, '').slice(-10) || shipPhone;
    const email =
      input.shippingAddress.email ||
      billAddr.email ||
      input.guestEmail ||
      'orders@ttrc.store';

    const payload = {
      order_id: input.orderNumber,
      order_date: formatShiprocketDate(input.createdAt),
      pickup_location: getPickupLocation(),
      billing_customer_name: billName.firstName,
      billing_last_name: billName.lastName,
      billing_address: billAddr.line1 || input.shippingAddress.line1 || 'Address Provided',
      billing_address_2: billAddr.line2 || input.shippingAddress.line2 || '',
      billing_city: billAddr.city || input.shippingAddress.city || 'Coimbatore',
      billing_pincode: billAddr.pincode || input.shippingAddress.pincode || '641107',
      billing_state: billAddr.state || input.shippingAddress.state || 'Tamil Nadu',
      billing_country: 'India',
      billing_email: email,
      billing_phone: billPhone,
      shipping_is_billing: true,
      shipping_customer_name: shipName.firstName,
      shipping_last_name: shipName.lastName,
      shipping_address: input.shippingAddress.line1 || 'Address Provided',
      shipping_address_2: input.shippingAddress.line2 || '',
      shipping_city: input.shippingAddress.city || 'Coimbatore',
      shipping_pincode: input.shippingAddress.pincode || '641107',
      shipping_country: 'India',
      shipping_state: input.shippingAddress.state || 'Tamil Nadu',
      shipping_email: email,
      shipping_phone: shipPhone,
      order_items: input.items.map((item) => ({
        name: item.product_name.slice(0, 120),
        sku: item.sku.slice(0, 60),
        units: item.quantity,
        selling_price: Math.max(0, Number((item.unit_price / 100).toFixed(2))),
        hsn: item.hsn_code || '8542',
      })),
      payment_method: input.paymentMethod === 'cod' ? 'COD' : 'Prepaid',
      sub_total: Math.max(1, Number((input.subtotalPaise / 100).toFixed(2))),
      total_discount: Number(((input.discountPaise || 0) / 100).toFixed(2)),
      length: input.dimensionsCm?.length ?? 20,
      breadth: input.dimensionsCm?.breadth ?? 15,
      height: input.dimensionsCm?.height ?? 10,
      weight: input.weightKg ?? 0.5,
    };

    const res = await shiprocketRequest('/orders/create/adhoc', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    if (!res) {
      return { success: false, error: 'Unable to authenticate with Shiprocket API.' };
    }

    const data = (await res.json().catch(() => ({}))) as {
      order_id?: number;
      shipment_id?: number;
      status?: string;
      awb_code?: string;
      courier_name?: string;
      message?: string;
      errors?: Record<string, string[]>;
    };

    if (!res.ok || !data.order_id) {
      const detail = data.errors ? JSON.stringify(data.errors) : data.message || `HTTP ${res.status}`;
      return { success: false, error: `Shiprocket order creation failed: ${detail}` };
    }

    return {
      success: true,
      shiprocketOrderId: data.order_id,
      shipmentId: data.shipment_id,
      status: data.status,
      awbCode: data.awb_code || undefined,
      courierName: data.courier_name || undefined,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Unexpected Shiprocket API error',
    };
  }
}

/**
 * Assign a courier AWB to a Shiprocket shipment (`POST /v1/external/courier/assign/awb`).
 */
export async function assignShiprocketAwb(
  shipmentId: number,
  courierId?: number
): Promise<ShiprocketAwbResult> {
  try {
    const res = await shiprocketRequest('/courier/assign/awb', {
      method: 'POST',
      body: JSON.stringify({
        shipment_id: shipmentId,
        ...(courierId ? { courier_id: courierId } : {}),
      }),
    });

    if (!res) {
      return { success: false, error: 'Shiprocket authentication unavailable.' };
    }

    const json = (await res.json().catch(() => ({}))) as {
      awb_assign_status?: number;
      response?: {
        data?: {
          awb_code?: string;
          courier_name?: string;
          courier_company_id?: number;
        };
      };
      message?: string;
    };

    const awbData = json.response?.data;
    if (!res.ok || !awbData?.awb_code) {
      return {
        success: false,
        error: json.message || `Failed to assign AWB (HTTP ${res.status})`,
      };
    }

    return {
      success: true,
      awbCode: awbData.awb_code,
      courierName: awbData.courier_name,
      courierCompanyId: awbData.courier_company_id,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to assign Shiprocket AWB',
    };
  }
}

/**
 * Generate printable shipping label PDF URL (`POST /v1/external/courier/generate/label`).
 */
export async function generateShiprocketLabel(
  shipmentId: number
): Promise<ShiprocketLabelResult> {
  try {
    const res = await shiprocketRequest('/courier/generate/label', {
      method: 'POST',
      body: JSON.stringify({ shipment_id: [shipmentId] }),
    });

    if (!res) {
      return { success: false, error: 'Shiprocket authentication unavailable.' };
    }

    const json = (await res.json().catch(() => ({}))) as {
      label_url?: string;
      message?: string;
    };

    if (!res.ok || !json.label_url) {
      return {
        success: false,
        error: json.message || `Failed to generate label (HTTP ${res.status})`,
      };
    }

    return {
      success: true,
      labelUrl: json.label_url,
    };
  } catch (err: unknown) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to generate Shiprocket label',
    };
  }
}

/**
 * Maps Shiprocket tracking status strings / IDs to TTRC Order statuses.
 */
export function mapShiprocketStatusToOrderStatus(
  rawStatus?: string | null,
  statusId?: number | null
): 'processing' | 'shipped' | 'delivered' | 'cancelled' | 'returned' | null {
  const status = (rawStatus || '').trim().toUpperCase();

  // Numeric Shiprocket status IDs fallback
  if (statusId === 7 || status === 'DELIVERED') {
    return 'delivered';
  }
  if (statusId === 8 || status === 'CANCELED' || status === 'CANCELLED') {
    return 'cancelled';
  }
  if (
    statusId === 9 ||
    statusId === 10 ||
    status.includes('RTO DELIVERED') ||
    status.includes('RTO IN TRANSIT') ||
    status.includes('RETURNED')
  ) {
    return 'returned';
  }
  if (
    statusId === 6 ||
    statusId === 17 ||
    statusId === 18 ||
    statusId === 19 ||
    statusId === 20 ||
    statusId === 38 ||
    status.includes('SHIPPED') ||
    status.includes('PICKED UP') ||
    status.includes('IN TRANSIT') ||
    status.includes('OUT FOR DELIVERY') ||
    status.includes('REACHED AT DESTINATION') ||
    status.includes('DISPATCHED')
  ) {
    return 'shipped';
  }
  if (
    status === 'NEW' ||
    status === 'READY TO SHIP' ||
    status === 'PICKUP SCHEDULED' ||
    status === 'AWB ASSIGNED' ||
    status === 'LABEL GENERATED' ||
    status === 'MANIFEST GENERATED'
  ) {
    return 'processing';
  }

  return null;
}

/**
 * Fetch tracking details by AWB code (live Shiprocket API with offline fallback).
 */
export async function getAwbTrackingDetails(awbCode: string): Promise<AwbTrackingResult> {
  if (isShiprocketConfigured()) {
    try {
      const res = await shiprocketRequest(`/courier/track/awb/${encodeURIComponent(awbCode)}`);
      if (res && res.ok) {
        const json = (await res.json()) as {
          tracking_data?: {
            shipment_track?: Array<{
              courier_name?: string;
              current_status?: string;
              destination?: string;
              updated_time_stamp?: string;
            }>;
          };
        };
        const track = json.tracking_data?.shipment_track?.[0];
        if (track) {
          const mapped = mapShiprocketStatusToOrderStatus(track.current_status);
          const currentStatus: AwbTrackingResult['currentStatus'] =
            mapped === 'delivered'
              ? 'Delivered'
              : track.current_status?.toUpperCase().includes('OUT FOR DELIVERY')
              ? 'Out for Delivery'
              : mapped === 'shipped'
              ? 'Shipped'
              : mapped === 'processing'
              ? 'Packed'
              : 'Confirmed';

          return {
            awbCode,
            courierName: track.courier_name || 'Shiprocket Express',
            currentStatus,
            location: track.destination || 'In Transit',
            trackingUrl: `https://shiprocket.co/tracking/${encodeURIComponent(awbCode)}`,
            updatedAt: track.updated_time_stamp || new Date().toISOString(),
          };
        }
      }
    } catch (err) {
      console.warn('[Shiprocket Track Warning] Using offline tracking summary:', err);
    }
  }

  return {
    awbCode,
    courierName: 'Shiprocket / Delhivery Express',
    currentStatus: 'Shipped',
    location: 'Coimbatore Sort Facility, TN',
    trackingUrl: `https://shiprocket.co/tracking/${encodeURIComponent(awbCode)}`,
    updatedAt: new Date().toISOString(),
  };
}
