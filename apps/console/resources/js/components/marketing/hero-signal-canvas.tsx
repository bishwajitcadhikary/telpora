import { useReducedMotion } from 'motion/react';
import { useEffect, useRef } from 'react';

interface Pulse {
    axis: 'h' | 'v';
    line: number;
    pos: number;
    speed: number;
    length: number;
    alpha: number;
}

export function HeroSignalCanvas() {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const prefersReduced = useReducedMotion();

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        let rafId = 0;
        let visible = true;
        let width = 0;
        let height = 0;
        const GRID = 48;
        const pointer = { x: -9999, y: -9999, active: false };
        let pulses: Pulse[] = [];

        const scheduleNext = () => {
            if (!prefersReduced && visible && rafId === 0) {
                rafId = window.requestAnimationFrame(draw);
            }
        };

        const spawnPulses = (w: number, h: number) => {
            const cols = Math.max(4, Math.floor(w / GRID));
            const rows = Math.max(4, Math.floor(h / GRID));
            const next: Pulse[] = [];
            for (let i = 0; i < 14; i++) {
                const isH = i % 2 === 0;
                next.push({
                    axis: isH ? 'h' : 'v',
                    line: isH ? Math.floor(((i + 1) * rows) / 15) : Math.floor(((i + 1) * cols) / 15),
                    pos: Math.random() * (isH ? w : h),
                    speed: 0.45 + (i % 4) * 0.22,
                    length: 85 + (i % 3) * 45,
                    alpha: 0.38 + (i % 3) * 0.14,
                });
            }
            pulses = next;
        };

        const resize = () => {
            const rect = canvas.getBoundingClientRect();
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            width = rect.width;
            height = rect.height;
            canvas.width = Math.max(1, Math.floor(width * dpr));
            canvas.height = Math.max(1, Math.floor(height * dpr));
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            spawnPulses(width, height);
        };

        resize();

        const onPointerMove = (event: PointerEvent) => {
            const rect = canvas.getBoundingClientRect();
            const x = event.clientX - rect.left;
            const y = event.clientY - rect.top;
            if (x >= 0 && x <= rect.width && y >= 0 && y <= rect.height) {
                pointer.x = x;
                pointer.y = y;
                pointer.active = true;
            } else {
                pointer.active = false;
            }
        };

        const observer = new IntersectionObserver(
            (entries) => {
                const nextVisible = entries[0]?.isIntersecting ?? true;
                visible = nextVisible;
                if (!visible && rafId !== 0) {
                    window.cancelAnimationFrame(rafId);
                    rafId = 0;
                } else if (visible) {
                    scheduleNext();
                }
            },
            { threshold: 0.02 },
        );
        observer.observe(canvas);
        window.addEventListener('resize', resize, { passive: true });
        window.addEventListener('pointermove', onPointerMove, { passive: true });

        const draw = () => {
            rafId = 0;
            if (!visible) {
                return;
            }

            const isDark = document.documentElement.classList.contains('dark');
            ctx.clearRect(0, 0, width, height);

            // Subtle architectural grid lines
            ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.045)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (let x = GRID; x < width; x += GRID) {
                ctx.moveTo(x + 0.5, 0);
                ctx.lineTo(x + 0.5, height);
            }
            for (let y = GRID; y < height; y += GRID) {
                ctx.moveTo(0, y + 0.5);
                ctx.lineTo(width, y + 0.5);
            }
            ctx.stroke();

            // Intersection cross-dots illuminated near cursor
            for (let x = GRID; x < width; x += GRID) {
                for (let y = GRID; y < height; y += GRID) {
                    let boost = 0;
                    if (pointer.active) {
                        const dx = x - pointer.x;
                        const dy = y - pointer.y;
                        const dist = Math.hypot(dx, dy);
                        if (dist < 220) {
                            boost = 1 - dist / 220;
                        }
                    }
                    if (boost > 0.04) {
                        ctx.fillStyle = isDark
                            ? `rgba(196, 229, 138, ${0.14 + boost * 0.62})`
                            : `rgba(74, 124, 34, ${0.12 + boost * 0.45})`;
                        ctx.beginPath();
                        ctx.arc(x + 0.5, y + 0.5, 1.4 + boost * 1.4, 0, Math.PI * 2);
                        ctx.fill();
                    }
                }
            }

            // Soft cursor ambient bloom (Telpora lime only)
            if (pointer.active) {
                const halo = ctx.createRadialGradient(pointer.x, pointer.y, 0, pointer.x, pointer.y, 240);
                if (isDark) {
                    halo.addColorStop(0, 'rgba(196, 229, 138, 0.11)');
                    halo.addColorStop(1, 'rgba(196, 229, 138, 0)');
                } else {
                    halo.addColorStop(0, 'rgba(196, 229, 138, 0.24)');
                    halo.addColorStop(1, 'rgba(196, 229, 138, 0)');
                }
                ctx.fillStyle = halo;
                ctx.fillRect(pointer.x - 240, pointer.y - 240, 480, 480);
            }

            // Traveling light-comet pulses along grid lanes
            for (const p of pulses) {
                if (!prefersReduced) {
                    p.pos += p.speed;
                    const limit = p.axis === 'h' ? width + p.length : height + p.length;
                    if (p.pos > limit) {
                        p.pos = -p.length;
                    }
                }

                const coord = p.line * GRID + 0.5;
                if (p.axis === 'h' && coord < height) {
                    const grad = ctx.createLinearGradient(p.pos - p.length, coord, p.pos, coord);
                    const c = isDark ? '196, 229, 138' : '74, 124, 34';
                    grad.addColorStop(0, `rgba(${c}, 0)`);
                    grad.addColorStop(0.75, `rgba(${c}, ${p.alpha * 0.6})`);
                    grad.addColorStop(1, isDark ? 'rgba(255, 255, 255, 0.85)' : `rgba(${c}, ${p.alpha})`);
                    ctx.strokeStyle = grad;
                    ctx.lineWidth = 1.5;
                    ctx.beginPath();
                    ctx.moveTo(p.pos - p.length, coord);
                    ctx.lineTo(p.pos, coord);
                    ctx.stroke();
                } else if (p.axis === 'v' && coord < width) {
                    const grad = ctx.createLinearGradient(coord, p.pos - p.length, coord, p.pos);
                    const c = isDark ? '196, 229, 138' : '74, 124, 34';
                    grad.addColorStop(0, `rgba(${c}, 0)`);
                    grad.addColorStop(0.75, `rgba(${c}, ${p.alpha * 0.6})`);
                    grad.addColorStop(1, isDark ? 'rgba(255, 255, 255, 0.85)' : `rgba(${c}, ${p.alpha})`);
                    ctx.strokeStyle = grad;
                    ctx.lineWidth = 1.5;
                    ctx.beginPath();
                    ctx.moveTo(coord, p.pos - p.length);
                    ctx.lineTo(coord, p.pos);
                    ctx.stroke();
                }
            }

            scheduleNext();
        };

        draw();

        return () => {
            window.cancelAnimationFrame(rafId);
            observer.disconnect();
            window.removeEventListener('resize', resize);
            window.removeEventListener('pointermove', onPointerMove);
        };
    }, [prefersReduced]);

    return (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
            <canvas ref={canvasRef} className="size-full opacity-90" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_75%_60%_at_50%_0%,transparent_25%,var(--background)_92%)]" />
            <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-background to-transparent" />
        </div>
    );
}
