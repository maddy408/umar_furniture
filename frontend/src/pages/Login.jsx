import { useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import UmarLogo from '../components/UmarLogo';

export default function Login() {
  const { t } = useTranslation();
  const { login, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(username, password);
      navigate('/', { replace: true });
    } catch (err) {
      if (!navigator.onLine) {
        setError(err.message === 'Invalid offline credentials'
          ? t('auth.invalid_credentials')
          : 'Device is offline. Enter the username and password from your last online login.');
      } else {
        setError(err.response?.data?.error || t('auth.invalid_credentials'));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="flex min-h-screen items-center justify-center p-4 font-sans bg-cover bg-center relative"
      style={{
        backgroundImage: "url('/login-furniture-bg.jpg')",
      }}
    >
      <div className="absolute inset-0 bg-[#1B120E]/45 backdrop-blur-[2px]" />
      <form
        onSubmit={submit}
        className="relative z-10 w-full max-w-sm rounded-3xl bg-[#FFFBF2] dark:bg-[#081E14] p-8 shadow-2xl border-2 border-[#D4AF37]/70"
      >
        <div className="flex justify-center mb-3">
          <UmarLogo size="lg" showText={false} />
        </div>
        <h1 className="mb-0.5 text-2xl font-black text-[#0B3D2E] dark:text-[#F5E18E] text-center tracking-tight">
          UMAR FURNITURE
        </h1>
        <p className="text-[11px] font-bold tracking-[0.22em] text-[#5D4037] dark:text-[#D4AF37] uppercase text-center mb-2">
          MANUFACTURING
        </p>
        <p className="text-xs text-[#5D4037] dark:text-[#A9BDB2] text-center mb-5">
          Kundrathur, Chennai - 600069 • POS & Inventory
        </p>

        {error && (
          <div className="mb-4 rounded-xl bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-300 border border-red-200 dark:border-red-900 font-medium">
            {error}
          </div>
        )}

        <div className="space-y-4 text-xs">
          <div>
            <label className="mb-1.5 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">
              {t('auth.username')}
            </label>
            <input
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] px-3.5 py-2.5 focus:ring-2 focus:ring-[#0B4228]/30 focus:border-[#0B4228] focus:outline-none transition-colors"
              autoFocus
            />
          </div>

          <div>
            <label className="mb-1.5 block font-semibold text-[#1C2736] dark:text-[#F1F5F9]">
              {t('auth.password')}
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-[#DCE5EF] dark:border-[#22354B] bg-[#F4F7FB] dark:bg-[#0B131E] text-[#1C2736] dark:text-[#F1F5F9] pl-3.5 pr-10 py-2.5 focus:ring-2 focus:ring-[#0B4228]/30 focus:border-[#0B4228] focus:outline-none transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5A6B82] hover:text-[#0B4228] dark:hover:text-[#D4AF37] p-1 transition-colors"
                title={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#0B4228] hover:bg-[#062818] dark:bg-[#D4AF37] dark:hover:bg-[#E5C158] py-3 font-bold text-white dark:text-[#0B131E] shadow-md transition-colors disabled:opacity-50 mt-3 text-sm"
          >
            {loading ? 'Signing in...' : t('auth.login')}
          </button>
        </div>
      </form>
    </div>
  );
}
