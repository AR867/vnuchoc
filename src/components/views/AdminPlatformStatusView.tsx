import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Server,
  Database,
  Activity,
  Clock,
  AlertTriangle,
  RefreshCw,
  Lock,
  CheckCircle2,
  ArrowLeft,
  Sparkles,
  Users,
  MessageSquare,
} from 'lucide-react';
import { api } from '../../services/api.ts';
import { ViewType } from '../../types/index.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useSettings } from '../../context/SettingsContext.tsx';

interface AdminPlatformStatusViewProps {
  onNavigate: (view: ViewType) => void;
}

export const AdminPlatformStatusView: React.FC<AdminPlatformStatusViewProps> = ({
  onNavigate,
}) => {
  const { user, refreshUser } = useAuth();
  const { playClickSound } = useSettings();
  const [metrics, setMetrics] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adminSecret, setAdminSecret] = useState('');
  const [activating, setActivating] = useState(false);

  const loadStatus = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPlatformStatus();
      if (res.status === 'ok' && res.metrics) {
        setMetrics(res.metrics);
      } else {
        setError(res.message || 'Не удалось загрузить статус платформы');
      }
    } catch (err: any) {
      setError(err?.message || 'Не удалось загрузить статус платформы');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.isAdmin) {
      loadStatus();
    } else {
      setLoading(false);
    }
  }, [user?.isAdmin]);

  const handleActivateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminSecret.trim()) return;
    playClickSound();
    setActivating(true);
    setError(null);
    try {
      const res = await api.claimAdminRole(adminSecret.trim());
      if (res.user?.isAdmin) {
        await refreshUser();
        await loadStatus();
      } else {
        setError(res.message || 'Неверный код администратора');
      }
    } catch (err: any) {
      setError(err?.message || 'Неверный код администратора');
    } finally {
      setActivating(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-2 sm:px-4 py-4 space-y-6 animate-in fade-in pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              playClickSound();
              onNavigate('home');
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold hover:bg-slate-50 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            На главную
          </button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Server className="w-7 h-7 text-sky-600" />
              Центр состояния платформы (Admin 10.0)
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Реальные серверные метрики, состояние базы данных, Gemini API и журнал событий
            </p>
          </div>
        </div>

        {user?.isAdmin && (
          <button
            type="button"
            onClick={() => {
              playClickSound();
              loadStatus();
            }}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-bold shadow-sm cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Обновить метрики
          </button>
        )}
      </div>

      {!user ? (
        <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-4">
          <Lock className="w-12 h-12 text-amber-500 mx-auto" />
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Требуется вход в аккаунт администратора
          </h2>
          <p className="text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            Панель состояния платформы защищена серверной проверкой роли администратора (RBAC). Сначала войдите в свой профиль.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('auth')}
            className="px-6 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-bold cursor-pointer"
          >
            Войти в аккаунт
          </button>
        </div>
      ) : !user.isAdmin ? (
        <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5 max-w-xl mx-auto">
          <div className="flex items-center gap-3 text-amber-600">
            <Lock className="w-8 h-8" />
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Доступ только для администраторов
            </h2>
          </div>
          <p className="text-slate-600 dark:text-slate-300 text-base">
            Ваш текущий профиль (<strong>{user.username}</strong>) имеет роль обычного пользователя. Для активации прав администратора введите сервисный ключ владельца проекта (по умолчанию: <code className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono">VNUCHOK-OWNER-2026</code>):
          </p>
          {error && (
            <div className="p-3.5 rounded-2xl bg-rose-50 text-rose-700 border border-rose-200 text-sm font-semibold">
              {error}
            </div>
          )}
          <form onSubmit={handleActivateAdmin} className="flex flex-wrap gap-3">
            <input
              type="text"
              value={adminSecret}
              onChange={(e) => setAdminSecret(e.target.value)}
              placeholder="Код администратора (VNUCHOK-OWNER-2026)"
              className="flex-1 min-w-[220px] px-4 py-3 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
            />
            <button
              type="submit"
              disabled={activating}
              className="px-6 py-3 rounded-2xl bg-sky-600 hover:bg-sky-700 text-white font-bold cursor-pointer"
            >
              {activating ? 'Проверка...' : 'Подтвердить роль Admin'}
            </button>
          </form>
        </div>
      ) : metrics ? (
        <div className="space-y-6">
          {/* 10 Key Platform Health Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-sm font-bold text-slate-500">
                <span>1. Состояние приложения</span>
                <CheckCircle2 className="w-5 h-5 text-emerald-500" />
              </div>
              <div className="text-lg font-extrabold text-emerald-600">
                {metrics.appStatus}
              </div>
              <div className="text-xs text-slate-500">
                Сервер: <strong>{metrics.serverStatus}</strong>
              </div>
            </div>

            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-sm font-bold text-slate-500">
                <span>2. Состояние базы данных и бэкапов</span>
                <Database className="w-5 h-5 text-sky-500" />
              </div>
              <div className="text-lg font-extrabold text-slate-900 dark:text-white">
                {metrics.databaseStatus}
              </div>
              <div className="text-xs text-emerald-600 font-bold">
                {metrics.backupVerified
                  ? '✓ Автоматическая резервная копия data/backups проверена'
                  : 'Ожидание резервного копирования'}
              </div>
            </div>

            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-sm font-bold text-slate-500">
                <span>3. Состояние Gemini API</span>
                <Sparkles className="w-5 h-5 text-indigo-500" />
              </div>
              <div className="text-base font-extrabold text-slate-900 dark:text-white">
                {metrics.geminiStatusLabel}
              </div>
              <div className="text-xs text-slate-500">
                Серверный прокси /api/chat активен
              </div>
            </div>

            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-sm font-bold text-slate-500">
                <span>4. Время работы и скорость ответа</span>
                <Clock className="w-5 h-5 text-amber-500" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
                {metrics.avgResponseTimeMs} мс
              </div>
              <div className="text-xs text-slate-500">
                Uptime: {metrics.uptimeSeconds} сек • Запросов к API: {metrics.totalApiRequests}
              </div>
            </div>

            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-sm font-bold text-slate-500">
                <span>5. Пользователи и сессии</span>
                <Users className="w-5 h-5 text-sky-500" />
              </div>
              <div className="text-2xl font-extrabold text-slate-900 dark:text-white">
                Аккаунтов: {metrics.registeredUsersCount}
              </div>
              <div className="text-xs text-slate-500">
                Активных сессий: {metrics.activeSessionsCount} • Семейных связей: {metrics.familyLinksCount}
              </div>
            </div>

            <div className="p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-sm font-bold text-slate-500">
                <span>6. Счётчики ошибок и обращений</span>
                <Activity className="w-5 h-5 text-emerald-500" />
              </div>
              <div className="text-lg font-extrabold text-slate-900 dark:text-white">
                API: {metrics.apiErrorsCount} • Auth: {metrics.authErrorsCount} • Клиент: {metrics.clientErrorsCount}
              </div>
              <div className="text-xs text-slate-500">
                Диалогов: {metrics.conversationsCount} • Обращений в поддержку: {metrics.feedbackTicketsCount}
              </div>
            </div>
          </div>

          {/* Recent Platform Events Log */}
          <div className="p-6 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Журнал последних событий платформы ({metrics.recentEvents?.length || 0})
            </h3>
            {metrics.recentEvents?.length ? (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {metrics.recentEvents.map((ev: any) => (
                  <div
                    key={ev.id}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 text-xs font-mono flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-sky-100 dark:bg-sky-900/60 text-sky-800 dark:text-sky-200 font-bold">
                        {ev.type}
                      </span>
                      <span className="text-slate-800 dark:text-slate-200 font-sans font-bold">
                        {ev.message}
                      </span>
                    </div>
                    <div className="text-slate-400">
                      {ev.route ? `${ev.route} • ` : ''}
                      {new Date(ev.timestamp).toLocaleTimeString('ru-RU')}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-emerald-600 font-semibold">
                ✓ Критических ошибок не зафиксировано. Все подсистемы работают стабильно.
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};
