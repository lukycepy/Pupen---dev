'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import ErrorScreen from '@/app/components/site/ErrorScreen';
import cs from '@/dictionaries/cs.json';
import en from '@/dictionaries/en.json';
import type { Dictionary } from '@/lib/dictionary-types';

/** 404 v jazykových routách (WEB-029) s malou skrytou hrou (7× klik na tip = Traktor Run). */
export default function NotFound() {
  const pathname = usePathname();
  const [clicks, setClicks] = useState(0);
  const [showGame, setShowGame] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  
  // Detekce jazyka z URL (předpokládá /cs/... nebo /en/...)
  const lang = pathname?.split('/')[1] === 'en' ? 'en' : 'cs';

  const dict = (lang === 'en' ? en : cs) as Dictionary;
  const gameText = useMemo(() => {
    const t = ((lang === 'en' ? en : cs) as Dictionary).notFound;
    return { hint: t.gameHint, title: t.gameTitle, start: t.gameStart, close: t.gameClose, over: t.gameOver };
  }, [lang]);

  useEffect(() => {
    if (!showGame) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.max(1, Math.floor(window.devicePixelRatio || 1));
    const w = 520;
    const h = 180;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    ctx.scale(dpr, dpr);

    let running = true;
    let y = 0;
    let vy = 0;
    let score = 0;
    let speed = 3.2;
    const groundY = h - 36;
    const obstacles: { x: number; w: number; h: number }[] = [];
    let nextObstacleAt = 40;

    const spawn = () => {
      const ow = 10 + Math.random() * 18;
      const oh = 14 + Math.random() * 26;
      obstacles.push({ x: w + 20, w: ow, h: oh });
      nextObstacleAt = 35 + Math.random() * 45;
    };

    const reset = () => {
      y = 0;
      vy = 0;
      score = 0;
      speed = 3.2;
      obstacles.length = 0;
      nextObstacleAt = 40;
      running = true;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      e.preventDefault();
      if (!running) {
        reset();
        return;
      }
      if (y === 0) vy = 9.5;
    };
    window.addEventListener('keydown', onKeyDown);

    const loop = () => {
      rafRef.current = window.requestAnimationFrame(loop);
      ctx.clearRect(0, 0, w, h);

      ctx.fillStyle = '#0c0a09';
      ctx.fillRect(0, 0, w, h);

      ctx.fillStyle = 'rgba(22,163,74,0.12)';
      ctx.beginPath();
      ctx.arc(w - 50, 30, 80, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#27272a';
      ctx.fillRect(0, groundY, w, 2);

      ctx.fillStyle = '#e7e5e4';
      ctx.font = '12px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.fillText(`${gameText.title} • ${gameText.start} • ${Math.floor(score)}`, 14, 18);

      if (running) {
        score += 0.08 * speed;
        speed = Math.min(7, speed + 0.0006);

        if (vy !== 0 || y !== 0) {
          y = Math.max(0, y + vy);
          vy = vy - 0.55;
          if (y === 0) vy = 0;
        }

        nextObstacleAt -= 1;
        if (nextObstacleAt <= 0) spawn();

        for (const ob of obstacles) ob.x -= speed;
        while (obstacles.length && obstacles[0].x + obstacles[0].w < -10) obstacles.shift();
      }

      const tx = 70;
      const ty = groundY - 18 - y;
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(tx, ty, 26, 18);
      ctx.fillStyle = '#0c0a09';
      ctx.fillRect(tx + 4, ty + 5, 6, 6);
      ctx.fillStyle = '#e7e5e4';
      ctx.fillText('🚜', tx - 2, ty + 16);

      ctx.fillStyle = '#ef4444';
      for (const ob of obstacles) {
        const ox = ob.x;
        const oy = groundY - ob.h;
        ctx.fillRect(ox, oy, ob.w, ob.h);
        const hit =
          running &&
          tx + 20 > ox &&
          tx < ox + ob.w &&
          ty + 16 > oy &&
          ty < oy + ob.h;
        if (hit) running = false;
      }

      if (!running) {
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fff';
        ctx.font = '16px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
        ctx.fillText(gameText.over, 110, 98);
      }
    };

    loop();
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (rafRef.current != null) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [gameText.title, gameText.start, gameText.over, showGame]);

  return (
    <div className="relative">
      <ErrorScreen kind="404" lang={lang} dict={dict}>
        <button
          type="button"
          onClick={() => {
            const n = clicks + 1;
            setClicks(n);
            if (n >= 7) {
              setShowGame(true);
              setClicks(0);
            }
          }}
          className="text-[10px] font-black uppercase tracking-[0.2em] text-stone-600 hover:text-green-700 dark:text-stone-400 dark:hover:text-green-400"
        >
          {gameText.hint}
        </button>
      </ErrorScreen>
      {showGame ? (
        <div className="absolute inset-0 bg-black/70 flex items-center justify-center p-6 z-50">
          <div className="w-full max-w-xl bg-white dark:bg-black rounded-[2.5rem] border-2 border-black dark:border-white p-8">
            <div className="flex items-center justify-between gap-4 mb-6">
              <div className="font-black text-xl">{gameText.title}</div>
              <button
                type="button"
                onClick={() => setShowGame(false)}
                className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest border-2 border-black dark:border-white bg-white dark:bg-black text-black dark:text-white hover:bg-green-50 dark:hover:bg-green-950 transition"
              >
                {gameText.close}
              </button>
            </div>
            <div className="flex justify-center">
              <canvas ref={canvasRef} className="rounded-2xl border-2 border-black dark:border-white" />
            </div>
            <div className="font-medium text-sm mt-5">{gameText.start}</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
