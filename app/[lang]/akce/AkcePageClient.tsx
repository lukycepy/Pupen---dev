'use client';

import React, { useCallback, useMemo, useState, useEffect } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { getDictionary } from '@/lib/get-dictionary';
import TicketWalletButtons from '@/app/components/WalletButtons';
import { Clock, ArrowRight, Calendar, CheckCircle, LayoutGrid, CalendarDays, Users, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import Dialog from '@/app/components/ui/Dialog';
import MonthlyCalendar from '../components/MonthlyCalendar';
import InlinePulse from '@/app/components/InlinePulse';
import SocialShareMenu from '@/app/components/SocialShareMenu';
import CopyButton from '@/app/components/CopyButton';
import PaymentQrCard from '@/app/components/payments/PaymentQrCard';
import { trackAnalyticsEvent } from '@/lib/analytics-client';
import { normalizeRsvpSharedDraft, readRsvpSharedDraft, writeRsvpSharedDraft, type RsvpSharedDraft } from '@/lib/client-preferences';
import PrivacyNotice from '@/app/components/PrivacyNotice';
import { pickActivePriceRule, type EventPriceRule, type EventRegistrationField } from '@/lib/rsvp/eventRegistration';

const RSVP_DRAFT_KEY = 'pupen_rsvp_draft_v1';
const passthroughLoader = ({ src }: { src: string }) => src;

function stripHtmlToText(s: string) {
  return String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getEventExcerpt(ev: any, lang: string) {
  const raw = lang === 'en' && ev?.description_en ? ev.description_en : ev?.description;
  const html = lang === 'en' && ev?.description_html_en ? ev.description_html_en : ev?.description_html;
  const base = raw || html || '';
  const str = String(base || '');
  return str.includes('<') ? stripHtmlToText(str) : str;
}

interface AkcePageClientProps {
  lang: string;
}

type RsvpFormState = RsvpSharedDraft & {
  promo_code: string;
  formAnswers: Record<string, string | boolean>;
};

type RsvpEventConfig = {
  minAge: number | null;
  maxAge: number | null;
  priceRules: EventPriceRule[];
  registrationFields: EventRegistrationField[];
  activePriceRule: EventPriceRule | null;
  selectableRules?: EventPriceRule[];
  ticketing?: {
    lifecycle: string | null;
    earlyAccessUntil: string | null;
    teamEnabled: boolean;
    teamMin: number | null;
    teamMax: number | null;
    plusOneEnabled: boolean;
  } | null;
};

const EMPTY_RSVP_FORM: RsvpFormState = {
  name: '',
  email: '',
  promo_code: '',
  formAnswers: {},
  subscribe_newsletter: false,
  payment_method: 'hotove',
  attendeesCount: 1,
  attendees: [{ name: '', birth_date: null }],
};

function normalizeRsvpForm(value: Partial<RsvpFormState> | null | undefined): RsvpFormState {
  const shared = normalizeRsvpSharedDraft(value || {});
  return {
    ...shared,
    promo_code: typeof value?.promo_code === 'string' ? value.promo_code.slice(0, 60) : '',
    formAnswers:
      value?.formAnswers && typeof value.formAnswers === 'object' && !Array.isArray(value.formAnswers)
        ? Object.fromEntries(
            Object.entries(value.formAnswers as Record<string, unknown>).map(([key, fieldValue]) => [
              key,
              typeof fieldValue === 'boolean' ? fieldValue : String(fieldValue || ''),
            ]),
          )
        : {},
  };
}

function toSharedDraft(value: RsvpFormState): RsvpSharedDraft {
  return {
    name: value.name,
    email: value.email,
    payment_method: value.payment_method,
    subscribe_newsletter: value.subscribe_newsletter,
    attendeesCount: value.attendeesCount,
    attendees: value.attendees,
  };
}

export default function AkcePageClient({ lang }: AkcePageClientProps) {
  const router = useRouter();
  const isSafeImageSrc = (value: unknown) => {
    if (typeof value !== 'string') return false;
    if (!value) return false;
    if (value.startsWith('/')) return true;
    return /^https?:\/\//.test(value);
  };
  const { showToast } = useToast();

  const [events, setEvents] = useState<any[]>([]);
  const [dict, setDict] = useState<any>(null);
  const [globalDict, setGlobalDict] = useState<any>(null);
  const [activeCategory, setActiveCategory] = useState("Vše");
  const [viewMode, setActiveViewMode] = useState<'list' | 'calendar'>('calendar');
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [searchQuery, setSearchQuery] = useState('');
  const [audienceFilter, setAudienceFilter] = useState<'all' | 'public' | 'members'>('all');

  // RSVP state
  const [rsvpLoading, setRsvpLoading] = useState<string | null>(null);
  const [rsvpCancelLoading, setRsvpCancelLoading] = useState(false);
  const [rsvpOpen, setRsvpOpen] = useState<string | null>(null);
  const [rsvpEventConfig, setRsvpEventConfig] = useState<RsvpEventConfig | null>(null);
  const [rsvpView, setRsvpView] = useState<'form' | 'success'>('form');
  const [rsvpExtras, setRsvpExtras] = useState({ teamMode: false, teamName: '', teamMembers: '', plusOneName: '' });
  const [rsvpManageUrl, setRsvpManageUrl] = useState<string | null>(null);
  const tk = (globalDict as any)?.ticketingPublic || {};
  const [rsvpResult, setRsvpResult] = useState<null | {
    eventId: string;
    status: string;
    qrToken: string;
    variableSymbol?: string | null;
    expiresAt: string | null;
    attendeesCount: number;
    priceTotal?: number | null;
    pricingLabel?: string | null;
    pricingLabelEn?: string | null;
  }>(null);
  const [rsvpForm, setRsvpForm] = useState({ 
    ...EMPTY_RSVP_FORM,
  });
  /** Výslovně zvolený typ vstupenky (null = výchozí podle serveru, např. členská cena pro členy). */
  const [selectedPriceRuleId, setSelectedPriceRuleId] = useState<string | null>(null);

  const readDrafts = useCallback(() => {
    try {
      const raw = window.localStorage.getItem(RSVP_DRAFT_KEY);
      return raw ? (JSON.parse(raw) as Record<string, any>) : {};
    } catch {
      return {};
    }
  }, []);

  const writeDraft = useCallback((eventId: string, draft: RsvpFormState) => {
    try {
      const drafts = readDrafts();
      drafts[eventId] = normalizeRsvpForm(draft);
      window.localStorage.setItem(RSVP_DRAFT_KEY, JSON.stringify(drafts));
    } catch {}
    writeRsvpSharedDraft(toSharedDraft(normalizeRsvpForm(draft)));
  }, [readDrafts]);

  const clearDraft = (eventId: string) => {
    try {
      const drafts = readDrafts();
      delete drafts[eventId];
      window.localStorage.setItem(RSVP_DRAFT_KEY, JSON.stringify(drafts));
    } catch {}
  };

  const setRsvpFormWithDraft = (next: Partial<RsvpFormState>, eventId: string | null) => {
    const normalized = normalizeRsvpForm(next);
    setRsvpForm(normalized);
    if (eventId) writeDraft(eventId, normalized);
    else writeRsvpSharedDraft(toSharedDraft(normalized));
  };

  const setAttendeesCount = (count: number) => {
    const c = Math.max(1, Math.min(3, Math.floor(Number(count) || 1)));
    const nextAttendees = Array.from({ length: c }).map((_, i) => ({
      name: rsvpForm.attendees?.[i]?.name || '',
      birth_date: rsvpForm.attendees?.[i]?.birth_date || null,
    }));
    const next = { ...rsvpForm, attendeesCount: c, attendees: nextAttendees };
    setRsvpFormWithDraft(next, rsvpOpen);
  };

  const updateAttendee = (index: number, patch: { name?: string; birth_date?: string | null }) => {
    const newAttendees = [...(rsvpForm.attendees || [])];
    if (!newAttendees[index]) newAttendees[index] = { name: '', birth_date: null };
    newAttendees[index] = { ...newAttendees[index], ...patch };
    const next = { ...rsvpForm, attendees: newAttendees };
    setRsvpFormWithDraft(next, rsvpOpen);
  };

  const updateFormAnswer = (fieldKey: string, value: string | boolean) => {
    const next = {
      ...rsvpForm,
      formAnswers: {
        ...(rsvpForm.formAnswers || {}),
        [fieldKey]: value,
      },
    };
    setRsvpFormWithDraft(next, rsvpOpen);
  };

  useEffect(() => {
    if (!rsvpOpen) return;
    setRsvpView('form');
    setRsvpResult(null);
    const drafts = readDrafts();
    const draft = drafts[rsvpOpen];
    const sharedDraft = readRsvpSharedDraft();
    const initialForm = normalizeRsvpForm({
      ...EMPTY_RSVP_FORM,
      ...(sharedDraft || {}),
      ...(draft && typeof draft === 'object' ? draft : {}),
    });
    setRsvpForm(initialForm);

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        const session = data.session;
        if (!session?.user) return;

        let memberName = '';
        let memberEmail = '';

        try {
          const profileRes = await fetch('/api/auth/me-profile', {
            headers: { Authorization: `Bearer ${session.access_token}` },
          });
          if (profileRes.ok) {
            const profileJson = await profileRes.json().catch(() => ({}));
            const profile = profileJson?.profile && typeof profileJson.profile === 'object' ? profileJson.profile : null;
            if (profile?.is_member === true) {
              const firstName = String(profile.first_name || '').trim();
              const lastName = String(profile.last_name || '').trim();
              memberName = [firstName, lastName].filter(Boolean).join(' ').trim().slice(0, 120);
              memberEmail = String(profile.email || session.user.email || '').trim().toLowerCase();
            }
          }
        } catch {}

        const meta: Record<string, unknown> =
          typeof session.user.user_metadata === 'object' && session.user.user_metadata !== null
            ? (session.user.user_metadata as Record<string, unknown>)
            : {};
        const fallbackName =
          String(meta.full_name || meta.name || '').trim() ||
          [String(meta.first_name || meta.given_name || '').trim(), String(meta.last_name || meta.family_name || '').trim()]
            .filter(Boolean)
            .join(' ')
            .trim();
        const fallbackEmail = String(session.user.email || '').trim().toLowerCase();

        setRsvpForm((prev) => {
          const next = normalizeRsvpForm({
            ...prev,
            name: memberName || prev.name || fallbackName,
            email: memberEmail || prev.email || fallbackEmail,
            attendees:
              prev.attendees[0]?.name?.trim() || !(memberName || fallbackName)
                ? prev.attendees
                : [{ name: memberName || fallbackName }, ...prev.attendees.slice(1)],
          });
          writeDraft(rsvpOpen, next);
          return next;
        });
      })
      .catch(() => {});
  }, [rsvpOpen, readDrafts, writeDraft]);

  useEffect(() => {
    if (!rsvpOpen) {
      setRsvpEventConfig(null);
      return;
    }

    let cancelled = false;
    const loadConfig = async () => {
      try {
        // S tokenem přihlášeného člena vrátí server i členské vstupné.
        const session = await supabase.auth.getSession().catch(() => null);
        const accessToken = session?.data?.session?.access_token;
        const res = await fetch(`/api/rsvp/event-config?eventId=${encodeURIComponent(rsvpOpen)}`, {
          headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || cancelled) return;
        const config = json?.config || {};
        setRsvpEventConfig({
          minAge: Number.isFinite(Number(config.minAge)) ? Number(config.minAge) : null,
          maxAge: Number.isFinite(Number(config.maxAge)) ? Number(config.maxAge) : null,
          priceRules: Array.isArray(config.priceRules) ? config.priceRules : [],
          registrationFields: Array.isArray(config.registrationFields) ? config.registrationFields : [],
          activePriceRule: config.activePriceRule || pickActivePriceRule(Array.isArray(config.priceRules) ? config.priceRules : []),
          selectableRules: Array.isArray(config.selectableRules) ? config.selectableRules : [],
          ticketing: config.ticketing || null,
        });
        setSelectedPriceRuleId(null);
      } catch {
        if (!cancelled) {
          setRsvpEventConfig({
            minAge: null,
            maxAge: null,
            priceRules: [],
            registrationFields: [],
            activePriceRule: null,
          });
        }
      }
    };

    loadConfig();
    return () => {
      cancelled = true;
    };
  }, [rsvpOpen]);

  useEffect(() => {
    async function loadPageData() {
      try {
        const dictionary = await getDictionary(lang);
        setGlobalDict(dictionary);
        const eventsDict = (dictionary as any)?.eventsPage;
        if (eventsDict) setDict(eventsDict);

        const nowIso = new Date().toISOString();
        const now = new Date();
        const run = (withMemberFilter: boolean, withArchiveFilter: boolean) => {
          let q = supabase
            .from('events')
            .select('*, rsvp(id, status, expires_at, attendees)')
            .lte('published_at', nowIso);
          if (withArchiveFilter) q = q.is('archived_at', null);
          q = q.order('date', { ascending: true });
          if (withMemberFilter) q = q.eq('is_member_only', false);
          return q;
        };
        let { data, error: supabaseError } = await run(true, true);
        if (supabaseError && /archived_at/i.test(supabaseError.message) && /schema cache|does not exist|column/i.test(supabaseError.message)) {
          const retry = await run(true, false);
          data = retry.data;
          supabaseError = retry.error;
        }
        if (supabaseError && /is_member_only/i.test(supabaseError.message) && /schema cache/i.test(supabaseError.message)) {
          const retry = await run(false, true);
          data = retry.data;
          supabaseError = retry.error;
        }
        
        if (supabaseError) throw supabaseError;

        // Clean up expired reservations (only for the view, real cleanup should be a cron/edge function)
        const activeEvents = (data || []).map((ev: any) => ({
          ...ev,
          rsvp: ev.rsvp?.filter((r: any) => {
            if (r.status === 'cancelled') return false;
            if (!r.expires_at) return true;
            return new Date(r.expires_at) > now;
          })
        }));

        const eventsWithCounts = activeEvents.map((ev: any) => ({
          ...ev,
          confirmed_count:
            ev.rsvp?.filter((r: any) => r.status === 'confirmed' || r.status === 'reserved').reduce((acc: number, r: any) => {
              const n = Array.isArray(r.attendees) ? r.attendees.length : 1;
              return acc + n;
            }, 0) || 0,
          is_full:
            ev.capacity
              ? (ev.rsvp?.filter((r: any) => r.status === 'confirmed' || r.status === 'reserved').reduce((acc: number, r: any) => {
                  const n = Array.isArray(r.attendees) ? r.attendees.length : 1;
                  return acc + n;
                }, 0) || 0) >= ev.capacity
              : false
        }));

        setEvents(eventsWithCounts);

        const params = new URLSearchParams(window.location.search);
        if (params.get('rsvp') === '1' && window.location.hash?.startsWith('#event-')) {
          const eventId = window.location.hash.replace('#event-', '');
          const found = (eventsWithCounts || []).find((e: any) => String(e.id) === String(eventId));
          if (found && Number(found.capacity || 0) > 0) setRsvpOpen(eventId);
        }
      } catch {
      }
    }
    loadPageData();
  }, [lang]);

  const handleRSVP = async (eventId: string) => {
    const name = rsvpForm.name.trim();
    const email = rsvpForm.email.trim();
    const promoCode = (rsvpForm as any).promo_code ? String((rsvpForm as any).promo_code).trim() : '';
    const attendeeNames = (rsvpForm.attendees || []).slice(0, Math.max(1, Math.min(3, Number(rsvpForm.attendeesCount || 1)))).map((a) => ({
      name: String((a as any)?.name || '').trim(),
      birth_date: typeof a?.birth_date === 'string' && a.birth_date.trim() ? a.birth_date.trim() : null,
    }));
    const requestedCount = Math.max(1, Math.min(3, Number(rsvpForm.attendeesCount || attendeeNames.length || 1)));
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!name || !emailOk) {
      showToast(lang === 'en' ? 'Please fill in all required fields.' : 'Vyplňte prosím všechna povinná pole.', 'error');
      return;
    }
    if (promoCode && promoCode.length > 40) {
      showToast(lang === 'en' ? 'Promo code is too long.' : 'Promo kód je příliš dlouhý.', 'error');
      return;
    }
    setRsvpLoading(eventId);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const res = await fetch('/api/rsvp/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          eventId,
          name,
          email,
          attendees: attendeeNames,
          attendeesCount: requestedCount,
          payment_method: rsvpForm.payment_method,
          promoCode,
          priceRuleId: selectedPriceRuleId || undefined,
          subscribeNewsletter: !!(rsvpForm as any).subscribe_newsletter,
          photoConsent: !!(rsvpForm as any).photo_consent,
          formAnswers: rsvpForm.formAnswers || {},
          ...(rsvpEventConfig?.ticketing?.teamEnabled && rsvpExtras.teamMode && rsvpExtras.teamName.trim()
            ? {
                teamName: rsvpExtras.teamName.trim(),
                teamMembers: rsvpExtras.teamMembers
                  .split('\n')
                  .map((line) => line.trim())
                  .filter(Boolean)
                  .map((line) => {
                    const [n, e] = line.split(/[,;]/).map((x) => x.trim());
                    return { name: n, email: e || null };
                  }),
              }
            : {}),
          ...(rsvpEventConfig?.ticketing?.plusOneEnabled && !rsvpExtras.teamMode && rsvpExtras.plusOneName.trim() ? { plusOneName: rsvpExtras.plusOneName.trim() } : {}),
          lang,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const code = String(json?.error_code || json?.error || '');
        const tkMsg = (tk.errors || {})[code];
        if (tkMsg) {
          showToast(String(tkMsg), 'error');
          return;
        }
        if (res.status === 409) {
          showToast(lang === 'en' ? 'You are already registered for this event.' : 'Na tuto akci už jste registrovaný/á.', 'info');
          return;
        }
        if (res.status === 401) {
          showToast(lang === 'en' ? 'Members only. Please log in.' : 'Pouze pro členy. Přihlaste se.', 'error');
          return;
        }
        if (res.status === 403) {
          if (code === 'RSVP_BLACKLISTED') {
            showToast(lang === 'en' ? 'Registration is not available.' : 'Registrace není dostupná.', 'error');
          } else {
            showToast(lang === 'en' ? 'Members only.' : 'Pouze pro členy.', 'error');
          }
          return;
        }
        if (res.status === 429) {
          showToast(lang === 'en' ? 'Too many attempts. Try later.' : 'Příliš mnoho pokusů. Zkuste později.', 'error');
          return;
        }
        if (res.status === 400 && code.startsWith('PROMO_')) {
          const msg =
            code === 'PROMO_INVALID'
              ? lang === 'en'
                ? 'Invalid promo code.'
                : 'Neplatný promo kód.'
              : code === 'PROMO_INACTIVE'
                ? lang === 'en'
                  ? 'Promo code is inactive.'
                  : 'Promo kód není aktivní.'
                : code === 'PROMO_NOT_STARTED'
                  ? lang === 'en'
                    ? 'Promo code is not active yet.'
                    : 'Promo kód ještě neplatí.'
                  : code === 'PROMO_ENDED'
                    ? lang === 'en'
                      ? 'Promo code has expired.'
                      : 'Platnost promo kódu skončila.'
                    : code === 'PROMO_NOT_FOR_EVENT'
                      ? lang === 'en'
                        ? 'Promo code is not valid for this event.'
                        : 'Promo kód neplatí pro tuto akci.'
                      : code === 'PROMO_EXHAUSTED'
                        ? lang === 'en'
                          ? 'Promo code usage limit reached.'
                          : 'Promo kód je vyčerpaný.'
                        : code === 'PROMO_LIMIT_EMAIL'
                          ? lang === 'en'
                            ? 'Promo code limit reached for this email.'
                            : 'Promo kód už byl pro tento e-mail použit.'
                          : code === 'PROMO_NOT_ALLOWED_EMAIL'
                            ? lang === 'en'
                              ? 'Promo code is not available for this email.'
                              : 'Promo kód není dostupný pro tento e-mail.'
                          : code === 'PROMO_TOO_LONG'
                            ? lang === 'en'
                              ? 'Promo code is too long.'
                              : 'Promo kód je příliš dlouhý.'
                          : lang === 'en'
                            ? 'Promo code is not valid.'
                            : 'Promo kód není platný.';
          showToast(msg, 'error');
          return;
        }
        if (res.status === 400 && code === 'RSVP_CLOSED') {
          showToast(lang === 'en' ? 'Registration is closed.' : 'Registrace je uzavřena.', 'error');
          return;
        }
        if (res.status === 400 && code === 'RSVP_MEMBER_EMAIL_MISMATCH') {
          showToast(lang === 'en' ? 'Use your member email address.' : 'Použijte svůj členský e-mail.', 'error');
          return;
        }
        if (res.status === 400 && code === 'RSVP_BIRTH_DATE_REQUIRED') {
          showToast(
            lang === 'en'
              ? 'Date of birth is required for all attendees of this event.'
              : 'Datum narození je pro tuto akci povinné u všech účastníků.',
            'error',
          );
          return;
        }
        if (res.status === 400 && code === 'RSVP_AGE_RESTRICTION') {
          const minAge = Number(json?.minAge);
          const maxAge = Number(json?.maxAge);
          const ageText =
            Number.isFinite(minAge) && Number.isFinite(maxAge)
              ? lang === 'en'
                ? `Allowed age is ${minAge}-${maxAge}.`
                : `Povolený věk je ${minAge}-${maxAge} let.`
              : Number.isFinite(minAge)
                ? lang === 'en'
                  ? `Minimum age is ${minAge}.`
                  : `Minimální věk je ${minAge} let.`
                : Number.isFinite(maxAge)
                  ? lang === 'en'
                    ? `Maximum age is ${maxAge}.`
                    : `Maximální věk je ${maxAge} let.`
                  : lang === 'en'
                    ? 'Age restriction is not met.'
                    : 'Věkové omezení není splněno.';
          showToast(ageText, 'error');
          return;
        }
        if (res.status === 400 && (code === 'RSVP_FIELD_REQUIRED' || code === 'RSVP_FIELD_INVALID')) {
          showToast(
            code === 'RSVP_FIELD_REQUIRED'
              ? lang === 'en'
                ? 'Please fill in all required registration fields.'
                : 'Vyplňte prosím všechna povinná registrační pole.'
              : lang === 'en'
                ? 'One of the custom registration fields contains an invalid value.'
                : 'Jedno z vlastních registračních polí obsahuje neplatnou hodnotu.',
            'error',
          );
          return;
        }
        if (res.status === 400 && (code === 'RSVP_BAD_INPUT' || code === 'RSVP_INVALID_ATTENDEES')) {
          showToast(lang === 'en' ? 'Please fill in all required fields.' : 'Vyplňte prosím všechna povinná pole.', 'error');
          return;
        }
        throw new Error(json?.error || 'Request failed');
      }

      const status = json.status;
      const qr_token = json.qrToken;
      const variableSymbol = typeof json.variableSymbol === 'string' ? json.variableSymbol : null;
      const expiresAt = json.expiresAt || null;
      const priceTotal = Number.isFinite(Number(json.priceTotal)) ? Number(json.priceTotal) : null;

      if (status === 'waitlist') {
        showToast(lang === 'cs' ? 'Kapacita naplněna. Jste na čekací listině!' : 'Capacity full. You are on the waitlist!', 'warning');
        trackAnalyticsEvent('registration_waitlist_joined', {
          event_id: eventId,
          payment_method: rsvpForm.payment_method,
          attendees_count: requestedCount,
          lang,
        });
      } else if (status === 'reserved') {
        showToast(lang === 'cs' ? 'Rezervace vytvořena. Čeká na platbu.' : 'Reservation created. Waiting for payment.', 'info');
        trackAnalyticsEvent('registration_completed', {
          event_id: eventId,
          payment_method: rsvpForm.payment_method,
          registration_status: status,
          attendees_count: requestedCount,
          lang,
        });
      } else {
        showToast(globalDict?.eventsPage?.rsvpSuccess || 'Díky! Těšíme se.', 'success');
        trackAnalyticsEvent('registration_completed', {
          event_id: eventId,
          payment_method: rsvpForm.payment_method,
          registration_status: status,
          attendees_count: requestedCount,
          lang,
        });
      }

      setEvents((prev) =>
        prev.map((ev: any) => {
          if (String(ev.id) !== String(eventId)) return ev;
          const add = status === 'confirmed' || status === 'reserved' ? requestedCount : 0;
          const nextCount = (ev.confirmed_count || 0) + add;
          return { ...ev, confirmed_count: nextCount, is_full: ev.capacity ? nextCount >= ev.capacity : false };
        })
      );

      clearDraft(eventId);
      setRsvpResult({
        eventId,
        status,
        qrToken: qr_token,
        variableSymbol,
        expiresAt,
        attendeesCount: requestedCount,
        priceTotal,
        pricingLabel: json.pricingLabel || null,
        pricingLabelEn: json.pricingLabelEn || null,
      });
      setRsvpManageUrl(typeof json.manageUrl === 'string' ? json.manageUrl : null);
      setRsvpView('success');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setRsvpLoading(null);
    }
  };

  const cancelRsvp = async () => {
    if (!rsvpResult?.eventId || !rsvpResult?.qrToken) return;
    const email = String(rsvpForm.email || '').trim();
    if (!email) {
      showToast(lang === 'en' ? 'Missing email.' : 'Chybí e-mail.', 'error');
      return;
    }
    setRsvpCancelLoading(true);
    try {
      const res = await fetch('/api/rsvp/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId: rsvpResult.eventId, email, token: rsvpResult.qrToken }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Error');
      showToast(lang === 'en' ? 'Registration cancelled.' : 'Registrace zrušena.', 'success');
      setEvents((prev) =>
        prev.map((ev: any) => {
          if (String(ev.id) !== String(rsvpResult.eventId)) return ev;
          const sub = rsvpResult.status === 'confirmed' || rsvpResult.status === 'reserved' ? Number(rsvpResult.attendeesCount || 1) : 0;
          const nextCount = Math.max(0, (ev.confirmed_count || 0) - sub);
          return { ...ev, confirmed_count: nextCount, is_full: ev.capacity ? nextCount >= ev.capacity : false };
        }),
      );
      setRsvpOpen(null);
    } catch (e: any) {
      showToast(e?.message || 'Error', 'error');
    } finally {
      setRsvpCancelLoading(false);
    }
  };

  const addToCalendar = (event: any) => {
    const title = lang === 'en' && event.title_en ? event.title_en : event.title;
    const desc = lang === 'en' && event.description_en ? event.description_en : event.description;
    const start = new Date(`${event.date}T${event.time || '00:00'}:00`).toISOString().replace(/-|:|\.\d\d\d/g, "");
    const end = new Date(new Date(`${event.date}T${event.time || '00:00'}:00`).getTime() + 2 * 60 * 60 * 1000).toISOString().replace(/-|:|\.\d\d\d/g, "");
    
    const url = `https://www.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${start}/${end}&details=${encodeURIComponent(desc)}&location=${encodeURIComponent(event.location || "")}`;
    window.open(url, '_blank');
  };

  const buildEventShareUrl = (eventId: string) => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/${lang}/akce/${eventId}`;
  };

  const toYmd = (v: any) => {
    if (!v) return '';
    if (typeof v === 'string') return v.slice(0, 10);
    const d = v instanceof Date ? v : new Date(v);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const filteredEvents = useMemo(() => {
    const q = String(searchQuery || '').trim().toLowerCase();
    return (events || []).filter((e: any) => {
      const catOk = activeCategory === 'Vše' ? true : String(e.category || '') === String(activeCategory);
      const audOk =
        audienceFilter === 'all' ? true : audienceFilter === 'public' ? !e.is_member_only : !!e.is_member_only;
      const qOk = !q
        ? true
        : `${String(e.title || '')} ${String(e.excerpt || '')} ${String(e.description || '')}`
            .toLowerCase()
            .includes(q);
      return catOk && audOk && qOk;
    });
  }, [events, activeCategory, audienceFilter, searchQuery]);

  const calendarYear = calendarDate.getFullYear();
  const calendarMonth = calendarDate.getMonth();
  const monthKey = `${calendarYear}-${String(calendarMonth + 1).padStart(2, '0')}`;
  const monthName = calendarDate.toLocaleString(lang === 'cs' ? 'cs-CZ' : 'en-US', { month: 'long' });
  const monthFilteredEvents = filteredEvents.filter((e) => toYmd(e.date).slice(0, 7) === monthKey);
  const todayKey = toYmd(new Date());
  const futureEvents = filteredEvents.filter((e) => toYmd(e.date) >= todayKey);
  const selectableRules = rsvpEventConfig?.selectableRules || [];
  const activePriceRule =
    (selectedPriceRuleId ? selectableRules.find((rule) => rule.id === selectedPriceRuleId) : null) ||
    rsvpEventConfig?.activePriceRule ||
    null;
  const estimatedPrice = activePriceRule
    ? Number(activePriceRule.amount_czk || 0) * Math.max(1, Number(rsvpForm.attendeesCount || 1))
    : 0;

  const categoryKeys = useMemo(() => {
    const set = new Set<string>();
    for (const e of events || []) {
      const c = String(e?.category || '').trim();
      if (c) set.add(c);
    }
    const dynamic = Array.from(set).sort((a, b) => a.localeCompare(b, lang === 'en' ? 'en' : 'cs'));
    return ['Vše', ...dynamic];
  }, [events, lang]);

  if (!dict) return null;

  return (    <div className="min-h-screen bg-white dark:bg-black pt-24 pb-32 text-black dark:text-white">
      <div className="max-w-6xl mx-auto px-6">
        <header className="mb-16">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
            <div>
              <div className="inline-flex p-3 bg-green-50 dark:bg-green-950 text-green-600 dark:text-green-400 rounded-2xl border-2 border-green-600 dark:border-green-400">
                <CalendarDays size={32} />
              </div>
              <h1 className="text-4xl md:text-6xl font-black text-black dark:text-white tracking-tighter mb-4">{dict.title}</h1>
              <p className="text-stone-500 dark:text-stone-400 text-lg font-medium">{dict.subtitle}</p>
            </div>

            <div className="flex items-center gap-3">
              {viewMode === 'calendar' && (
              <div className="hidden md:flex items-center gap-2 bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl p-1.5">
                <button
                  type="button"
                  onClick={() => setCalendarDate(new Date(calendarYear, calendarMonth - 1, 1))}
                  className="p-3 rounded-xl text-stone-400 dark:text-stone-500 hover:text-black dark:hover:text-white hover:bg-green-50 dark:hover:bg-green-950 transition"
                  aria-label={lang === 'en' ? 'Previous month' : 'Předchozí měsíc'}
                >
                  <ChevronLeft size={18} />
                </button>
                <div className="px-3 py-2 text-[10px] font-black uppercase tracking-widest text-stone-600 dark:text-stone-300">
                  {monthName} {calendarYear}
                </div>
                <button
                  type="button"
                  onClick={() => setCalendarDate(new Date(calendarYear, calendarMonth + 1, 1))}
                  className="p-3 rounded-xl text-stone-400 dark:text-stone-500 hover:text-black dark:hover:text-white hover:bg-green-50 dark:hover:bg-green-950 transition"
                  aria-label={lang === 'en' ? 'Next month' : 'Další měsíc'}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
              )}
              <a
                href={`/api/events/ical?lang=${lang}`}
                title={dict.icalHint}
                className="inline-flex items-center gap-2 rounded-2xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border-2 border-black dark:border-white bg-white dark:bg-black text-black dark:text-white hover:bg-green-50 dark:hover:bg-green-950 transition"
              >
                {dict.icalSubscribe}
              </a>
              <a
                href={`webcal://${typeof window !== 'undefined' ? window.location.host : 'pupen.org'}/api/events/ical?lang=${lang}`}
                className="inline-flex items-center gap-2 rounded-2xl px-4 py-3 text-[10px] font-black uppercase tracking-widest border-2 border-black dark:border-white bg-white dark:bg-black text-black dark:text-white hover:bg-green-50 dark:hover:bg-green-950 transition"
              >
                {dict.icalAddToCalendar}
              </a>
              <div className="flex bg-white dark:bg-black p-1.5 rounded-2xl border-2 border-black dark:border-white">
                <button 
                  onClick={() => setActiveViewMode('list')}
                  className={`p-3 rounded-xl transition ${viewMode === 'list' ? 'bg-green-600 text-white' : 'text-stone-400 dark:text-stone-500 hover:text-black dark:hover:text-white hover:bg-green-50 dark:hover:bg-green-950'}`}
                >
                  <LayoutGrid size={20} />
                </button>
                <button 
                  onClick={() => setActiveViewMode('calendar')}
                  className={`p-3 rounded-xl transition ${viewMode === 'calendar' ? 'bg-green-600 text-white' : 'text-stone-400 dark:text-stone-500 hover:text-black dark:hover:text-white hover:bg-green-50 dark:hover:bg-green-950'}`}
                >
                  <Calendar size={20} />
                </button>
              </div>
            </div>
          </div>

          <div className="mt-10 flex flex-col md:flex-row gap-3">
            <div className="flex items-center gap-2 bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl px-4 py-3 w-full md:w-[420px] focus-within:border-green-600 dark:focus-within:border-green-500 transition">
              <Search size={16} className="text-stone-400 dark:text-stone-500" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={lang === 'en' ? 'Search events…' : 'Hledat akce…'}
                className="w-full bg-transparent outline-none text-sm font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500"
              />
            </div>
            <div className="flex bg-white dark:bg-black p-1.5 rounded-2xl border-2 border-black dark:border-white w-full md:w-auto">
              <button
                type="button"
                onClick={() => setAudienceFilter('all')}
                className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition ${
                  audienceFilter === 'all' ? 'bg-green-600 text-white' : 'text-stone-500 dark:text-stone-400 hover:bg-green-50 dark:hover:bg-green-950'
                }`}
              >
                {lang === 'en' ? 'All' : 'Vše'}
              </button>
              <button
                type="button"
                onClick={() => setAudienceFilter('public')}
                className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition ${
                  audienceFilter === 'public' ? 'bg-green-600 text-white' : 'text-stone-500 dark:text-stone-400 hover:bg-green-50 dark:hover:bg-green-950'
                }`}
              >
                {lang === 'en' ? 'Public' : 'Veřejné'}
              </button>
              <button
                type="button"
                onClick={() => setAudienceFilter('members')}
                className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition ${
                  audienceFilter === 'members' ? 'bg-green-600 text-white' : 'text-stone-500 dark:text-stone-400 hover:bg-green-50 dark:hover:bg-green-950'
                }`}
              >
                {lang === 'en' ? 'Members' : 'Členské'}
              </button>
            </div>
          </div>

          <div className="flex gap-3 mt-12 overflow-x-auto pb-4 no-scrollbar">
            {categoryKeys.map(cat => (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`px-6 py-3 rounded-xl font-bold whitespace-nowrap transition border-2 ${activeCategory === cat ? 'bg-green-600 text-white border-green-600' : 'bg-white dark:bg-black text-stone-500 dark:text-stone-400 border-black dark:border-white hover:bg-green-50 dark:hover:bg-green-950'}`}
              >
                {dict.categories[cat] || cat}
              </button>
            ))}
          </div>
        </header>

        {viewMode === 'calendar' ? (
          <MonthlyCalendar events={monthFilteredEvents} lang={lang} value={calendarDate} onChange={setCalendarDate} />
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {futureEvents.length === 0 ? (
              <div className="col-span-full py-20 text-center text-stone-400 dark:text-stone-500 font-bold uppercase tracking-widest bg-white dark:bg-black rounded-[3rem] border-2 border-dashed border-black dark:border-white">
                {dict.noEvents}
              </div>
            ) : (
              futureEvents.map((event) => (
                <div
                  id={`event-${event.id}`}
                  key={event.id}
                  className="bg-white dark:bg-black rounded-[2rem] sm:rounded-[3rem] overflow-hidden border-2 border-black dark:border-white group transition-all duration-500 flex flex-col h-full cursor-pointer"
                  onClick={(e) => {
                    const target = e.target as HTMLElement | null;
                    if (target?.closest('button, a, input, textarea, select, label')) return;
                    router.push(`/${lang}/akce/${event.id}`);
                  }}
                >
                  <div className="aspect-video relative overflow-hidden shrink-0 border-b-2 border-black dark:border-white">
                    {isSafeImageSrc(String(event.image_url ?? '')) ? (
                      String(event.image_url).startsWith('http') ? (
                      <Image
                        loader={passthroughLoader}
                        unoptimized
                        src={String(event.image_url)}
                        alt={event.title}
                        fill
                        className="object-cover group-hover:scale-105 transition duration-700"
                        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                        referrerPolicy="no-referrer"
                      />
                      ) : (
                      <Image
                        src={event.image_url}
                        alt={event.title}
                        fill
                        className="object-cover group-hover:scale-105 transition duration-700"
                        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                      />
                      )
                    ) : null}
                    <div className="absolute top-4 left-4 sm:top-6 sm:left-6 px-3 py-1.5 sm:px-4 sm:py-2 bg-white dark:bg-black border-2 border-black dark:border-white rounded-lg sm:rounded-xl text-[9px] sm:text-[10px] font-black uppercase tracking-widest text-green-600 dark:text-green-400">
                      {dict.categories[event.category] || event.category}
                    </div>
                    {event.is_member_only ? (
                      <div className="absolute top-4 right-4 sm:top-6 sm:right-6 px-3 py-1.5 sm:px-4 sm:py-2 bg-black dark:bg-white border-2 border-black dark:border-white rounded-lg sm:rounded-xl text-[9px] sm:text-[10px] font-black uppercase tracking-widest text-white dark:text-black">
                        {lang === 'en' ? 'Members' : 'Členské'}
                      </div>
                    ) : null}
                    <Link href={`/${lang}/akce/${event.id}`} className="absolute inset-0" aria-label="Detail" />
                  </div>
                  <div className="p-6 sm:p-8 md:p-10 flex flex-col flex-grow">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-stone-400 dark:text-stone-500 text-[9px] sm:text-[10px] font-black uppercase tracking-widest mb-4 sm:mb-6">
                      <div className="flex items-center gap-2"><Calendar size={14} className="shrink-0" /> {new Date(event.date).toLocaleDateString(lang === 'cs' ? 'cs-CZ' : 'en-US')}</div>
                      {event.time && <div className="flex items-center gap-2"><Clock size={14} className="shrink-0" /> {event.time}</div>}
                      {event.capacity && (
                        <div className={`flex items-center gap-2 ${event.is_full ? 'text-amber-600 dark:text-amber-400' : 'text-stone-400 dark:text-stone-500'}`}>
                          <Users size={14} className="shrink-0" /> {event.confirmed_count}/{event.capacity}
                        </div>
                      )}
                    </div>
                    <h3 className="text-xl sm:text-2xl font-black text-black dark:text-white mb-3 sm:mb-4 group-hover:text-green-600 dark:group-hover:text-green-400 transition line-clamp-2 leading-tight">{lang === 'en' && event.title_en ? event.title_en : event.title}</h3>
                    <p className="text-stone-500 dark:text-stone-400 text-xs sm:text-sm mb-6 sm:mb-8 line-clamp-3 leading-relaxed flex-grow">{getEventExcerpt(event, lang)}</p>
                    
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between pt-6 sm:pt-8 border-t-2 border-black/20 dark:border-white/20 gap-4 mt-auto">
                      {event.capacity && event.capacity > 0 ? (
                        <button 
                          onClick={() => setRsvpOpen(event.id)} 
                          disabled={event.ticket_sale_end && new Date(event.ticket_sale_end) < new Date()}
                          className={`${event.is_full ? 'text-amber-600 dark:text-amber-400' : 'text-green-600 dark:text-green-400'} font-black uppercase tracking-widest text-[9px] sm:text-[10px] hover:translate-x-1 transition-transform flex items-center justify-center sm:justify-start gap-2 py-2 sm:py-0 disabled:opacity-50`}
                        >
                          {event.ticket_sale_end && new Date(event.ticket_sale_end) < new Date() 
                            ? (lang === 'cs' ? 'Prodej ukončen' : 'Sale ended')
                            : event.is_full ? (lang === 'cs' ? 'Přidat se na čekací listinu' : 'Join waitlist') : dict.rsvpBtn} <ArrowRight size={14} />
                        </button>
                      ) : (
                        <div className="text-stone-300 dark:text-stone-600 font-black uppercase tracking-widest text-[9px] sm:text-[10px] py-2 sm:py-0">
                          {lang === 'cs' ? 'Vstup zdarma' : 'Free entry'}
                        </div>
                      )}
                      <div className="flex justify-center sm:justify-end gap-2">
                        <button onClick={() => addToCalendar(event)} className="p-2.5 sm:p-3 bg-white dark:bg-black border-2 border-black dark:border-white text-black dark:text-white rounded-lg sm:rounded-xl hover:bg-green-50 dark:hover:bg-green-950 hover:text-green-600 dark:hover:text-green-400 transition flex-1 sm:flex-none flex justify-center"><Calendar size={18} /></button>
                        <SocialShareMenu
                          title={lang === 'en' && event.title_en ? event.title_en : event.title}
                          url={buildEventShareUrl(event.id)}
                        />
                        <Link
                          href={`/${lang}/akce/${event.id}`}
                          className="p-2.5 sm:p-3 bg-white dark:bg-black border-2 border-black dark:border-white text-black dark:text-white rounded-lg sm:rounded-xl hover:bg-green-50 dark:hover:bg-green-950 hover:text-green-600 dark:hover:text-green-400 transition flex-1 sm:flex-none flex justify-center"
                          aria-label="Detail"
                        >
                          <ArrowRight size={18} />
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {rsvpOpen && (
          <Dialog
            open={!!rsvpOpen}
            onClose={() => setRsvpOpen(null)}
            overlayClassName="fixed inset-0 z-[10001] bg-black/50 dark:bg-black/70 flex items-center justify-center p-6 overflow-y-auto"
            panelClassName="bg-white dark:bg-black w-full max-w-lg rounded-[2.5rem] p-10 border-2 border-black dark:border-white animate-in zoom-in-95 duration-300 my-8"
          >
              {rsvpView === 'success' && rsvpResult && rsvpManageUrl ? (
                <a href={rsvpManageUrl} className="mb-4 block rounded-xl border-2 border-green-700 dark:border-green-400 px-4 py-3 text-sm font-black text-green-800 dark:text-green-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500">
                  {tk.manageLink}
                </a>
              ) : null}
              {rsvpView === 'success' && rsvpResult ? (
                <div>
                  <h3 className="text-2xl font-black text-black dark:text-white mb-2">
                    {lang === 'en' ? 'Registration created' : 'Registrace vytvořena'}
                  </h3>
                  <p className="text-stone-500 dark:text-stone-400 mb-8 font-medium">
                    {rsvpResult.status === 'waitlist'
                      ? (lang === 'en'
                          ? 'You are on the waitlist.'
                          : 'Jste na čekací listině.')
                      : rsvpResult.status === 'reserved'
                        ? (lang === 'en'
                            ? 'Reservation is waiting for payment.'
                            : 'Rezervace čeká na platbu.')
                        : (lang === 'en'
                            ? 'You are registered.'
                            : 'Jste registrovaný/á.')}
                  </p>

                  <div className="bg-green-50 dark:bg-green-950 border-2 border-green-600 dark:border-green-400 rounded-2xl p-6 space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 mb-1">
                          {lang === 'en' ? 'Status' : 'Stav'}
                        </div>
                        <div className="font-black text-black dark:text-white">
                          {String((dict?.rsvpStatus && (dict.rsvpStatus as any)[String(rsvpResult.status)]) || rsvpResult.status)}
                        </div>
                      </div>
                      {rsvpResult.expiresAt && (
                        <div className="text-right">
                          <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 mb-1">
                            {lang === 'en' ? 'Valid until' : 'Platí do'}
                          </div>
                          <div className="font-bold text-black dark:text-white">
                            {new Date(rsvpResult.expiresAt).toLocaleString(lang === 'en' ? 'en-US' : 'cs-CZ')}
                          </div>
                        </div>
                      )}
                    </div>

                    {typeof rsvpResult.priceTotal === 'number' && rsvpResult.priceTotal > 0 ? (
                      <div className="bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl p-4">
                        <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 mb-1">
                          {lang === 'en' ? 'Total price' : 'Celková cena'}
                        </div>
                        <div className="font-black text-black dark:text-white">
                          {rsvpResult.priceTotal.toFixed(2)} CZK
                          {(lang === 'en' ? rsvpResult.pricingLabelEn : rsvpResult.pricingLabel) ? ` • ${lang === 'en' ? rsvpResult.pricingLabelEn : rsvpResult.pricingLabel}` : ''}
                        </div>
                      </div>
                    ) : null}

                    {rsvpResult.variableSymbol ? (
                      <div className="bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl p-4">
                        <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 mb-2">
                          {lang === 'en' ? 'Variable symbol' : 'Variabilní symbol'}
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <div className="font-black tracking-widest text-black dark:text-white truncate">{rsvpResult.variableSymbol}</div>
                          <CopyButton value={rsvpResult.variableSymbol} className="border-2 border-black dark:border-white bg-white dark:bg-black text-black dark:text-white hover:bg-green-50 dark:hover:bg-green-950" />
                        </div>
                      </div>
                    ) : null}

                    {rsvpResult.status === 'reserved' && typeof rsvpResult.priceTotal === 'number' && rsvpResult.priceTotal > 0 && rsvpResult.variableSymbol ? (
                      <PaymentQrCard
                        lang={lang}
                        amount={rsvpResult.priceTotal}
                        vs={rsvpResult.variableSymbol}
                        message={`Pupen ${String(events.find((e) => String(e.id) === rsvpResult.eventId)?.title || '').slice(0, 40)}`.trim()}
                        dueDate={rsvpResult.expiresAt}
                        size={180}
                      />
                    ) : null}

                    <div className="bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl p-4">
                      <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 mb-2">
                        QR Token
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <div className="font-black tracking-widest text-black dark:text-white truncate">{rsvpResult.qrToken}</div>
                        <CopyButton value={rsvpResult.qrToken} className="border-2 border-black dark:border-white bg-white dark:bg-black text-black dark:text-white hover:bg-green-50 dark:hover:bg-green-950" />
                      </div>
                    </div>
                  </div>

                  {rsvpResult.qrToken && (rsvpResult.status === 'confirmed' || rsvpResult.status === 'paid') ? (
                    <div className="pt-4">
                      <TicketWalletButtons qrToken={rsvpResult.qrToken} lang={lang} />
                    </div>
                  ) : null}

                  <div className="flex flex-col sm:flex-row gap-3 pt-6">
                    <button
                      type="button"
                      onClick={cancelRsvp}
                      disabled={rsvpCancelLoading || rsvpLoading === rsvpOpen}
                      className="w-full bg-white dark:bg-black border-2 border-black dark:border-white text-black dark:text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-green-50 dark:hover:bg-green-950 transition disabled:opacity-50"
                    >
                      {rsvpCancelLoading ? <InlinePulse className="bg-stone-300" size={14} /> : null}
                      {lang === 'en' ? 'Cancel registration' : 'Zrušit registraci'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRsvpOpen(null);
                        setRsvpView('form');
                        setRsvpResult(null);
                        setRsvpForm(EMPTY_RSVP_FORM);
                      }}
                      className="w-full bg-green-600 text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 border-2 border-green-600 hover:border-green-700 hover:bg-green-700 transition outline-none focus:ring-2 focus:ring-green-500"
                    >
                      {lang === 'en' ? 'Done' : 'Hotovo'}
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <h3 className="text-2xl font-black text-black dark:text-white mb-2">{dict.rsvpTitle}</h3>
                  <p className="text-stone-500 dark:text-stone-400 mb-8 font-medium">{dict.rsvpSub || (lang === 'cs' ? 'Zadej údaje pro rezervaci vstupenek.' : 'Enter details for ticket reservation.')}</p>
                  
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 px-1">Kontaktní jméno</label>
                        <input 
                          type="text"
                          required
                          aria-invalid={rsvpForm.name.trim() ? 'false' : 'true'}
                          placeholder={globalDict?.contactPage?.labelName || (lang === 'cs' ? 'Jméno' : 'Name')} 
                          value={rsvpForm.name} 
                          onChange={e => setRsvpFormWithDraft({ ...rsvpForm, name: e.target.value }, rsvpOpen)} 
                          className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:ring-2 focus:ring-green-500"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 px-1">Kontaktní e‑mail</label>
                        <input 
                          type="email"
                          required
                          aria-invalid={/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rsvpForm.email.trim()) ? 'false' : 'true'}
                          placeholder="Email" 
                          value={rsvpForm.email} 
                          onChange={e => setRsvpFormWithDraft({ ...rsvpForm, email: e.target.value }, rsvpOpen)} 
                          className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:ring-2 focus:ring-green-500"
                        />
                      </div>
                    </div>

                    <div className="space-y-4">
                      <div className="grid grid-cols-1 gap-4">
                        <div className="space-y-1">
                          <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 px-1">
                            {lang === 'en' ? 'Tickets (max 3)' : 'Počet vstupenek (max 3)'}
                          </label>
                          <select
                            value={Number(rsvpForm.attendeesCount || 1)}
                            onChange={(e) => setAttendeesCount(Number(e.target.value))}
                            className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-4 font-bold text-black dark:text-white outline-none focus:ring-2 focus:ring-green-500"
                          >
                            <option value={1}>1</option>
                            <option value={2}>2</option>
                            <option value={3}>3</option>
                          </select>
                        </div>
                      </div>
                      {rsvpEventConfig && (
                        <div className="rounded-2xl border-2 border-green-600 dark:border-green-400 bg-green-50 dark:bg-green-950 px-5 py-4 space-y-2">
                          {selectableRules.length > 1 ? (
                            <label className="block">
                              <span className="block text-[10px] font-black uppercase tracking-widest text-stone-500 dark:text-stone-400 mb-1">
                                {lang === 'en' ? 'Ticket type' : 'Typ vstupenky'}
                              </span>
                              <select
                                value={activePriceRule?.id || ''}
                                onChange={(e) => setSelectedPriceRuleId(e.target.value || null)}
                                className="w-full rounded-xl border-2 border-black dark:border-white bg-white dark:bg-black px-3 py-2 text-sm font-bold"
                              >
                                {selectableRules.map((rule) => (
                                  <option key={rule.id || rule.label} value={rule.id || ''}>
                                    {(lang === 'en' ? rule.label_en || rule.label : rule.label) +
                                      ' – ' +
                                      (Number(rule.amount_czk || 0) > 0
                                        ? `${Number(rule.amount_czk).toFixed(2)} CZK`
                                        : lang === 'en'
                                          ? 'free'
                                          : 'zdarma')}
                                  </option>
                                ))}
                              </select>
                            </label>
                          ) : null}
                          {activePriceRule ? (
                            <div className="flex items-center justify-between gap-4 text-sm">
                              <div>
                                <div className="font-black text-black dark:text-white">
                                  {lang === 'en'
                                    ? activePriceRule.label_en || activePriceRule.label
                                    : activePriceRule.label}
                                </div>
                                <div className="text-xs font-bold text-stone-500 dark:text-stone-400">
                                  {Number(activePriceRule.amount_czk || 0).toFixed(2)} CZK / {lang === 'en' ? 'person' : 'osoba'}
                                </div>
                              </div>
                              <div className="text-right">
                                <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500">
                                  {lang === 'en' ? 'Estimated total' : 'Odhad ceny'}
                                </div>
                                <div className="font-black text-black dark:text-white">{estimatedPrice.toFixed(2)} CZK</div>
                              </div>
                            </div>
                          ) : (
                            <div className="text-sm font-bold text-black dark:text-white">
                              {lang === 'en' ? 'Registration is currently free.' : 'Registrace je aktuálně bez poplatku.'}
                            </div>
                          )}
                          {(rsvpEventConfig.minAge != null || rsvpEventConfig.maxAge != null) && (
                            <div className="text-xs font-bold text-amber-700 dark:text-amber-400">
                              {lang === 'en'
                                ? `Age limit: ${rsvpEventConfig.minAge != null ? `${rsvpEventConfig.minAge}+` : ''}${rsvpEventConfig.minAge != null && rsvpEventConfig.maxAge != null ? ' / ' : ''}${rsvpEventConfig.maxAge != null ? `up to ${rsvpEventConfig.maxAge}` : ''}`
                                : `Věkové omezení: ${rsvpEventConfig.minAge != null ? `${rsvpEventConfig.minAge}+ let` : ''}${rsvpEventConfig.minAge != null && rsvpEventConfig.maxAge != null ? ' / ' : ''}${rsvpEventConfig.maxAge != null ? `max. ${rsvpEventConfig.maxAge} let` : ''}`}
                            </div>
                          )}
                        </div>
                      )}
                      {Number(rsvpForm.attendeesCount || 1) > 1 ? (
                        <div className="space-y-2">
                          <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 px-1">
                            {lang === 'en' ? 'Additional attendees (optional)' : 'Další účastníci (volitelné)'}
                          </div>
                          {Array.from({ length: Math.max(0, Number(rsvpForm.attendeesCount || 1) - 1) }).map((_, i) => (
                            <input
                              key={i}
                              type="text"
                              placeholder={lang === 'en' ? `Attendee ${i + 2}` : `Účastník ${i + 2}`}
                              value={String(rsvpForm.attendees?.[i + 1]?.name || '')}
                              onChange={(e) => updateAttendee(i + 1, { name: e.target.value })}
                              className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-3 font-bold text-sm text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:ring-2 focus:ring-green-500"
                            />
                          ))}
                        </div>
                      ) : null}
                      {(rsvpEventConfig?.minAge != null || rsvpEventConfig?.maxAge != null) && (
                        <div className="space-y-2">
                          <div className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 px-1">
                            {lang === 'en' ? 'Date of birth for attendees' : 'Datum narození účastníků'}
                          </div>
                          {Array.from({ length: Math.max(1, Number(rsvpForm.attendeesCount || 1)) }).map((_, i) => (
                            <input
                              key={`birth-${i}`}
                              type="date"
                              value={String(rsvpForm.attendees?.[i]?.birth_date || '')}
                              onChange={(e) => updateAttendee(i, { birth_date: e.target.value || null })}
                              className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-3 font-bold text-sm text-black dark:text-white outline-none focus:ring-2 focus:ring-green-500"
                            />
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 px-1">{lang === 'en' ? 'Payment method' : 'Způsob platby'}</label>
                      <div className="grid grid-cols-2 gap-3">
                        <button 
                          type="button"
                          onClick={() => setRsvpFormWithDraft({ ...rsvpForm, payment_method: 'hotove' }, rsvpOpen)}
                          className={`py-3 px-4 rounded-xl font-bold text-sm border-2 transition outline-none focus:ring-2 focus:ring-green-500 ${rsvpForm.payment_method === 'hotove' ? 'bg-green-50 dark:bg-green-950 border-green-600 dark:border-green-400 text-green-700 dark:text-green-400' : 'bg-white dark:bg-black border-black dark:border-white text-black dark:text-white hover:bg-green-50 dark:hover:bg-green-950'}`}
                        >
                          {lang === 'en' ? 'Cash on site' : 'Hotově na místě'}
                        </button>
                        <button 
                          type="button"
                          onClick={() => setRsvpFormWithDraft({ ...rsvpForm, payment_method: 'prevod' }, rsvpOpen)}
                          className={`py-3 px-4 rounded-xl font-bold text-sm border-2 transition outline-none focus:ring-2 focus:ring-green-500 ${rsvpForm.payment_method === 'prevod' ? 'bg-green-50 dark:bg-green-950 border-green-600 dark:border-green-400 text-green-700 dark:text-green-400' : 'bg-white dark:bg-black border-black dark:border-white text-black dark:text-white hover:bg-green-50 dark:hover:bg-green-950'}`}
                        >
                          {lang === 'en' ? 'Bank transfer (QR)' : 'Převodem (QR kód)'}
                        </button>
                      </div>
                      {rsvpForm.payment_method === 'prevod' && (
                        <p className="text-[10px] text-amber-700 dark:text-amber-400 font-bold italic px-1">
                          * {lang === 'en' ? 'For bank transfer, the reservation is valid for 24 hours.' : 'Rezervace při platbě převodem platí 24 hodin od vytvoření.'}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 px-1">
                        {lang === 'en' ? 'Promo code (optional)' : 'Promo kód (volitelné)'}
                      </label>
                      <input
                        type="text"
                        value={(rsvpForm as any).promo_code || ''}
                        onChange={(e) => setRsvpFormWithDraft({ ...(rsvpForm as any), promo_code: e.target.value }, rsvpOpen)}
                        className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:ring-2 focus:ring-green-500"
                        placeholder={lang === 'en' ? 'e.g. PUPEN2026' : 'např. PUPEN2026'}
                      />
                    </div>

                    {rsvpEventConfig?.ticketing?.earlyAccessUntil ? (
                      <div className="rounded-xl border-2 border-amber-500 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-sm font-bold text-amber-900 dark:text-amber-100">
                        {String(tk.earlyAccess || '').replace('{date}', new Date(rsvpEventConfig.ticketing.earlyAccessUntil).toLocaleString(lang === 'en' ? 'en-GB' : 'cs-CZ'))}
                      </div>
                    ) : null}
                    {rsvpEventConfig?.ticketing?.teamEnabled ? (
                      <div className="space-y-2">
                        <label className="flex items-center gap-2 text-sm font-bold text-black dark:text-white">
                          <input type="checkbox" checked={rsvpExtras.teamMode} onChange={(e) => setRsvpExtras((p) => ({ ...p, teamMode: e.target.checked }))} />
                          {tk.teamToggle}
                        </label>
                        {rsvpExtras.teamMode ? (
                          <>
                            <input
                              value={rsvpExtras.teamName}
                              onChange={(e) => setRsvpExtras((p) => ({ ...p, teamName: e.target.value }))}
                              placeholder={tk.teamName}
                              aria-label={tk.teamName}
                              className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:ring-2 focus:ring-green-500"
                            />
                            <textarea
                              rows={4}
                              value={rsvpExtras.teamMembers}
                              onChange={(e) => setRsvpExtras((p) => ({ ...p, teamMembers: e.target.value }))}
                              placeholder={tk.teamMembers}
                              aria-label={tk.teamMembers}
                              className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:ring-2 focus:ring-green-500"
                            />
                            <div className="text-xs font-bold text-stone-600 dark:text-stone-300">
                              {String(tk.teamHint || '').replace('{min}', String(rsvpEventConfig.ticketing.teamMin ?? 1)).replace('{max}', String(rsvpEventConfig.ticketing.teamMax ?? '—'))}
                            </div>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                    {rsvpEventConfig?.ticketing?.plusOneEnabled && !rsvpExtras.teamMode ? (
                      <input
                        value={rsvpExtras.plusOneName}
                        onChange={(e) => setRsvpExtras((p) => ({ ...p, plusOneName: e.target.value }))}
                        placeholder={tk.plusOne}
                        aria-label={tk.plusOne}
                        className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:ring-2 focus:ring-green-500"
                      />
                    ) : null}

                    {(rsvpEventConfig?.registrationFields || []).filter((field) => field.is_active !== false).map((field) => {
                      const fieldLabel = lang === 'en' ? field.label_en || field.label : field.label;
                      const fieldPlaceholder = lang === 'en' ? field.placeholder_en || field.placeholder : field.placeholder;
                      const helperText = lang === 'en' ? field.helper_text_en || field.helper_text : field.helper_text;
                      const value = rsvpForm.formAnswers?.[field.field_key];

                      return (
                        <div key={field.field_key} className="space-y-1">
                          <label className="text-[10px] font-black uppercase tracking-widest text-stone-400 dark:text-stone-500 px-1">
                            {fieldLabel}
                            {field.is_required ? ' *' : ''}
                          </label>
                          {field.field_type === 'textarea' ? (
                            <textarea
                              rows={3}
                              value={typeof value === 'string' ? value : ''}
                              onChange={(e) => updateFormAnswer(field.field_key, e.target.value)}
                              placeholder={fieldPlaceholder || ''}
                              className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:ring-2 focus:ring-green-500 resize-y"
                            />
                          ) : field.field_type === 'checkbox' ? (
                            <label className="flex items-start gap-3 bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl px-5 py-4">
                              <input
                                type="checkbox"
                                checked={value === true}
                                onChange={(e) => updateFormAnswer(field.field_key, e.target.checked)}
                                className="mt-1"
                              />
                              <div className="min-w-0">
                                <div className="font-black text-black dark:text-white text-sm">{fieldLabel}</div>
                                {helperText ? <div className="text-xs font-bold text-stone-500 dark:text-stone-400">{helperText}</div> : null}
                              </div>
                            </label>
                          ) : field.field_type === 'select' ? (
                            <select
                              value={typeof value === 'string' ? value : ''}
                              onChange={(e) => updateFormAnswer(field.field_key, e.target.value)}
                              className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-4 font-bold text-black dark:text-white outline-none focus:ring-2 focus:ring-green-500"
                            >
                              <option value="">{lang === 'en' ? 'Select option' : 'Vyberte možnost'}</option>
                              {(field.options || []).map((option) => (
                                <option key={option.value} value={option.value}>
                                  {lang === 'en' ? option.label_en || option.label : option.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type={field.field_type === 'date' ? 'date' : 'text'}
                              value={typeof value === 'string' ? value : ''}
                              onChange={(e) => updateFormAnswer(field.field_key, e.target.value)}
                              placeholder={fieldPlaceholder || ''}
                              className="w-full bg-white dark:bg-black border-2 border-black dark:border-white rounded-xl px-6 py-4 font-bold text-black dark:text-white placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:ring-2 focus:ring-green-500"
                            />
                          )}
                          {helperText && field.field_type !== 'checkbox' ? (
                            <div className="text-xs font-bold text-stone-500 dark:text-stone-400 px-1">{helperText}</div>
                          ) : null}
                        </div>
                      );
                    })}

                    <label className="flex items-start gap-3 bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl px-5 py-4">
                      <input
                        type="checkbox"
                        checked={!!(rsvpForm as any).subscribe_newsletter}
                        onChange={(e) => setRsvpFormWithDraft({ ...(rsvpForm as any), subscribe_newsletter: e.target.checked }, rsvpOpen)}
                        className="mt-1"
                      />
                      <div className="min-w-0">
                        <div className="font-black text-black dark:text-white text-sm">{lang === 'en' ? 'Subscribe to newsletter' : 'Chci odebírat newsletter'}</div>
                        <div className="text-xs font-bold text-stone-500 dark:text-stone-400">{lang === 'en' ? 'You can unsubscribe anytime.' : 'Z odběru se můžete kdykoliv odhlásit.'}</div>
                      </div>
                    </label>

                    <label className="flex items-start gap-3 bg-white dark:bg-black border-2 border-black dark:border-white rounded-2xl px-5 py-4">
                      <input
                        type="checkbox"
                        checked={!!(rsvpForm as any).photo_consent}
                        onChange={(e) => setRsvpFormWithDraft({ ...(rsvpForm as any), photo_consent: e.target.checked }, rsvpOpen)}
                        className="mt-1"
                      />
                      <div className="min-w-0">
                        <div className="font-black text-black dark:text-white text-sm">{lang === 'en' ? 'I agree to be photographed for promotion (optional)' : 'Souhlasím s focením pro propagaci spolku (volitelné)'}</div>
                        <div className="text-xs font-bold text-stone-500 dark:text-stone-400">{lang === 'en' ? 'Portraits may appear on our website and social media. You can withdraw consent at gdpr@pupen.org.' : 'Fotky s vámi můžeme zveřejnit na webu a sociálních sítích. Souhlas odvoláte na gdpr@pupen.org.'}</div>
                      </div>
                    </label>
                    <PrivacyNotice lang={lang} />

                    <div className="flex gap-3 pt-4">
                      <button
                        type="button"
                        onClick={() => setRsvpOpen(null)}
                        className="flex-grow bg-white dark:bg-black border-2 border-black dark:border-white text-black dark:text-white py-4 rounded-xl font-bold hover:bg-green-50 dark:hover:bg-green-950 transition outline-none focus:ring-2 focus:ring-green-500"
                      >
                        {globalDict?.admin?.btnCancel || (lang === 'cs' ? 'Zrušit' : 'Cancel')}
                      </button>
                      <button 
                        type="button"
                        onClick={() => handleRSVP(rsvpOpen)} 
                        disabled={
                          rsvpLoading === rsvpOpen ||
                          !rsvpForm.name.trim() ||
                          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rsvpForm.email.trim())
                        }
                        className="flex-grow bg-green-600 text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 border-2 border-green-600 hover:border-green-700 hover:bg-green-700 transition disabled:opacity-50 outline-none focus:ring-2 focus:ring-green-500"
                      >
                        {rsvpLoading === rsvpOpen ? <InlinePulse className="bg-white/80" size={14} /> : <CheckCircle size={20} />}
                        {dict.rsvpBtn || (lang === 'cs' ? 'Rezervovat' : 'Reserve')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
          </Dialog>
        )}
      </div>
    </div>
  );
}
