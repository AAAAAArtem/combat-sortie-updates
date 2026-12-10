import React, { useState } from 'react';
import { CheckCircle2, Shield, AlertCircle } from 'lucide-react';
import { googleSignInPopupRaw } from '../services/googleAuth';
import { GoogleSignInButton } from './GoogleSignInButton';

interface ElectronAuthBridgeProps {
  authState: string;
  includeWorkspaceScopes?: boolean;
}

export const ElectronAuthBridge: React.FC<ElectronAuthBridgeProps> = ({
  authState,
  includeWorkspaceScopes = false,
}) => {
  const [status, setStatus] = useState<'ready' | 'busy' | 'done' | 'error'>('ready');
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const handleSignIn = async () => {
    if (!authState) {
      setStatus('error');
      setErrorText(
        'Відсутній одноразовий ключ сесії. Закрийте вкладку та натисніть «Увійти через Google» у програмі ще раз.'
      );
      return;
    }

    setStatus('busy');
    setErrorText(null);
    try {
      const payload = await googleSignInPopupRaw(includeWorkspaceScopes);
      const res = await fetch('/__auth_callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          state: authState,
          accessToken: payload.accessToken || '',
          idToken: payload.idToken,
          email: payload.email,
          displayName: payload.displayName,
          photoURL: payload.photoURL,
          uid: payload.uid,
        }),
      });
      if (!res.ok) {
        const msg = await res.text().catch(() => '');
        throw new Error(msg || `Помилка передачі сесії у програму (HTTP ${res.status}).`);
      }
      setUserEmail(payload.email || payload.displayName || null);
      setStatus('done');
    } catch (err) {
      setStatus('error');
      setErrorText(
        err instanceof Error ? err.message : 'Не вдалося завершити вхід через Google.'
      );
    }
  };

  return (
    <div className="min-h-screen bg-[#161B20] text-[#E6ECE2] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#1C232A] border border-[#2D3844] rounded-md p-6 space-y-5 shadow-2xl">
        <div className="flex items-center gap-3 border-b border-[#2D3844] pb-4">
          <Shield className="w-7 h-7 text-[#96AD7A] shrink-0" />
          <div>
            <h1 className="font-display text-lg font-bold tracking-wide text-[#EDF2EA] uppercase leading-tight">
              Координаційний центр супроводу бою
            </h1>
            <p className="text-xs text-[#91A2B2] mt-0.5">
              {includeWorkspaceScopes
                ? 'Підключення Google Таблиць та Drive для ПК-програми'
                : 'Безпечний вхід через Google для бази даних програми'}
            </p>
          </div>
        </div>

        {status === 'done' ? (
          <div className="bg-[#1F3425] border border-[#42704D] rounded p-4 space-y-2 text-center">
            <CheckCircle2 className="w-10 h-10 text-[#7CD68B] mx-auto" />
            <div className="text-sm font-semibold text-[#D6F5DC]">
              Авторизацію успішно виконано
            </div>
            {userEmail && (
              <div className="text-xs text-[#B5E3BD] font-mono-tabular">{userEmail}</div>
            )}
            <p className="text-xs text-[#A9D6B1] pt-1">
              Поверніться у вікно програми — цю вкладку браузера можна закрити.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-[#C2D0DD] leading-relaxed">
              {includeWorkspaceScopes
                ? 'Google вимагає проходити вхід у системному браузері для захисту облікового запису. Натисніть кнопку нижче, оберіть свій Google-акаунт і підтвердьте доступ до Google Таблиць та Google Drive.'
                : 'Google вимагає проходити вхід у системному браузері для захисту облікового запису. Натисніть кнопку нижче та оберіть свій Google-акаунт для входу в базу даних підрозділу.'}
            </p>

            {errorText && (
              <div className="bg-[#3C2224] border border-[#823E43] text-[#F7C2C2] rounded p-3 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorText}</span>
              </div>
            )}

            <div className="flex justify-center pt-1">
              <GoogleSignInButton
                onClick={handleSignIn}
                disabled={status === 'busy'}
                label={status === 'busy' ? 'Очікування входу...' : 'Увійти через Google'}
              />
            </div>

            <p className="text-[11px] text-[#7E90A1] text-center">
              Дані авторизації передаються локально лише на ваш ПК (127.0.0.1) з одноразовим
              ключем безпеки.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
