import React, { useEffect, useRef, useState } from 'react';
import appIconImg from '../assets/images/terragms_emblem.png';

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
      className={`fixed inset-0 z-[2000] h-screen h-[100dvh] w-screen flex flex-col items-center justify-between bg-[#F5F6F3] dark:bg-[#141920] text-[#111827] dark:text-[#E6EDF3] px-6 py-10 pt-safe pb-safe select-none transition-opacity duration-300 ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="flex-1 flex flex-col items-center justify-center w-full max-w-md gap-6">
        <div className="w-full rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-6 flex flex-col items-center gap-6">
          {/* Dual Institutional Logos: TerraGMS (Left) & BMKG (Right) */}
          <div className="flex items-center justify-center gap-5 sm:gap-7">
            <div className="flex flex-col items-center gap-2">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-[#16324F] p-1 flex items-center justify-center overflow-hidden">
                {!terraLogoErr ? (
                  <img
                    src={appIconImg}
                    alt="Logo TerraGMS"
                    onError={() => setTerraLogoErr(true)}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="font-display text-base font-bold text-white">TerraGMS</span>
                )}
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#1E40AF] dark:text-blue-400 tracking-wide">
                TerraGMS
              </span>
            </div>

            <div className="h-14 w-px bg-[#CBD2D9] dark:bg-[#2B3544]" aria-hidden="true" />

            <div className="flex flex-col items-center gap-2">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded border border-[#CBD2D9] dark:border-[#2B3544] bg-white p-2 flex items-center justify-center overflow-hidden">
                {!bmkgLogoErr ? (
                  <img
                    src={BMKG_LOGO_URL}
                    alt="Logo BMKG"
                    onError={() => setBmkgLogoErr(true)}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="font-display text-base font-bold text-slate-900">BMKG</span>
                )}
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#4B5563] dark:text-slate-300 tracking-wide">
                BMKG
              </span>
            </div>
          </div>

          {/* App Title */}
          <div className="text-center border-t border-[#CBD2D9] dark:border-[#2B3544] pt-4 w-full">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#111827] dark:text-[#E6EDF3]">
              TerraGMS
            </h1>
            <p className="text-xs sm:text-sm text-[#1E40AF] dark:text-blue-400 font-medium mt-1">
              Geophysical Mapping Studio
            </p>
          </div>

          {/* Precision Loading Indicator */}
          <div className="w-52 flex flex-col items-center gap-2">
            <div className="w-full h-1 rounded-sm bg-[#ECEDE8] dark:bg-[#10151B] overflow-hidden">
              <div className="h-full w-1/2 rounded-sm bg-[#1E40AF] dark:bg-blue-500 animate-[splash-load_1.2s_ease-in-out_infinite]" />
            </div>
            <span className="text-[11px] font-mono text-[#4B5563] dark:text-slate-400">
              Memuat peta &amp; katalog seismik…
            </span>
          </div>
        </div>
      </div>

      {/* Creator Attribution at Bottom */}
      <div className="w-full max-w-md rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] px-4 py-3 text-center">
        <div className="text-xs font-semibold text-[#111827] dark:text-[#E6EDF3] tracking-wide">
          Create by Yanuar Harry
        </div>
        <div className="text-[11px] font-mono text-[#1E40AF] dark:text-blue-400 font-medium mt-0.5">
          Stasiun Geofisika Kelas I Deli Serdang · Tahun 2026
        </div>
      </div>
    </div>
  );
};
