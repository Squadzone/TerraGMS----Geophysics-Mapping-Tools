import React, { useEffect, useRef, useState } from 'react';
import appIconImg from '../assets/images/terragmt_app_icon_1796131608349.jpg';

interface SplashScreenProps {
  isLoading?: boolean;
  onDone?: () => void;
}

const BMKG_LOGO_URL = '/assets/aistudio/logo-bmkg_18e138cc.png';

export const SplashScreen: React.FC<SplashScreenProps> = ({ isLoading = false, onDone }) => {
  const [fading, setFading] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [minElapsed, setMinElapsed] = useState(false);
  const [bmkgLogoErr, setBmkgLogoErr] = useState(false);
  const [terraLogoErr, setTerraLogoErr] = useState(false);
  const finishedRef = useRef(false);

  // Enforce a brief minimum display so the splash transitions smoothly, plus a hard safety cap
  useEffect(() => {
    const minTimer = setTimeout(() => setMinElapsed(true), 850);
    const maxTimer = setTimeout(() => {
      if (!finishedRef.current) {
        finishedRef.current = true;
        setFading(true);
        setTimeout(() => {
          setHidden(true);
          onDone?.();
        }, 380);
      }
    }, 2600);

    return () => {
      clearTimeout(minTimer);
      clearTimeout(maxTimer);
    };
  }, [onDone]);

  useEffect(() => {
    if (minElapsed && !isLoading && !finishedRef.current) {
      finishedRef.current = true;
      setFading(true);
      const timer = setTimeout(() => {
        setHidden(true);
        onDone?.();
      }, 380);
      return () => clearTimeout(timer);
    }
  }, [minElapsed, isLoading, onDone]);

  if (hidden) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Memuat TerraGMS"
      className={`fixed inset-0 z-[2000] h-screen h-[100dvh] w-screen flex flex-col items-center justify-between bg-[#0D100F] text-stone-100 px-6 py-10 pt-safe pb-safe select-none transition-opacity duration-400 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="flex-1 flex flex-col items-center justify-center w-full max-w-md gap-6">
        {/* Dual Institutional Logos: TerraGMS (Left) & BMKG (Right) */}
        <div className="flex items-center justify-center gap-5 sm:gap-7">
          <div className="flex flex-col items-center gap-2">
            <div className="w-22 h-22 sm:w-26 sm:h-26 rounded-2xl border border-teal-500/40 bg-[#151A18] p-1 shadow-xl flex items-center justify-center overflow-hidden">
              {!terraLogoErr ? (
                <img
                  src={appIconImg}
                  alt="Logo TerraGMS"
                  onError={() => setTerraLogoErr(true)}
                  className="w-full h-full rounded-xl object-cover"
                />
              ) : (
                <span className="font-display text-lg font-bold text-teal-400">TerraGMS</span>
              )}
            </div>
            <span className="font-mono text-[11px] font-semibold text-teal-400 tracking-wide">
              TerraGMS
            </span>
          </div>

          <div className="h-14 w-px bg-[#27312D]" aria-hidden="true" />

          <div className="flex flex-col items-center gap-2">
            <div className="w-22 h-22 sm:w-26 sm:h-26 rounded-2xl border border-stone-300/80 bg-white p-2 shadow-xl flex items-center justify-center overflow-hidden">
              {!bmkgLogoErr ? (
                <img
                  src={BMKG_LOGO_URL}
                  alt="Logo BMKG"
                  onError={() => setBmkgLogoErr(true)}
                  className="w-full h-full object-contain"
                />
              ) : (
                <span className="font-display text-base font-bold text-stone-900">BMKG</span>
              )}
            </div>
            <span className="font-mono text-[11px] font-semibold text-stone-300 tracking-wide">
              BMKG
            </span>
          </div>
        </div>

        {/* App Title */}
        <div className="text-center">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-stone-100">
            TerraGMS
          </h1>
          <p className="text-xs sm:text-sm text-teal-400 font-medium mt-1">
            Geophysical Mapping Studio
          </p>
        </div>

        {/* Subtle Loading Indicator */}
        <div className="w-48 flex flex-col items-center gap-2">
          <div className="w-full h-1 rounded-full bg-[#1E2522] overflow-hidden">
            <div className="h-full w-1/2 rounded-full bg-teal-500 animate-[splash-load_1.2s_ease-in-out_infinite]" />
          </div>
          <span className="text-[11px] font-mono text-stone-400">
            Memuat peta &amp; katalog seismik…
          </span>
        </div>
      </div>

      {/* Creator Attribution at Bottom */}
      <div className="w-full max-w-md rounded-lg border border-[#27312D] bg-[#151A18]/90 px-4 py-3 text-center shadow-lg">
        <div className="text-xs font-semibold text-stone-100 tracking-wide">
          Create by Yanuar Harry
        </div>
        <div className="text-[11px] text-amber-400 font-medium mt-0.5">
          Stasiun Geofisika Kelas I Deli Serdang · Tahun 2026
        </div>
      </div>
    </div>
  );
};
