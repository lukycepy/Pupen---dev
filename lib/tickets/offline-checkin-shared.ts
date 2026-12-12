/**
 * Sdílené konstanty offline check-inu (klient i server). Seznam pro zařízení obsahuje jen
 * SHA-256 otisky tokenů – ztracený telefon organizátora tak neprozradí platné QR kódy.
 */
export const OFFLINE_HASH_PREFIX = 'pupen-offline:v1:';

export type OfflineManifestTicket = {
  rsvpId: string;
  name: string;
  email: string;
  hashes: string[];
  status: string;
  attendeesCount: number;
  checkedInAt: string | null;
  checkedInBy: string | null;
  label: string | null;
};

export type OfflineManifest = {
  eventId: string;
  eventTitle: string;
  generatedAt: string;
  tickets: OfflineManifestTicket[];
  revokedHashes: string[];
};

export type OfflineScanInput = { localId: string; rsvpId: string; scannedAt: string };
export type OfflineSyncResult = { localId: string; rsvpId: string; status: 'synced' | 'already' | 'rejected' | 'invalid'; checkedInAt?: string | null; reason?: string };
