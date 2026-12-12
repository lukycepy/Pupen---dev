'use client';

import React, { useState } from 'react';
import { supabase } from '@/lib/supabase';
import Dialog from '@/app/components/ui/Dialog';
import SignaturePad from '@/app/components/ui/SignaturePad';
import { useDictionary } from '@/app/context/DictionaryContext';
import { useToast } from '@/app/context/ToastContext';

type Props = { loanId: string; kind: 'handover' | 'return'; defaultBorrower: string; onClose: () => void };

function saveBlob(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 5000);
}

/** Předání / vrácení s podpisem obou stran na tabletu nebo myší → PDF protokol. */
export default function LoanProtocolDialog({ loanId, kind, defaultBorrower, onClose }: Props) {
  const t = (useDictionary() as unknown as { loanProtocol: Record<string, string> }).loanProtocol;
  const { showToast } = useToast();
  const handover = kind === 'handover';
  const [giver, setGiver] = useState(handover ? '' : defaultBorrower);
  const [receiver, setReceiver] = useState(handover ? defaultBorrower : '');
  const [note, setNote] = useState('');
  const [giverSig, setGiverSig] = useState<string | null>(null);
  const [receiverSig, setReceiverSig] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = 'w-full rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-green-500';

  const submit = async () => {
    setBusy(true);
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch('/api/admin/inventory/protocol', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` },
        body: JSON.stringify({ loan_id: loanId, kind, giver_name: giver, receiver_name: receiver, giver_signature: giverSig, receiver_signature: receiverSig, note }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(t[`err_${j?.error}`] || String(j?.error || res.status));
      }
      saveBlob(await res.blob(), `${handover ? 'predavaci' : 'vratny'}-protokol-${loanId.slice(0, 8)}.pdf`);
      showToast(t.saved, 'success');
      onClose();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Error', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      closeOnBackdrop={false}
      ariaLabel={handover ? t.titleHandover : t.titleReturn}
      overlayClassName="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[30000] flex items-center justify-center p-4"
      panelClassName="w-full max-w-2xl max-h-[95vh] overflow-y-auto bg-white rounded-[2rem] border border-stone-100 shadow-2xl p-6 space-y-4"
    >
      <h3 className="text-lg font-black">{handover ? t.titleHandover : t.titleReturn}</h3>
      <p className="text-xs text-stone-500">{t.hint}</p>
      <div className="grid gap-3 md:grid-cols-2">
        <input className={input} placeholder={t.giverName} value={giver} onChange={(e) => setGiver(e.target.value)} />
        <input className={input} placeholder={t.receiverName} value={receiver} onChange={(e) => setReceiver(e.target.value)} />
      </div>
      <textarea className={input} placeholder={t.note} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="grid gap-4 md:grid-cols-2">
        <SignaturePad label={t.giverSignature} clearLabel={t.clear} onChange={setGiverSig} />
        <SignaturePad label={t.receiverSignature} clearLabel={t.clear} onChange={setReceiverSig} />
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="rounded-xl border border-stone-200 px-4 py-2 text-[10px] font-black uppercase tracking-widest" onClick={onClose} disabled={busy}>{t.cancel}</button>
        <button type="button" className="rounded-xl bg-green-700 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-white disabled:opacity-50" disabled={busy || !giver.trim() || !receiver.trim() || !giverSig || !receiverSig} onClick={() => void submit()}>{t.submit}</button>
      </div>
    </Dialog>
  );
}
