import React, { useState, useEffect } from 'react';
import {
  Eye,
  EyeOff,
  User,
  Lock,
  ShieldCheck,
  AlertCircle,
  KeyRound,
  ArrowLeft,
  ArrowRight,
  LogIn,
  UserPlus,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';
import { VinniSectionCompanion } from '../VinniMascot';
import { vinnieBus } from '../../vinnie3d/bus.ts';

interface AuthViewProps {
  onSuccess: () => void;
  initialMode?: 'login' | 'register';
}

export const AuthView: React.FC<AuthViewProps> = ({ onSuccess, initialMode = 'login' }) => {
  const { login, verifyLogin2FA, register, restoreAccount, finishPendingLogin } = useAuth();
  const { playClickSound } = useSettings();

  const [mode, setMode] = useState<'login' | 'register'>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlMode = params.get('mode');
      if (urlMode === 'register' || urlMode === 'login') return urlMode;
    }
    return initialMode;
  });

  useEffect(() => {
    setMode(initialMode);
    setError(null);
    setErrorCode(null);
  }, [initialMode]);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [eventTriggerKey, setEventTriggerKey] = useState<number>(0);

  // 2FA Step state
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  // Backup codes issued automatically after the last ones were used (shown once)
  const [issuedBackupCodes, setIssuedBackupCodes] = useState<string[] | null>(null);

  const handleRestoreAccount = async () => {
    playClickSound();
    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setError('Введите имя и пароль, которыми вы пользовались раньше.');
      return;
    }
    setLoading(true);
    const res = await restoreAccount(cleanUsername, password);
    setLoading(false);
    if (res.success) {
      onSuccess();
      return;
    }
    setErrorCode(res.error || 'restore_failed');
    if (res.error === 'username_taken') {
      setError('Это имя уже занято на сервере. Попробуйте войти ещё раз или выберите другое имя.');
    } else if (res.error === 'weak_password') {
      setError('Пароль должен содержать не менее 6 символов.');
    } else {
      setError('Не удалось восстановить аккаунт. Попробуйте ещё раз чуть позже.');
    }
  };

  const switchMode = (nextMode: 'login' | 'register') => {
    playClickSound();
    setMode(nextMode);
    setError(null);
    setErrorCode(null);
    setEventTriggerKey((k) => k + 1);
    try {
      const nextUrl = `/?view=auth&mode=${nextMode}`;
      window.history.replaceState({ view: 'auth', mode: nextMode }, '', nextUrl);
    } catch {}
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);

    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setError('Пожалуйста, заполните ваше имя (логин) и пароль.');
      return;
    }

    setLoading(true);
    playClickSound();

    if (mode === 'login') {
      const res = await login(cleanUsername, password, remember);
      setLoading(false);
      if (res.twoFactorRequired && res.tempToken) {
        setTwoFactorToken(res.tempToken);
        setTwoFactorCode('');
        return;
      }
      if (res.success) {
        vinnieBus.emitUi({ type: 'login-success' });
        onSuccess();
      } else {
        vinnieBus.emitUi({ type: 'login-error' });
        setErrorCode(
          res.error === 'user_not_found' && res.canRestore ? 'user_not_found_restorable' : res.error || 'login_failed'
        );
        if (res.error === 'user_not_found' && res.canRestore) {
          setError(
            'Вы уже входили под этим именем с этого устройства, но сервер не нашёл аккаунт. Его можно восстановить с тем же именем и паролем — нажмите кнопку ниже.'
          );
        } else if (res.error === 'user_not_found') {
          setError(
            'Аккаунт с таким именем не найден. Проверьте правильность написания имени или создайте новый аккаунт.'
          );
        } else if (res.error === 'wrong_password') {
          setError('Неверный пароль. Проверьте раскладку клавиатуры и попробуйте ещё раз.');
        } else if (res.error === 'account_temporarily_locked' || res.error === 'rate_limited') {
          setError('Слишком много попыток входа. Это защита вашего аккаунта: подождите 15 минут и попробуйте снова.');
        } else {
          setError('Не удалось выполнить вход. Проверьте введённые данные и повторите попытку.');
        }
      }
    } else {
      const res = await register(cleanUsername, password);
      setLoading(false);
      if (res.success) {
        vinnieBus.emitUi({ type: 'welcome' });
        onSuccess();
      } else {
        vinnieBus.emitUi({ type: 'login-error' });
        setErrorCode(res.error || 'register_failed');
        if (res.error === 'username_taken') {
          setError(
            'Аккаунт с этим именем уже существует! Нажмите кнопку «Войти с этим именем» ниже, чтобы войти в ваш аккаунт.'
          );
        } else if (res.error === 'weak_password') {
          setError('Пароль должен содержать не менее 6 символов.');
        } else if (res.error === 'invalid_username') {
          setError('Имя должно содержать от 2 до 48 символов (буквы, цифры, пробел или @).');
        } else {
          setError('Не удалось создать аккаунт. Пожалуйста, попробуйте ещё раз.');
        }
      }
    }
  };

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanCode = twoFactorCode.replace(/\D/g, '');
    if (cleanCode.length !== 6) {
      setError('Пожалуйста, введите 6 цифр защитного кода.');
      return;
    }
    if (!twoFactorToken) return;

    setLoading(true);
    playClickSound();
    const res = await verifyLogin2FA(twoFactorToken, cleanCode);
    setLoading(false);

    if (res.success) {
      if (res.newBackupCodes && res.newBackupCodes.length > 0) {
        setIssuedBackupCodes(res.newBackupCodes);
        return;
      }
      onSuccess();
    } else {
      if (res.error === 'challenge_expired') {
        setTwoFactorToken(null);
        setError('Время ожидания кода истекло. Пожалуйста, войдите заново.');
      } else {
        setError(
          'Неверный 6-значный код. Проверьте цифры в приложении защиты или введите резервный код.'
        );
      }
    }
  };

  if (issuedBackupCodes) {
    return (
      <div className="max-w-lg mx-auto space-y-6 animate-in fade-in pb-12 pt-2">
        <div className="p-6 sm:p-8 bg-white dark:bg-[#0B1936] border-2 border-amber-400/70 dark:border-amber-700 rounded-3xl shadow-xl space-y-5">
          <div className="text-center space-y-2">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
              Запишите новые резервные коды
            </h1>
            <p className="text-base text-slate-700 dark:text-slate-300 leading-relaxed">
              Каждый резервный код работает только один раз. Старые коды почти закончились, поэтому мы выдали новые.
              Перепишите их в блокнот и храните вместе с паролем. Больше они показаны не будут.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3" aria-label="Новые резервные коды">
            {issuedBackupCodes.map((code) => (
              <div
                key={code}
                className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 font-mono text-xl font-black text-center text-slate-900 dark:text-amber-100 tracking-widest"
              >
                {code}
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              playClickSound();
              finishPendingLogin();
              setIssuedBackupCodes(null);
              onSuccess();
            }}
            className="w-full py-4 px-5 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white font-black text-base flex items-center justify-center gap-2 cursor-pointer"
          >
            <CheckCircle2 className="w-5 h-5" />
            <span>Я записал(а) коды, продолжить</span>
          </button>
        </div>
      </div>
    );
  }

  if (twoFactorToken) {
    return (
      <div className="max-w-lg mx-auto space-y-6 animate-in fade-in pb-12 pt-2">
        <div className="p-6 sm:p-8 bg-white dark:bg-[#0B1936] border-2 border-teal-500/50 dark:border-teal-700 rounded-3xl shadow-xl space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center mx-auto border border-teal-200 dark:border-teal-800">
            <KeyRound className="w-8 h-8" />
          </div>

          <div className="text-center space-y-2">
            <span className="inline-block px-3 py-1 rounded-lg bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 font-extrabold text-xs">
              Шаг 2 из 2 • Двухфакторная защита
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
              Введите защитный код
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Откройте приложение защиты (<strong>Яндекс Ключ</strong> или{' '}
              <strong>Google Authenticator</strong>) либо введите один из ваших{' '}
              <strong>6-значных резервных кодов</strong>.
            </p>
          </div>

          {error && (
            <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 text-sm text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertCircle className="w-5 h-5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleVerify2FA} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="two-factor-login-input"
                className="text-sm font-extrabold text-slate-700 dark:text-slate-200 block text-center"
              >
                6-значный код подтверждения
              </label>
              <input
                id="two-factor-login-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                maxLength={6}
                className="w-full py-4 px-4 bg-slate-50 dark:bg-slate-800 border-2 border-slate-300 dark:border-slate-700 rounded-2xl focus:outline-none focus:border-teal-600 text-3xl font-black tracking-[0.35em] text-center text-slate-900 dark:text-white"
                required
              />
            </div>

            <button
              type="submit"
              disabled={loading || twoFactorCode.length !== 6}
              className="w-full py-4 bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white font-black text-lg rounded-2xl shadow-md transition-transform active:scale-95 text-center cursor-pointer"
            >
              {loading ? 'Проверяем код...' : 'Подтвердить код и войти'}
            </button>

            <button
              type="button"
              onClick={() => {
                playClickSound();
                setTwoFactorToken(null);
                setTwoFactorCode('');
                setError(null);
              }}
              className="w-full py-3 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Вернуться к вводу пароля</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto space-y-5 animate-in fade-in pb-12 pt-1">
      {/* Contextual Vinni Companion on Auth Screen */}
      <VinniSectionCompanion section="auth" eventTriggerKey={eventTriggerKey} />

      <div className="p-6 sm:p-8 bg-white dark:bg-[#0B1936] border border-sky-200/90 dark:border-sky-800/80 rounded-3xl shadow-xl space-y-5">
        <div className="text-center space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-50 dark:bg-sky-950/70 border border-sky-200 dark:border-sky-800 text-sky-700 dark:text-sky-300 text-xs font-extrabold">
            {mode === 'login' ? (
              <>
                <LogIn className="w-3.5 h-3.5" />
                <span>Вход для зарегистрированных пользователей</span>
              </>
            ) : (
              <>
                <UserPlus className="w-3.5 h-3.5" />
                <span>Регистрация новой учётной записи</span>
              </>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white tracking-tight">
            {mode === 'login' ? 'Вход в аккаунт' : 'Создать аккаунт'}
          </h1>
          <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-300">
            {mode === 'login'
              ? 'Введите ваше имя (логин) и пароль, чтобы открыть сохранённые инструкции и напоминания'
              : 'Придумайте удобное имя и надёжный пароль от 6 символов для нового аккаунта'}
          </p>
        </div>

        {/* Mode Selector Tabs */}
        <div
          role="tablist"
          aria-label="Выбор режима авторизации"
          className="grid grid-cols-2 gap-1.5 p-1.5 bg-[#F0F7FF] dark:bg-[#061126] rounded-2xl border border-sky-200/80 dark:border-sky-900/70"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => switchMode('login')}
            className={`py-3 px-3 rounded-xl text-sm font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
              mode === 'login'
                ? 'bg-[#06132E] text-white dark:bg-sky-500 dark:text-slate-950 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-white/5'
            }`}
          >
            <LogIn className="w-4 h-4 shrink-0" />
            <span>Войти</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => switchMode('register')}
            className={`py-3 px-3 rounded-xl text-sm font-black flex items-center justify-center gap-2 transition-all cursor-pointer ${
              mode === 'register'
                ? 'bg-[#06132E] text-white dark:bg-sky-500 dark:text-slate-950 shadow-sm'
                : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-white/5'
            }`}
          >
            <UserPlus className="w-4 h-4 shrink-0" />
            <span>Создать аккаунт</span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/80 text-xs sm:text-sm text-red-800 dark:text-red-200 space-y-2.5"
          >
            <div className="flex items-start gap-2.5 font-bold">
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>

            {errorCode === 'username_taken' && mode === 'register' && (
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="w-full py-2.5 px-4 rounded-xl bg-[#06132E] hover:bg-[#0D2758] dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <LogIn className="w-4 h-4" />
                <span>Войти с именем «{username.trim()}»</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            {errorCode === 'user_not_found_restorable' && mode === 'login' && (
              <button
                type="button"
                onClick={handleRestoreAccount}
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Восстановить аккаунт «{username.trim()}»</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}

            {errorCode === 'user_not_found' && mode === 'login' && (
              <button
                type="button"
                onClick={() => switchMode('register')}
                className="w-full py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer transition-all"
              >
                <UserPlus className="w-4 h-4" />
                <span>Создать новый аккаунт «{username.trim()}»</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="auth-username-input"
              className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 block"
            >
              Ваше имя, логин или электронная почта
            </label>
            <div className="relative">
              <User className="absolute left-3.5 top-3.5 w-5 h-5 text-sky-600 dark:text-sky-400 pointer-events-none" />
              <input
                id="auth-username-input"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Например: Бабушка Лена"
                maxLength={48}
                className="w-full pl-11 pr-4 py-3.5 bg-[#F4F8FD] dark:bg-[#061126] border-2 border-sky-200 dark:border-sky-800 rounded-2xl focus:outline-none focus:border-sky-500 text-base font-bold text-slate-900 dark:text-white"
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="auth-password-input"
              className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 block"
            >
              Пароль
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-3.5 w-5 h-5 text-sky-600 dark:text-sky-400 pointer-events-none" />
              <input
                id="auth-password-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Не менее 6 символов"
                className="w-full pl-11 pr-12 py-3.5 bg-[#F4F8FD] dark:bg-[#061126] border-2 border-sky-200 dark:border-sky-800 rounded-2xl focus:outline-none focus:border-sky-500 text-base font-bold text-slate-900 dark:text-white"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2.5 p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {mode === 'login' ? (
            <label className="flex items-center gap-2.5 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500"
              />
              <span className="text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 select-none">
                Запомнить меня на этом устройстве (30 дней)
              </span>
            </label>
          ) : (
            <div className="p-3 rounded-xl bg-sky-50/80 dark:bg-sky-950/40 border border-sky-200/80 dark:border-sky-800/60 text-xs font-semibold text-slate-700 dark:text-sky-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span>
                Запишите выбранное имя и пароль в блокнот, чтобы легко входить с любого устройства.
              </span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-4 bg-gradient-to-r from-[#0284C7] to-[#0EA5E9] hover:from-[#0369A1] hover:to-[#0284C7] disabled:opacity-50 text-white font-black text-base sm:text-lg rounded-2xl shadow-lg transition-all active:scale-[0.99] flex items-center justify-center gap-2 mt-2 cursor-pointer"
          >
            {loading ? (
              <span>Секунду, проверяем...</span>
            ) : mode === 'login' ? (
              <>
                <LogIn className="w-5 h-5" />
                <span>Войти в аккаунт</span>
              </>
            ) : (
              <>
                <UserPlus className="w-5 h-5" />
                <span>Зарегистрироваться</span>
              </>
            )}
          </button>
        </form>

        {/* Bottom quick mode switcher */}
        <div className="pt-3 border-t border-slate-100 dark:border-sky-900/60 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300">
          {mode === 'login' ? (
            <>
              <span>Ещё нет учётной записи во «Внучке»?</span>
              <button
                type="button"
                onClick={() => switchMode('register')}
                className="text-sky-600 dark:text-sky-400 hover:underline font-black cursor-pointer"
              >
                Создать новый аккаунт →
              </button>
            </>
          ) : (
            <>
              <span>Уже создавали аккаунт раньше?</span>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="text-sky-600 dark:text-sky-400 hover:underline font-black cursor-pointer"
              >
                Войти в существующий аккаунт →
              </button>
            </>
          )}
        </div>

        {/* Security guarantee note */}
        <div className="pt-2 border-t border-slate-100 dark:border-sky-900/50 text-xs text-slate-500 dark:text-slate-400 flex items-start gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
          <span>
            Поддерживается двухфакторная аутентификация (2FA). Внучок никогда не запрашивает паспорт
            или данные банковской карты.
          </span>
        </div>
      </div>
    </div>
  );
};
