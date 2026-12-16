'use client';

import React, { useRef } from 'react';
import { smallButtonClass } from '@/app/components/ui/formStyles';

/** Podpis prstem nebo myší (DOC-041); vrací PNG jako data URL, prázdný = undefined. */
export default function SignaturePad({ label, clear, onChange }: { label: string; clear: string; onChange: (png: string | undefined) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - box.left) * e.currentTarget.width) / box.width, ((e.clientY - box.top) * e.currentTarget.height) / box.height] as const;
  };
  const stop = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onChange(canvas.current?.toDataURL('image/png'));
  };
  return (
    <div className="space-y-2">
      <p className="text-xs font-black uppercase text-black dark:text-white">{label}</p>
      <canvas
        ref={canvas}
        width={500}
        height={150}
        aria-label={label}
        className="w-full max-w-md touch-none rounded-xl border-2 border-black bg-white dark:border-white"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drawing.current = true;
          const ctx = e.currentTarget.getContext('2d')!;
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';
          ctx.strokeStyle = '#000';
          ctx.beginPath();
          ctx.moveTo(...point(e));
        }}
        onPointerMove={(e) => {
          if (!drawing.current) return;
          const ctx = e.currentTarget.getContext('2d')!;
          ctx.lineTo(...point(e));
          ctx.stroke();
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
      />
      <button type="button" className={smallButtonClass} onClick={() => { canvas.current?.getContext('2d')?.clearRect(0, 0, 500, 150); onChange(undefined); }}>{clear}</button>
    </div>
  );
}
