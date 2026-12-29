import React, {useMemo, useState} from 'react';
import {ArrowLeft, ArrowRight, ChevronDown, Globe, Mail, Moon, Phone, Search, Sun, X} from 'lucide-react';
import {api} from '../api';
import {COUNTRIES, getLanguageOption, type CountryOption, type TranslationKeys} from '../i18n';
import type {AuthMethod, PublicUser, ThemeMode} from '../types';

interface AuthScreenProps {
  lang: string;
  theme: ThemeMode;
  t: TranslationKeys;
  onToggleTheme: () => void;
  onOpenLanguage: () => void;
  onBack: () => void;
  onAuthenticated: (token: string, user: PublicUser, contactIds: string[]) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  lang,
  theme,
  t,
  onToggleTheme,
  onOpenLanguage,
  onBack,
  onAuthenticated,
}) => {
  const [method, setMethod] = useState<AuthMethod>('phone');
  const [country, setCountry] = useState<CountryOption>(COUNTRIES[0]); // Egypt +20
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [countryQuery, setCountryQuery] = useState('');

  const [phoneInput, setPhoneInput] = useState('');
  const [emailInput, setEmailInput] = useState('');

  const [step, setStep] = useState<'identifier' | 'login' | 'register'>('identifier');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const langOption = getLanguageOption(lang);
  const isRtl = langOption.dir === 'rtl';

  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) =>
        c.nameAr.includes(q) ||
        c.nameEn.toLowerCase().includes(q) ||
        c.dial.includes(q) ||
        c.code.toLowerCase().includes(q),
    );
  }, [countryQuery]);

  const rawIdentifier = method === 'phone' ? phoneInput.trim() : emailInput.trim();
  const canContinue =
    method === 'phone' ? rawIdentifier.replace(/[^\d]/g, '').length >= 7 : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawIdentifier);

  const handleContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!canContinue) return;
    setLoading(true);
    try {
      const res = await api.checkIdentifier(rawIdentifier, method, method === 'phone' ? country.dial : undefined);
      setStep(res.exists ? 'login' : 'register');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 6) {
      setError(lang === 'ar' ? 'يجب أن تكون كلمة المرور 6 أحرف على الأقل.' : 'Password must be at least 6 characters.');
      return;
    }
    if (step === 'register') {
      if (displayName.trim().length < 2) {
        setError(lang === 'ar' ? 'يرجى إدخال الاسم المعروض.' : 'Please enter your display name.');
        return;
      }
      if (password !== confirmPassword) {
        setError(lang === 'ar' ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.');
        return;
      }
    }

    setLoading(true);
    try {
      if (step === 'register') {
        const res = await api.register({
          identifier: rawIdentifier,
          authMethod: method,
          phoneCode: method === 'phone' ? country.dial : undefined,
          password,
          displayName: displayName.trim(),
          language: lang,
        });
        onAuthenticated(res.token, res.user, res.contactIds);
      } else {
        const res = await api.login({
          identifier: rawIdentifier,
          authMethod: method,
          phoneCode: method === 'phone' ? country.dial : undefined,
          password,
        });
        onAuthenticated(res.token, res.user, res.contactIds);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleBackAction = () => {
    if (step !== 'identifier') {
      setStep('identifier');
      setPassword('');
      setConfirmPassword('');
      setError(null);
      return;
    }
    onBack();
  };

  return (
    <div
      className={`min-h-screen w-full flex flex-col transition-colors ${
        theme === 'dark' ? 'corben-dark-canvas text-white' : 'corben-light-canvas text-[#141d3c]'
      }`}
    >
      {/* Top Bar matching screenshot */}
      <header className="w-full max-w-2xl mx-auto flex items-center justify-between px-4 sm:px-6 pt-4 pb-2 pt-safe">
        <button
          onClick={handleBackAction}
          className="corben-light-pill dark:bg-[#232c52] dark:text-white dark:border-white/10 min-h-[42px] px-4 rounded-full inline-flex items-center gap-2 text-sm font-semibold hover:brightness-95 transition"
        >
          {isRtl ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
          <span>{t.back}</span>
        </button>

        <div className="flex items-center gap-2.5">
          <button
            onClick={onOpenLanguage}
            className="corben-light-pill dark:bg-[#232c52] dark:text-white dark:border-white/10 min-h-[42px] px-3.5 rounded-full inline-flex items-center gap-2 text-sm font-semibold hover:brightness-95 transition"
          >
            <Globe className="w-4 h-4" />
            <span>{langOption.label}</span>
          </button>

          <button
            onClick={onToggleTheme}
            className="corben-light-pill dark:bg-[#232c52] dark:text-white dark:border-white/10 w-[42px] h-[42px] rounded-full flex items-center justify-center hover:brightness-95 transition"
            aria-label={t.theme}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Centered Card */}
      <main className="flex-1 w-full flex items-center justify-center px-5 py-8">
        <div className="corben-auth-card w-full max-w-[420px] rounded-[34px] px-7 py-9 sm:px-8 sm:py-10 flex flex-col items-center text-center">
          {/* Navy rounded-square icon badge with pearl corner dot */}
          <div className="relative mb-6">
            <div className="corben-icon-badge-navy w-[76px] h-[76px] rounded-[24px] flex items-center justify-center text-white">
              {method === 'phone' ? <Phone className="w-8 h-8" strokeWidth={1.8} /> : <Mail className="w-8 h-8" strokeWidth={1.8} />}
            </div>
            <span
              aria-hidden="true"
              className="absolute -top-1.5 -start-1.5 w-4 h-4 rounded-full bg-[#f8f3de] border-2 border-[#d5d9e4] shadow-sm"
            />
          </div>

          {step === 'identifier' ? (
            <>
              <h1 className="text-[28px] sm:text-[31px] font-bold tracking-tight mb-1.5">
                {method === 'phone' ? t.phoneTitle : t.emailTitle}
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-300 mb-6">
                {method === 'phone' ? t.phoneSubtitle : t.emailSubtitle}
              </p>

              {/* Segmented Toggle: Phone | Email */}
              <div className="w-full p-1 rounded-2xl bg-[#e4e8f0] dark:bg-[#131a34] border border-black/5 dark:border-white/10 grid grid-cols-2 gap-1 mb-6">
                <button
                  type="button"
                  onClick={() => {
                    setMethod('phone');
                    setError(null);
                  }}
                  className={`min-h-[44px] rounded-xl flex items-center justify-center gap-2 text-sm font-semibold transition ${
                    method === 'phone'
                      ? 'bg-[#172041] text-white shadow-md'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141d3c] dark:hover:text-white'
                  }`}
                >
                  <Phone className="w-4 h-4" />
                  <span>{t.phoneTab}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMethod('email');
                    setError(null);
                  }}
                  className={`min-h-[44px] rounded-xl flex items-center justify-center gap-2 text-sm font-semibold transition ${
                    method === 'email'
                      ? 'bg-[#172041] text-white shadow-md'
                      : 'text-slate-600 dark:text-slate-300 hover:text-[#141d3c] dark:hover:text-white'
                  }`}
                >
                  <Mail className="w-4 h-4" />
                  <span>{t.emailTab}</span>
                </button>
              </div>

              <form onSubmit={handleContinue} className="w-full space-y-5">
                {method === 'phone' ? (
                  <div className="w-full rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200/90 dark:border-white/10 overflow-hidden shadow-xs">
                    <button
                      type="button"
                      onClick={() => setShowCountryPicker(true)}
                      className="w-full flex items-center justify-between px-4 min-h-[52px] border-b border-slate-200/80 dark:border-white/10 hover:bg-slate-50 dark:hover:bg-white/5 transition text-sm font-semibold"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <span className="text-lg">{country.flag}</span>
                        <span>{isRtl ? country.nameAr : country.nameEn}</span>
                      </span>
                      <ChevronDown className="w-4 h-4 opacity-50" />
                    </button>

                    <div className="flex items-center px-4 min-h-[54px]" dir="ltr">
                      <span className="text-sm font-bold text-[#141d3c] dark:text-white pr-3 border-r border-slate-200 dark:border-white/15 tabular-nums select-none">
                        {country.dial}
                      </span>
                      <input
                        type="tel"
                        inputMode="tel"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="10 0000 0000"
                        className="flex-1 bg-transparent px-3 text-base font-medium outline-none placeholder:text-slate-400 tabular-nums"
                        autoFocus
                      />
                    </div>
                  </div>
                ) : (
                  <div className="w-full rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200/90 dark:border-white/10 px-4 min-h-[56px] flex items-center shadow-xs">
                    <input
                      type="email"
                      dir="ltr"
                      value={emailInput}
                      onChange={(e) => setEmailInput(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full bg-transparent text-base font-medium outline-none placeholder:text-slate-400"
                      autoFocus
                    />
                  </div>
                )}

                {error && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}

                <button
                  type="submit"
                  disabled={!canContinue || loading}
                  className={`w-full min-h-[54px] rounded-2xl text-base font-bold transition ${
                    canContinue && !loading
                      ? 'bg-[#172041] hover:bg-[#212e5a] text-white shadow-lg'
                      : 'bg-[#d9dde6] dark:bg-white/10 text-slate-500 dark:text-slate-400 cursor-not-allowed'
                  }`}
                >
                  {loading ? '...' : t.continue}
                </button>
              </form>

              {method === 'phone' && (
                <p className="mt-5 text-[12px] leading-relaxed text-slate-500 dark:text-slate-400 max-w-[300px]">
                  {t.phoneNote}
                </p>
              )}
            </>
          ) : (
            <form onSubmit={handleSubmitAuth} className="w-full space-y-4">
              <h1 className="text-2xl font-bold">
                {step === 'register' ? t.createAccountTitle : t.welcomeBackTitle}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-300 tabular-nums" dir="ltr">
                {method === 'phone' ? `${country.dial} ${phoneInput}` : emailInput}
              </p>

              {step === 'register' && (
                <div className="text-start space-y-1.5">
                  <label className="text-xs font-semibold opacity-80">{t.displayNameLabel}</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t.displayNamePlaceholder}
                    className="w-full min-h-[50px] px-4 rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10 text-sm outline-none focus:border-[#172041] dark:focus:border-white/40"
                    autoFocus
                  />
                </div>
              )}

              <div className="text-start space-y-1.5">
                <label className="text-xs font-semibold opacity-80">{t.passwordLabel}</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.passwordPlaceholder}
                  className="w-full min-h-[50px] px-4 rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10 text-sm outline-none focus:border-[#172041] dark:focus:border-white/40"
                  autoFocus={step === 'login'}
                />
              </div>

              {step === 'register' && (
                <div className="text-start space-y-1.5">
                  <label className="text-xs font-semibold opacity-80">{t.confirmPasswordLabel}</label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={t.passwordPlaceholder}
                    className="w-full min-h-[50px] px-4 rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10 text-sm outline-none focus:border-[#172041] dark:focus:border-white/40"
                  />
                </div>
              )}

              {error && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}

              <button
                type="submit"
                disabled={loading}
                className="w-full min-h-[54px] rounded-2xl bg-[#172041] hover:bg-[#212e5a] dark:corben-metal-btn text-white dark:text-[#141d3c] text-base font-bold shadow-lg transition mt-2"
              >
                {loading ? '...' : step === 'register' ? t.createAccount : t.signIn}
              </button>
            </form>
          )}
        </div>
      </main>

      {/* Country Picker Modal */}
      {showCountryPicker && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setShowCountryPicker(false)}
        >
          <div
            className="w-full sm:max-w-md max-h-[80vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
              <h2 className="text-base font-bold">{t.phoneTab}</h2>
              <button
                onClick={() => setShowCountryPicker(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-200/70 dark:border-white/10">
              <div className="flex items-center gap-2 px-3 min-h-[44px] rounded-xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10">
                <Search className="w-4 h-4 opacity-50" />
                <input
                  type="text"
                  value={countryQuery}
                  onChange={(e) => setCountryQuery(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  className="flex-1 bg-transparent text-sm outline-none"
                />
              </div>
            </div>
            <div className="overflow-y-auto corben-scroll p-2 space-y-1">
              {filteredCountries.map((c) => (
                <button
                  key={c.code}
                  onClick={() => {
                    setCountry(c);
                    setShowCountryPicker(false);
                    setCountryQuery('');
                  }}
                  className={`w-full flex items-center justify-between px-4 min-h-[48px] rounded-2xl text-sm font-medium transition ${
                    c.code === country.code
                      ? 'bg-[#172041] text-white'
                      : 'hover:bg-slate-200/70 dark:hover:bg-white/10'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <span className="text-lg">{c.flag}</span>
                    <span>{isRtl ? c.nameAr : c.nameEn}</span>
                  </span>
                  <span className="tabular-nums opacity-75" dir="ltr">
                    {c.dial}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
