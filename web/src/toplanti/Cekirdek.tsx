// Konsey Odası · kodla çizilen canlı enerji çekirdekleri (statik görsel yok).
// jarvis: mavi/camgöbeği, iç içe dönen HUD halkaları, sese duyarlı merkez.
// ultron: kırmızı/turuncu, düzensiz parçacıklar, kıvılcımlar, nabız gibi atan plazma çekirdeği.
// Konuşan taraf parlar ve titreşir; konuşmayan taraf yavaşlar ve soluklaşır.
import { useEffect, useRef } from 'react';
import { voice } from '../lib/speech';

type Tur = 'jarvis' | 'ultron';

export default function Cekirdek({ tur, aktif, soluk = false }: { tur: Tur; aktif: boolean; soluk?: boolean }) {
  const kutu = useRef<HTMLCanvasElement | null>(null);
  const canli = useRef(aktif);
  const sonuk = useRef(soluk);
  useEffect(() => { canli.current = aktif; }, [aktif]);
  useEffect(() => { sonuk.current = soluk; }, [soluk]);

  useEffect(() => {
    const cv = kutu.current;
    const ctx = cv?.getContext('2d');
    if (!cv || !ctx) return;

    let w = 1, h = 1, raf = 0;
    const boyut = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = cv.getBoundingClientRect();
      w = Math.max(1, Math.round(r.width));
      h = Math.max(1, Math.round(r.height));
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    boyut();
    const ro = new ResizeObserver(boyut);
    ro.observe(cv);

    // Ultron'un küresi için sabit parçacık dağılımı (döner, her karede yeniden üretilmez)
    const taneler: [number, number, number][] = [];
    for (let i = 0; i < 260; i++) {
      const y = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      taneler.push([r * Math.cos(a), y, r * Math.sin(a)]);
    }

    let seviye = 0.12;
    const t0 = performance.now();

    const jarvis = (t: number, R: number) => {
      const cx = w / 2, cy = h / 2;
      const lv = seviye;
      const hiz = canli.current ? 2.2 : sonuk.current ? 0.4 : 0.9;
      const s = (t / 1000) * hiz;

      const halo = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.08);
      halo.addColorStop(0, `rgba(140, 240, 255, ${0.2 + lv * 0.34})`);
      halo.addColorStop(0.42, 'rgba(30, 140, 210, 0.12)');
      halo.addColorStop(1, 'rgba(4, 10, 20, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.08, 0, Math.PI * 2);
      ctx.fill();

      const yay = (rx: number, ry: number, don: number, bas: number, uzun: number, renk: string, kalin: number, dash: number[]) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(don);
        ctx.strokeStyle = renk;
        ctx.lineWidth = kalin;
        ctx.setLineDash(dash);
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, bas, bas + uzun);
        ctx.stroke();
        ctx.restore();
      };

      // iç içe HUD halkaları: farklı hız ve yön
      yay(R * 0.99, R * 0.58, s * 0.55, 0, Math.PI * 2, `rgba(77, 225, 255, ${0.3 + lv * 0.3})`, 1.2, [26, 14]);
      yay(R * 0.92, R * 0.7, -s * 0.42, 0, Math.PI * 2, `rgba(150, 245, 255, ${0.2 + lv * 0.22})`, 1, [8, 18]);
      yay(R * 0.79, R * 0.79, s * 0.95, -0.5, Math.PI * 0.62, `rgba(170, 248, 255, ${0.55 + lv * 0.4})`, 2, []);
      yay(R * 0.79, R * 0.79, s * 0.95, Math.PI * 0.8, Math.PI * 0.5, `rgba(150, 240, 255, ${0.4 + lv * 0.4})`, 2, []);
      yay(R * 0.87, R * 0.87, -s * 0.24, 0, Math.PI * 2, `rgba(90, 205, 255, ${0.18 + lv * 0.18})`, 0.8, [2, 9]);

      // kadran
      const tick = 72;
      for (let i = 0; i < tick; i++) {
        const a = (i / tick) * Math.PI * 2 + s * 0.07;
        const uzun = i % 6 === 0 ? R * 0.055 : R * 0.026;
        const r0 = R * 1.0;
        ctx.strokeStyle = `rgba(130, 228, 255, ${i % 6 === 0 ? 0.3 + lv * 0.32 : 0.12})`;
        ctx.lineWidth = i % 6 === 0 ? 1.4 : 0.8;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * (r0 + uzun), cy + Math.sin(a) * (r0 + uzun));
        ctx.stroke();
      }

      // ses dalgası halkası
      const bar = 84;
      for (let i = 0; i < bar; i++) {
        const a = (i / bar) * Math.PI * 2;
        const dalga = Math.abs(Math.sin(i * 0.7 + s * 2.6)) * 0.55 + Math.abs(Math.sin(i * 0.31 - s * 1.7)) * 0.45;
        const uzun = R * 0.03 + lv * R * 0.26 * dalga;
        const r0 = R * 0.6;
        const alfa = 0.18 + lv * 0.66;
        ctx.strokeStyle = i % 7 === 0 ? `rgba(220, 250, 255, ${alfa})` : `rgba(110, 225, 255, ${alfa})`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * (r0 + uzun), cy + Math.sin(a) * (r0 + uzun));
        ctx.stroke();
      }

      // merkez: mavi enerji çekirdeği
      const cr = R * 0.3 * (1 + lv * 0.34);
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr);
      core.addColorStop(0, 'rgba(255, 255, 255, 0.98)');
      core.addColorStop(0.3, 'rgba(190, 246, 255, 0.9)');
      core.addColorStop(0.64, `rgba(60, 190, 255, ${0.45 + lv * 0.3})`);
      core.addColorStop(1, 'rgba(12, 70, 150, 0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(210, 250, 255, ${0.45 + lv * 0.45})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, cr * 0.62, 0, Math.PI * 2);
      ctx.stroke();
    };

    const ultron = (t: number, R: number) => {
      const cx = w / 2, cy = h / 2;
      const lv = seviye;
      const hiz = canli.current ? 1 : sonuk.current ? 0.25 : 0.55;
      const s = (t / 1000) * hiz;
      const titrek = canli.current ? 1 : 0.3;
      const sarsinti = canli.current ? (Math.random() - 0.5) * R * 0.035 : 0;

      const halo = ctx.createRadialGradient(cx, cy, R * 0.08, cx, cy, R * 1.08);
      halo.addColorStop(0, `rgba(255, 140, 60, ${0.22 + lv * 0.3})`);
      halo.addColorStop(0.45, 'rgba(180, 30, 10, 0.13)');
      halo.addColorStop(1, 'rgba(10, 2, 0, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.08, 0, Math.PI * 2);
      ctx.fill();

      // düzensiz, kırık dış kabuk
      const kirik = (r: number, renk: string, kalin: number) => {
        ctx.strokeStyle = renk;
        ctx.lineWidth = kalin;
        ctx.beginPath();
        const n = 64;
        for (let i = 0; i <= n; i++) {
          const a = (i / n) * Math.PI * 2;
          const g = 1 + Math.sin(a * 5 + s * 3.1) * 0.06 + Math.sin(a * 9 - s * 4.4) * 0.04 + (Math.random() - 0.5) * 0.025 * titrek;
          const rr = r * g;
          const x = cx + Math.cos(a) * rr, y = cy + Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.stroke();
      };
      kirik(R * 0.99, `rgba(255, 70, 30, ${0.24 + lv * 0.36})`, 1.1);
      kirik(R * 0.83, `rgba(255, 150, 70, ${0.13 + lv * 0.22})`, 0.8);

      // parçacık küresi
      const ay = s * 0.28;
      const ax = 0.5 + Math.sin(s * 0.4) * 0.3;
      const cA = Math.cos(ay), sA = Math.sin(ay), cB = Math.cos(ax), sB = Math.sin(ax);
      for (const [x, y, z] of taneler) {
        const x1 = x * cA - z * sA;
        const z1 = x * sA + z * cA;
        const y1 = y * cB - z1 * sB;
        const z2 = y * sB + z1 * cB;
        const k = 1 / (2 - z2);
        const dalga = 1 + Math.sin(s * 5 + x * 6 + y * 4) * 0.07 * titrek;
        const px = cx + x1 * k * R * 0.95 * dalga + sarsinti;
        const py = cy + y1 * k * R * 0.95 * dalga + sarsinti;
        const derinlik = (z2 + 1) / 2;
        const boy = 0.7 + derinlik * 1.9;
        const alfa = 0.16 + derinlik * (0.55 + lv * 0.4);
        ctx.fillStyle = derinlik > 0.62
          ? `rgba(255, 228, 160, ${alfa})`
          : derinlik > 0.32
            ? `rgba(255, 130, 50, ${alfa})`
            : `rgba(200, 40, 20, ${alfa})`;
        ctx.beginPath();
        ctx.arc(px, py, boy, 0, Math.PI * 2);
        ctx.fill();
        if (boy > 1.7) {
          ctx.fillStyle = `rgba(255, 110, 40, ${alfa * 0.16})`;
          ctx.beginPath();
          ctx.arc(px, py, boy * 2.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // sinaptik elektrik ağları
      const simsek = 7;
      for (let b = 0; b < simsek; b++) {
        const bas = Math.random() * Math.PI * 2;
        const uzunluk = R * (0.45 + Math.random() * 0.6);
        const bolum = 5;
        ctx.strokeStyle = `rgba(255, ${140 + Math.random() * 90 | 0}, ${60 + Math.random() * 80 | 0}, ${0.25 + lv * 0.5})`;
        ctx.lineWidth = 0.7 + Math.random() * 1.1;
        ctx.beginPath();
        ctx.moveTo(cx + sarsinti, cy + sarsinti);
        for (let i = 1; i <= bolum; i++) {
          const a = bas + (Math.random() - 0.5) * 0.9;
          const r = (uzunluk * i) / bolum;
          ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        }
        ctx.stroke();
      }

      // kıvılcımlar: dışa savrulan kor parçaları
      const kivilcim = 16;
      for (let i = 0; i < kivilcim; i++) {
        const a = Math.random() * Math.PI * 2;
        const r0 = R * (0.3 + Math.random() * 0.25);
        const r1 = r0 + R * (0.15 + Math.random() * 0.35) * (0.5 + lv * 0.8);
        ctx.strokeStyle = Math.random() < 0.5
          ? `rgba(255, 220, 140, ${0.3 + lv * 0.55})`
          : `rgba(255, 110, 40, ${0.25 + lv * 0.5})`;
        ctx.lineWidth = 0.6 + Math.random() * 1.3;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a + 0.1) * r1, cy + Math.sin(a + 0.1) * r1);
        ctx.stroke();
      }

      // merkez: nabız gibi atan plazma çekirdeği
      const nabiz = 1 + Math.sin(s * 6.3) * 0.06 * titrek;
      const cr = R * 0.29 * (1 + lv * 0.36) * nabiz;
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr);
      core.addColorStop(0, 'rgba(255, 250, 232, 0.98)');
      core.addColorStop(0.22, 'rgba(255, 196, 110, 0.92)');
      core.addColorStop(0.55, `rgba(255, 80, 25, ${0.6 + lv * 0.3})`);
      core.addColorStop(1, 'rgba(120, 10, 0, 0)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx + sarsinti, cy + sarsinti, cr, 0, Math.PI * 2);
      ctx.fill();
    };

    const ciz = (now: number) => {
      const t = now - t0;
      const R = Math.min(w, h) * 0.44;
      ctx.clearRect(0, 0, w, h);
      const hedef = canli.current ? Math.min(1, voice.level() * 1.5) : 0;
      if (tur === 'ultron' && canli.current) {
        // Ultron'un sesi ayrı <audio> öğesinde çalar; öfkeyi kendi titreşimiyle göster
        seviye += (Math.max(hedef, 0.45 + Math.random() * 0.55) - seviye) * 0.35;
      } else if (tur === 'ultron') {
        seviye += (0.14 + Math.random() * 0.06 - seviye) * 0.1;
      } else {
        seviye += (Math.max(hedef, 0.1 + Math.sin(t / 900) * 0.03) - seviye) * 0.16;
      }
      ctx.globalAlpha = sonuk.current ? 0.5 : 1;
      if (tur === 'jarvis') jarvis(t, R); else ultron(t, R);
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(ciz);
    };
    raf = requestAnimationFrame(ciz);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [tur]);

  return <canvas ref={kutu} className="konsey-canvas" aria-hidden="true" />;
}
