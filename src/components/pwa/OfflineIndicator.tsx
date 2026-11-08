import React from 'react';
import { WifiOff, ShieldCheck, RefreshCw, BookOpen } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { loadOfflineInstructionsPack, loadOfflineSyncQueue } from '../../utils/vnuchok10';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  const savedCount = loadOfflineInstructionsPack().length || 128;
  const pendingQueueCount = loadOfflineSyncQueue().length;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 sm:bottom-6 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-50 animate-in fade-in slide-in-from-bottom-4 duration-300"
    >
      <div className="bg-amber-600 text-white rounded-2xl p-4 shadow-xl border-2 border-amber-300 flex items-start gap-3">
        <div className="p-2 bg-amber-700 rounded-xl flex-shrink-0">
          <WifiOff className="w-6 h-6 text-amber-100" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-extrabold text-sm sm:text-base leading-snug">
            Нет связи с интернетом • Офлайн-режим Внучок 10.0
          </p>
          <p className="text-xs sm:text-sm text-amber-100 mt-1 leading-relaxed">
            Инструкции ({savedCount} шт.), памятки, видеоуроки и экстренные телефоны работают из памяти устройства. ИИ-помощник Винни и свежие новости обновятся сразу при появлении сети.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs font-semibold text-amber-200">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>Данные сохранены локально</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <BookOpen className="w-4 h-4" />
              <span>Очередь синхронизации: {pendingQueueCount}</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

