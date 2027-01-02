import React, {useEffect, useMemo, useState} from 'react';
import {ArrowLeft, ArrowRight, ChevronDown, Globe, Mail, Moon, Phone, RefreshCw, Search, ShieldCheck, Sun, X} from 'lucide-react';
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

function validatePhoneByCountry(dial: string, rawDigits: string): boolean {
  const clean = rawDigits.replace(/^0+/, '');
  if (dial === '+20') return /^1[0125]\d{8}$/.test(clean);
  if (dial === '+966') return /^5\d{8}$/.test(clean);
  if (dial === '+971') return /^5\d{8}$/.test(clean);
  if (dial === '+1') return /^[2-9]\d{9}$/.test(clean);
  return clean.length >= 7 && clean.length <= 14;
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
  const [method, setMethod] = useState<AuthMethod>('email');
  const [country, setCountry] = useState<CountryOption>(COUNTRIES[0]);
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [countryQuery, setCountryQuery] = useState('');

  const [phoneInput, setPhoneInput] = useState('');
  const [emailInput, setEmailInput] = useState('');

  const [step, setStep] = useState<'identifier' | 'login' | 'register'>('identifier');
  const [otpCode, setOtpCode] = useState('');
  const [otpDelivery, setOtpDelivery] = useState<'email' | 'sms' | 'pending_sms' | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const langOption = getLanguageOption(lang);
  const isRtl = langOption.dir === 'rtl';

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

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
  const phoneDigits = rawIdentifier.replace(/[^\d]/g, '');
  const canContinue =
    method === 'phone'
      ? validatePhoneByCountry(country.dial, phoneDigits)
      : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(rawIdentifier);

  const triggerSendOtp = async () => {
    const otpRes = await api.sendOtp(
      rawIdentifier,
      method,
      method === 'phone' ? country.dial : undefined,
      lang,
    );
    setOtpDelivery(otpRes.delivery);
    setResendCooldown(60);
  };

  const handleContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!canContinue) {
      if (method === 'phone') {
        setError(
          lang === 'ar'
            ? 'يرجى إدخال رقم هاتف صحيح ومطابق للدولة المختارة.'
            : 'Please enter a valid phone number for the selected country.',
        );
      }
      return;
    }
    setLoading(true);
    try {
      const res = await api.checkIdentifier(rawIdentifier, method, method === 'phone' ? country.dial : undefined);
      if (res.exists) {
        setStep('login');
      } else {
        await triggerSendOtp();
        setStep('register');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || loading) return;
    setError(null);
    setLoading(true);
    try {
      await triggerSendOtp();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend code');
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
      if (otpDelivery !== 'pending_sms' && otpCode.trim().length !== 6) {
        setError(
          lang === 'ar'
            ? 'يرجى إدخال كود التحقق المكون من 6 أرقام المرسل إليك.'
            : 'Please enter the 6-digit verification code sent to you.',
        );
        return;
      }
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
          otp: otpCode.trim(),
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
      setOtpCode('');
      setOtpDelivery(null);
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
        <div className="corben-auth-card w-full max-w-[420px] rounded-[26px] px-7 py-9 sm:px-8 sm:py-10 flex flex-col items-center text-center">
          {/* Navy rounded-square icon badge with pearl corner dot */}
          <div className="relative mb-6">
            <div className="corben-icon-badge-navy w-[76px] h-[76px] rounded-[22px] flex items-center justify-center text-white">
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
                  className={`min-h-[44px] rounded-2xl flex items-center justify-center gap-2 text-sm font-semibold transition ${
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
                  className={`min-h-[44px] rounded-2xl flex items-center justify-center gap-2 text-sm font-semibold transition ${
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
              {step === 'register' && otpDelivery !== 'pending_sms' && (
                <div className="text-start space-y-1.5 p-3.5 rounded-2xl bg-slate-100/90 dark:bg-[#141b35] border border-slate-200/80 dark:border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold inline-flex items-center gap-1.5 text-[#172041] dark:text-indigo-300">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>{lang === 'ar' ? 'كود التحقق (6 أرقام)' : 'Verification Code (6 digits)'}</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleResendOtp}
                      disabled={resendCooldown > 0 || loading}
                      className="text-[11px] font-semibold inline-flex items-center gap-1 text-[#172041] dark:text-indigo-300 disabled:opacity-45"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>
                        {resendCooldown > 0
                          ? lang === 'ar'
                            ? `إعادة الإرسال (${resendCooldown}ث)`
                            : `Resend (${resendCooldown}s)`
                          : lang === 'ar'
                          ? 'إعادة إرسال الكود'
                          : 'Resend code'}
                      </span>
                    </button>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    dir="ltr"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                    placeholder="000000"
                    className="w-full min-h-[48px] px-4 rounded-2xl bg-white dark:bg-[#1c2444] border border-slate-200 dark:border-white/15 text-center text-lg font-extrabold tracking-[0.35em] outline-none focus:border-[#172041]"
                    autoFocus
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-300 leading-relaxed">
                    {lang === 'ar'
                      ? 'تم إرسال كود التحقق إلى بريدك الإلكتروني (تحقق من البريد الوارد أو الرسائل غير المرغوب فيها).'
                      : 'A 6-digit verification code was sent to your email (check Inbox or Spam).'}
                  </p>
                </div>
              )}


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
            className="w-full sm:max-w-md max-h-[80vh] flex flex-col rounded-t-[22px] sm:rounded-[22px] bg-[#f7f8fc] dark:bg-[#1c2444] text-[#141d3c] dark:text-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-white/20 mx-auto mt-3 sm:hidden" />
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10">
              <h2 className="text-base font-bold">{t.phoneTab}</h2>
              <button
                onClick={() => setShowCountryPicker(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-2xl hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-3 border-b border-slate-200/70 dark:border-white/10">
              <div className="flex items-center gap-2 px-3 min-h-[44px] rounded-2xl bg-white dark:bg-[#141b35] border border-slate-200 dark:border-white/10">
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
