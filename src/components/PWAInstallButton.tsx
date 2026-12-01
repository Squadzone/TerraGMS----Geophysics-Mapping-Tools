import React, { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 rounded bg-[#1E40AF] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-700 px-3 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
        title="Pasang TerraGMS di layar utama Android atau desktop"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Pasang App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="inline-flex items-center gap-1.5 rounded border border-[#CBD2D9] dark:border-[#2B3544] px-3 py-2 text-xs font-medium text-[#111827] dark:text-[#E6EDF3] hover:bg-[#ECEDE8] dark:hover:bg-[#1B222C] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>Pasang</span>
        </button>

        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-md border border-[#CBD2D9] dark:border-[#2B3544] bg-white dark:bg-[#1B222C] p-6">
              <h3 className="text-base font-semibold text-[#111827] dark:text-[#E6EDF3]">
                Pasang TerraGMS
              </h3>
              <p className="mt-2 text-sm text-[#4B5563] dark:text-slate-300 leading-relaxed">
                1. Ketuk tombol <strong>Bagikan (Share)</strong> di toolbar browser.
                <br />
                2. Gulir ke bawah dan pilih <strong>Tambahkan ke Layar Utama</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-4 w-full min-h-[44px] rounded bg-[#1E40AF] hover:bg-[#1E3A8A] text-white text-sm font-semibold transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
