import React, { useState, useEffect } from 'react';
import { History, Trash2, MessageSquare, ArrowRight } from 'lucide-react';
import { Conversation } from '../../types';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useSettings } from '../../context/SettingsContext';

interface HistoryViewProps {
  onOpenChat: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({ onOpenChat }) => {
  const { user } = useAuth();
  const { playClickSound } = useSettings();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = () => {
    if (user) {
      api.getConversations().then((res) => {
        setConversations(res);
        setLoading(false);
      });
    } else {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [user]);

  const handleDeleteOne = async (id: string) => {
    if (window.confirm('Удалить эту беседу?')) {
      playClickSound();
      await api.deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
    }
  };

  const handleClearAll = async () => {
    if (window.confirm('Очистить всю историю диалогов с Винни?')) {
      playClickSound();
      await api.clearConversations();
      setConversations([]);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
            История диалогов с Винни
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-400 mt-1">
            Ваши прошлые вопросы и ответы помощника.
          </p>
        </div>

        {conversations.length > 0 && (
          <button
            onClick={handleClearAll}
            className="flex items-center gap-1.5 px-4 py-2 bg-red-100 dark:bg-red-950/60 hover:bg-red-200 text-red-700 dark:text-red-300 font-bold rounded-xl text-xs sm:text-sm self-start transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            <span>Очистить всю историю</span>
          </button>
        )}
      </div>

      {!user ? (
        <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-3">
          <History className="w-12 h-12 text-slate-400 mx-auto" />
          <h2 className="text-lg font-bold text-slate-800 dark:text-slate-200">
            История сохраняется для зарегистрированных пользователей
          </h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Войдите в аккаунт, чтобы ваши вопросы и ответы Винни были доступны на любом вашем устройстве.
          </p>
        </div>
      ) : loading ? (
        <div className="p-8 text-center text-slate-500 font-bold">Загрузка истории диалогов...</div>
      ) : conversations.length === 0 ? (
        <div className="p-10 text-center bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 space-y-3">
          <MessageSquare className="w-12 h-12 text-slate-300 dark:text-slate-600 mx-auto" />
          <h2 className="text-xl font-bold text-slate-700 dark:text-slate-300">Диалогов пока нет</h2>
          <p className="text-sm text-slate-500">Задайте первый вопрос роботу Винни в чате!</p>
          <button
            onClick={() => {
              playClickSound();
              onOpenChat();
            }}
            className="inline-flex items-center gap-2 px-6 py-3 bg-sky-500 hover:bg-sky-600 text-white font-bold rounded-2xl text-sm"
          >
            <span>Перейти в чат с Винни</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {conversations.map((c) => (
            <div
              key={c.id}
              className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shadow-sm"
            >
              <div className="min-w-0">
                <h3 className="font-bold text-base text-slate-900 dark:text-slate-100 truncate">
                  💬 {c.title}
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  Сообщений: {c.messages?.length || 0} • {new Date(c.updatedAt).toLocaleDateString('ru-RU')}
                </p>
              </div>

              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  onClick={() => {
                    playClickSound();
                    onOpenChat();
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-sky-100 dark:bg-sky-950/60 hover:bg-sky-200 text-sky-800 dark:text-sky-200 text-xs font-bold"
                >
                  Открыть
                </button>
                <button
                  onClick={() => handleDeleteOne(c.id)}
                  className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-slate-800"
                  title="Удалить диалог"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
