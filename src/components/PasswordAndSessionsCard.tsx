import React, { useState } from 'react';
import { KeyRound, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button, Notice } from './ui';

const MESSAGES: Record<string, string> = {
  wrong_password: 'Текущий пароль неверен. Пароль не изменён.',
  missing_fields: 'Введите текущий и новый пароль.',
  weak_password: 'Новый пароль слишком простой: нужно не менее 6 знаков.',
  same_password: 'Новый пароль должен отличаться от текущего.',
  two_factor_required: 'Введите код из приложения-аутентификатора или резервный код.',
  invalid_2fa_code: 'Код не подошёл. Пароль не изменён.',
  rate_limited: 'Слишком много неверных попыток. Подождите 15 минут.',
  network: 'Нет связи с сервером. Пароль не изменён.',
};

/** Change the password and sign out everywhere: both are real server operations (see /api/auth/change-password, /logout-all). */
export const PasswordAndSessionsCard: React.FC<{ twoFactorEnabled: boolean; onSignedOutEverywhere: () => void }> = ({ twoFactorEnabled, onSignedOutEverywhere }) => {
  const { changePassword, logoutAll } = useAuth();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    if (next !== repeat) {
      setMessage({ kind: 'error', text: 'Новый пароль и повтор не совпадают.' });
      return;
    }
    setBusy(true);
    const r = await changePassword(current, next, code.trim() || undefined);
    setBusy(false);
    if (r.ok) {
      setCurrent('');
      setNext('');
      setRepeat('');
      setCode('');
      setOpen(false);
      setMessage({ kind: 'ok', text: r.otherSessionsEnded ? 'Пароль изменён. На других устройствах вход завершён — войдите там заново.' : 'Пароль изменён.' });
    } else {
      setMessage({ kind: 'error', text: MESSAGES[r.error || ''] || r.message || 'Не удалось изменить пароль. Ничего не изменено.' });
    }
  };

  const fieldClass = 'mt-1 w-full rounded-2xl border-2 border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-4 py-3 text-base';
  return (
    <section aria-labelledby="pw-card-title" className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-700 p-4">
      <h3 id="pw-card-title" className="flex items-center gap-2 text-lg font-black text-slate-900 dark:text-slate-100">
        <KeyRound className="w-5 h-5 text-sky-600" aria-hidden="true" /> Пароль и входы
      </h3>
      {message && <Notice kind={message.kind === 'ok' ? 'success' : 'error'}>{message.text}</Notice>}
      {!open ? (
        <div className="flex flex-col sm:flex-row gap-2">
          <Button size="md" variant="secondary" onClick={() => setOpen(true)}>Изменить пароль</Button>
          <Button
            size="md"
            variant="secondary"
            onClick={async () => {
              const r = await logoutAll();
              if (r.ok) onSignedOutEverywhere();
              else setMessage({ kind: 'error', text: 'Не удалось завершить входы. Попробуйте ещё раз.' });
            }}
          >
            <LogOut className="w-4 h-4" aria-hidden="true" /> Выйти на всех устройствах
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-base font-bold text-slate-900 dark:text-slate-100">
            Текущий пароль
            <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={fieldClass} />
          </label>
          <label className="block text-base font-bold text-slate-900 dark:text-slate-100">
            Новый пароль (не менее 6 знаков)
            <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={fieldClass} />
          </label>
          <label className="block text-base font-bold text-slate-900 dark:text-slate-100">
            Новый пароль ещё раз
            <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} className={fieldClass} />
          </label>
          {twoFactorEnabled && (
            <label className="block text-base font-bold text-slate-900 dark:text-slate-100">
              Код из приложения-аутентификатора (или резервный код)
              <input type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} className={fieldClass} />
            </label>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <Button size="md" type="submit" disabled={busy}>{busy ? 'Сохраняю…' : 'Сохранить новый пароль'}</Button>
            <Button size="md" type="button" variant="secondary" onClick={() => setOpen(false)}>Отмена</Button>
          </div>
        </form>
      )}
    </section>
  );
};
