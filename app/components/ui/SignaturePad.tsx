'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';
import { smallButtonClass } from '@/app/components/ui/formStyles';

type Props = {
  label: string;
  clearLabel: string;
  hint?: string;
  /** Vrací PNG data URL, nebo prázdný řetězec po smazání. */
  onChange: (dataUrl: string) => void;
  width?: number;
  height?: number;
};

/** Plátno pro vlastnoruční podpis (myš, dotyk, pero). Výstup je oříznuté PNG. */
export default function SignaturePad({ label, clearLabel, hint, onChange, width = 560, height = 200 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, []);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) * canvas.width) / rect.width, y: ((e.clientY - rect.top) * canvas.height) / rect.height };
  };

  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.01, p.y);
    ctx.stroke();
  };

  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const p = point(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    setEmpty(false);
    onChange(canvas.toDataURL('image/png'));
  };

  const clear = () => {
    const canvas = canvasRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    setEmpty(true);
    onChange('');
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-bold text-black dark:text-white">{label}</p>
      {hint ? <p className="text-xs font-medium text-black/70 dark:text-white/70">{hint}</p> : null}
      <div className="overflow-hidden rounded-xl border-2 border-black bg-white dark:border-white">
        <canvas ref={canvasRef} width={width} height={height} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label={label} data-testid="signature-canvas" className="h-auto w-full cursor-crosshair" style={{ touchAction: 'none' }} />
      </div>
      <button type="button" onClick={clear} disabled={empty} className={smallButtonClass}>
        <Eraser size={14} aria-hidden="true" />
        {clearLabel}
      </button>
    </div>
  );
}
