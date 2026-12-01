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
        className="inline-flex items-center gap-1.5 rounded-md bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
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
          className="inline-flex items-center gap-1.5 rounded-md border border-[#D3CFC3] dark:border-[#27312D] px-3 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-[#EAE8E1] dark:hover:bg-[#1E2522] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>Pasang</span>
        </button>

        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-sm rounded-lg border border-[#D3CFC3] dark:border-[#27312D] bg-[#FAF9F5] dark:bg-[#151A18] p-6">
              <h3 className="text-base font-semibold text-stone-900 dark:text-white">
                Pasang TerraGMS
              </h3>
              <p className="mt-2 text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                1. Ketuk tombol <strong>Bagikan (Share)</strong> di toolbar browser.
                <br />
                2. Gulir ke bawah dan pilih <strong>Tambahkan ke Layar Utama</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-4 w-full min-h-[44px] rounded-md bg-stone-900 dark:bg-teal-700 text-white text-sm font-semibold hover:opacity-90 transition-opacity"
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
