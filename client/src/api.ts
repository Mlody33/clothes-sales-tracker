import type { ClothesEntry, MonthlyStat } from './types';

const API = '/api';

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(input, init);
  if (res.status === 401 && unauthorizedHandler) {
    unauthorizedHandler();
  }
  return res;
}

export async function fetchAuthStatus(): Promise<{ required: boolean; authenticated: boolean }> {
  const res = await fetch(`${API}/auth/status`);
  if (!res.ok) throw new Error('Failed to check auth status');
  return res.json();
}

export async function loginWithPin(
  pin: string,
): Promise<{ ok: true } | { ok: false; error: string; retryAfterSeconds?: number }> {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
  if (res.ok) return { ok: true };
  const data = (await res.json().catch(() => ({}))) as { error?: string; retryAfterSeconds?: number };
  return {
    ok: false,
    error: data.error || 'Nieprawidłowy PIN',
    retryAfterSeconds: data.retryAfterSeconds,
  };
}

export async function fetchEntries(): Promise<ClothesEntry[]> {
  const res = await apiFetch(`${API}/entries`);
  if (!res.ok) throw new Error('Failed to load entries');
  return res.json();
}

export async function addEntry(data: {
  name: string;
  boughtPrice: number;
  boughtDate?: string;
  sellPrice?: number | '';
}): Promise<ClothesEntry> {
  const body: Record<string, unknown> = {
    name: data.name,
    boughtPrice: data.boughtPrice,
    sellPrice: data.sellPrice === '' ? undefined : data.sellPrice,
  };
  if (data.boughtDate) body.boughtAt = new Date(data.boughtDate + 'T12:00:00.000Z').toISOString();
  const res = await apiFetch(`${API}/entries`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to add entry');
  }
  return res.json();
}

export async function updateEntrySellPrice(id: string, sellPrice: number): Promise<ClothesEntry> {
  const res = await apiFetch(`${API}/entries/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sellPrice }),
  });
  if (!res.ok) throw new Error('Failed to update entry');
  return res.json();
}

export async function updateEntry(
  id: string,
  data: { name?: string; boughtPrice?: number; boughtAt?: string | null; sellPrice?: number | null; vintedUrl?: string | null }
): Promise<ClothesEntry> {
  const body: Record<string, unknown> = {};
  if (data.name !== undefined) body.name = data.name;
  if (data.boughtPrice !== undefined) body.boughtPrice = data.boughtPrice;
  if (data.boughtAt !== undefined) body.boughtAt = data.boughtAt === null ? '' : data.boughtAt;
  if (data.sellPrice !== undefined)
    body.sellPrice = data.sellPrice === null ? '' : data.sellPrice;
  if (data.vintedUrl !== undefined) body.vintedUrl = data.vintedUrl === null ? '' : data.vintedUrl;
  const res = await apiFetch(`${API}/entries/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || 'Failed to update entry');
  }
  return res.json();
}

export async function deleteEntry(id: string): Promise<void> {
  const res = await apiFetch(`${API}/entries/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete entry');
}

export async function fetchPriceSuggestions(): Promise<number[]> {
  const res = await apiFetch(`${API}/price-suggestions`);
  if (!res.ok) return [];
  return res.json();
}

export async function fetchCommonSizes(): Promise<string[]> {
  const res = await apiFetch(`${API}/sizes`);
  if (!res.ok) return [];
  return res.json();
}

export async function fetchMonthlyStats(): Promise<MonthlyStat[]> {
  const res = await apiFetch(`${API}/stats/monthly`);
  if (!res.ok) throw new Error('Failed to load stats');
  return res.json();
}
