import { useState, type FormEvent, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { createBrief, getBriefs, updateBrief, deleteBrief, type BusinessBrief, type BriefPayload, type Platform, type PreferredTone } from '../api/brief';
import { useAuth } from '../context/AuthContext';
import PageShell from '../components/layout/PageShell';
import { apiErrorMessage } from '../lib/apiError';
import Icon from '../components/ui/Icon';

const INDUSTRIES = [
  'Food & Beverage',
  'Retail & E-commerce',
  'Health & Wellness',
  'Professional Services',
  'Technology',
  'Education',
  'Travel & Hospitality',
  'Beauty & Fashion',
  'Other',
];

const TONE_OPTIONS: { value: PreferredTone; label: string }[] = [
  { value: 'casual', label: 'Casual — friendly, conversational' },
  { value: 'formal', label: 'Formal — professional, authoritative' },
  { value: 'question-based', label: 'Question-based — engaging, interactive' },
];

const PLATFORM_OPTIONS: { value: Platform; label: string }[] = [
  { value: 'instagram', label: 'Instagram' },
  { value: 'facebook', label: 'Facebook' },
];

// UNIQUE FEATURE: Business Brief (brand voice)
// The business name, industry, audience and tone saved here are sent with every AI request,
// so captions and tone checks always match this business's own brand voice.
export default function BusinessBriefPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [briefs, setBriefs] = useState<BusinessBrief[]>([]);
  const [existingBrief, setExistingBrief] = useState<BusinessBrief | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [businessName, setBusinessName] = useState('');
  const [industry, setIndustry] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [preferredTone, setPreferredTone] = useState<PreferredTone>('casual');
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [productsServices, setProductsServices] = useState('');
  const [usp, setUsp] = useState('');
  const [brandPersonality, setBrandPersonality] = useState('');
  const [contentGoal, setContentGoal] = useState('');
  const [isShared, setIsShared] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function populateBrief(b: BusinessBrief | null) {
    setExistingBrief(b);
    setConfirmDelete(false);
    setError(null);
    setSuccess(false);

    if (b) {
      setBusinessName(b.business_name);
      setIndustry(b.industry);
      setTargetAudience(b.target_audience);
      setPreferredTone(b.preferred_tone);
      setPlatforms(b.platforms);
      setProductsServices(b.products_services ?? '');
      setUsp(b.usp ?? '');
      setBrandPersonality(b.brand_personality ?? '');
      setContentGoal(b.content_goal ?? '');
      setIsShared(b.is_shared);
    } else {
      setBusinessName('');
      setIndustry('');
      setTargetAudience('');
      setPreferredTone('casual');
      setPlatforms(['instagram']);
      setProductsServices('');
      setUsp('');
      setBrandPersonality('');
      setContentGoal('');
      setIsShared(false);
    }
  }

  // You can edit your own briefs; admins can also edit briefs shared by another admin.
  // Everyone else sees a shared brief read-only.
  const canEdit = !existingBrief || existingBrief.user_id === user?.id || (isAdmin && existingBrief.is_shared);

  useEffect(() => {
    getBriefs()
      .then((data) => {
        setBriefs(data);
        if (data.length > 0) {
          populateBrief(data[0]);
        }
      })
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, []);

  function togglePlatform(platform: Platform) {
    setPlatforms((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform],
    );
  }

  async function handleDelete() {
    if (!existingBrief) return;
    setIsDeleting(true);
    setError(null);
    try {
      await deleteBrief(existingBrief.id);
      const remaining = briefs.filter((b) => b.id !== existingBrief.id);
      setBriefs(remaining);
      populateBrief(remaining.length > 0 ? remaining[0] : null);
    } catch {
      setError('Failed to delete brief. Please try again.');
    } finally {
      setIsDeleting(false);
      setConfirmDelete(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    if (platforms.length === 0) {
      setError('Please select at least one platform.');
      return;
    }

    const payload: BriefPayload = {
      business_name: businessName,
      industry,
      target_audience: targetAudience,
      preferred_tone: preferredTone,
      platforms,
      products_services: productsServices || null,
      usp: usp || null,
      brand_personality: brandPersonality || null,
      content_goal: contentGoal || null,
      ...(isAdmin ? { is_shared: isShared } : {}),
    };

    setIsSubmitting(true);
    try {
      if (existingBrief) {
        const updated = await updateBrief(existingBrief.id, payload);
        setExistingBrief(updated);
        setBriefs((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      } else {
        const created = await createBrief(payload);
        setExistingBrief(created);
        setBriefs((prev) => [created, ...prev]);
      }
      setSuccess(true);
      // The banner is above a long form; bring it into view since Save is at the bottom.
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: unknown) {
      const msg =
        apiErrorMessage(err, 'Something went wrong. Please try again.');
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isLoading) {
    return (
      <PageShell currentPage="Business Brief" back eyebrow="Setup" title="Your business brief">
        <div className="flex justify-center py-20" role="status" aria-label="Loading your business brief">
          <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
        </div>
      </PageShell>
    );
  }

  const inputCls = "w-full bg-white/3 border border-white/8 text-white placeholder-gray-600 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500/30 transition";
  const labelCls = "block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2";

  return (
    <PageShell
      currentPage="Business Brief"
      back
      eyebrow="Setup"
      title={existingBrief ? 'Update your business brief' : 'Set up your business brief'}
      description="Tell us about your business. Your posts are saved under this brand."
    >
        {/* Brand Switcher / Multiple Briefs Selector */}
        {briefs.length > 0 && (
          <div className="mb-6 p-2 bg-white/3 border border-white/8 rounded-2xl">
            <p className="text-[11px] font-semibold text-gray-500 uppercase tracking-widest px-2 mb-2">
              Your Brand Profiles ({briefs.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {briefs.map((b) => {
                const isSelected = existingBrief?.id === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => populateBrief(b)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all flex items-center gap-1.5 ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-md shadow-blue-500/20'
                        : 'bg-white/5 text-gray-400 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <span>{b.business_name}</span>
                    {b.is_shared && (
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${isSelected ? 'bg-white/20' : 'bg-blue-500/15 text-blue-400'}`}>Shared</span>
                    )}
                    {isSelected && <Icon name="check" className="h-3.5 w-3.5" />}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => populateBrief(null)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                  existingBrief === null
                    ? 'border-blue-500 bg-blue-500/20 text-white'
                    : 'border-dashed border-white/20 text-gray-400 hover:text-white hover:border-white/40'
                }`}
              >
                + Add Brand
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-xl px-4 py-3 mb-6">
            {error}
          </div>
        )}
        {success && (
          <div className="bg-green-500/10 border border-green-500/30 text-green-400 text-sm rounded-xl px-4 py-3 mb-6">
            <span className="inline-flex items-center gap-2"><Icon name="check-circle" className="h-4 w-4" />Brief saved successfully.</span>
          </div>
        )}

        {existingBrief && !canEdit && (
          <div className="bg-blue-500/10 border border-blue-500/30 text-blue-300 text-sm rounded-xl px-4 py-3 mb-6">
            Shared by {existingBrief.owner_name || 'an admin'}. You can write posts for this brand, but only an admin can edit it.
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <fieldset disabled={!canEdit} className="space-y-6 min-w-0 border-0 p-0 m-0">
          {/* Stacked on phones so the industry dropdown isn't clipped */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Business name</label>
              <input maxLength={120}
                type="text"
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className={inputCls}
                placeholder="e.g. Sunrise Bakery"
              />
            </div>
            <div>
              <label className={labelCls}>Industry</label>
              <select
                required
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="w-full border border-white/8 text-white rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500/30 transition appearance-none pr-10"
              style={{
                background: `#0f0f17 url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%236b7280' d='M6 8L1 3h10z'/%3E%3C/svg%3E") no-repeat right 14px center`,
              }}
              >
                <option value="">Select…</option>
                {INDUSTRIES.map((ind) => (
                  <option key={ind} value={ind}>{ind}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={labelCls}>Target audience</label>
            <textarea maxLength={500}
              required
              rows={3}
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              className={inputCls + ' resize-none'}
              placeholder="e.g. Busy parents aged 25-45 looking for healthy weekday meals"
            />
          </div>

          <div>
            <label className={labelCls}>Preferred tone</label>
            <div className="space-y-2">
              {TONE_OPTIONS.map((opt) => (
                <label
                  key={opt.value}
                  className={`flex items-center gap-3 cursor-pointer rounded-xl border px-4 py-3.5 transition-all ${
                    preferredTone === opt.value
                      ? 'border-blue-500/60 bg-blue-500/10 shadow-lg shadow-blue-500/5'
                      : 'border-white/8 bg-white/3 hover:border-white/20'
                  }`}
                >
                  <input
                    type="radio"
                    name="tone"
                    value={opt.value}
                    checked={preferredTone === opt.value}
                    onChange={() => setPreferredTone(opt.value)}
                    className="accent-blue-500"
                  />
                  <span className="text-sm text-gray-300">{opt.label}</span>
                  {preferredTone === opt.value && (
                    <span className="ml-auto text-xs text-blue-400 font-semibold">Selected</span>
                  )}
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className={labelCls}>Platforms</label>
            <div className="grid grid-cols-2 gap-3">
              {PLATFORM_OPTIONS.map((opt) => (
                <label
                  key={opt.value}
                  className={`flex items-center gap-3 cursor-pointer rounded-xl border px-4 py-3.5 transition-all ${
                    platforms.includes(opt.value)
                      ? 'border-blue-500/60 bg-blue-500/10 shadow-lg shadow-blue-500/5'
                      : 'border-white/8 bg-white/3 hover:border-white/20'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={platforms.includes(opt.value)}
                    onChange={() => togglePlatform(opt.value)}
                    className="accent-blue-500"
                  />
                  <span className="text-sm text-gray-300 font-medium">{opt.label}</span>
                  {platforms.includes(opt.value) && (
                    <span className="ml-auto"><Icon name="check" className="h-4 w-4 text-blue-400" /></span>
                  )}
                </label>
              ))}
            </div>
          </div>

          {/* Extra business details */}
          <div className="pt-2">
            <div className="flex items-center gap-3 mb-4">
              <div className="h-px flex-1 bg-white/8" />
              <span className="text-xs font-bold text-gray-500 uppercase tracking-widest">More about your business</span>
              <div className="h-px flex-1 bg-white/8" />
            </div>
            <p className="text-xs text-gray-600 mb-4">Optional — extra details about your business, kept with your brand.</p>
            <div className="space-y-4">
              <div>
                <label className={labelCls}>Products / services</label>
                <input maxLength={1000}
                  type="text"
                  value={productsServices}
                  onChange={(e) => setProductsServices(e.target.value)}
                  className={inputCls}
                  placeholder="e.g. Handmade soaps, bath salts, gift sets"
                />
              </div>
              <div>
                <label className={labelCls}>Unique selling point (USP)</label>
                <input maxLength={500}
                  type="text"
                  value={usp}
                  onChange={(e) => setUsp(e.target.value)}
                  className={inputCls}
                  placeholder="e.g. All natural ingredients, locally sourced, plastic-free"
                />
              </div>
              <div>
                <label className={labelCls}>Brand personality</label>
                <div className="grid grid-cols-2 gap-2">
                  {['Bold and confident', 'Warm and friendly', 'Witty and humorous', 'Calm and trustworthy'].map((p) => (
                    <button
                      type="button"
                      key={p}
                      onClick={() => setBrandPersonality((prev) => (prev === p ? '' : p))}
                      className={`flex items-center justify-between px-3.5 py-3 rounded-xl border text-left transition-all text-sm ${
                        brandPersonality === p
                          ? 'border-blue-500/60 bg-blue-500/15 text-white font-medium'
                          : 'border-white/8 bg-white/3 text-gray-400 hover:border-white/20'
                      }`}
                    >
                      <span>{p}</span>
                      {brandPersonality === p && <Icon name="check" className="h-4 w-4 text-blue-400" />}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className={labelCls}>Goal of this post</label>
                <div className="grid grid-cols-2 gap-2">
                  {['Promote a product', 'Drive website traffic', 'Build brand awareness', 'Announce an offer'].map((g) => (
                    <button
                      type="button"
                      key={g}
                      onClick={() => setContentGoal((prev) => (prev === g ? '' : g))}
                      className={`flex items-center justify-between px-3.5 py-3 rounded-xl border text-left transition-all text-sm ${
                        contentGoal === g
                          ? 'border-blue-500/60 bg-blue-500/15 text-white font-medium'
                          : 'border-white/8 bg-white/3 text-gray-400 hover:border-white/20'
                      }`}
                    >
                      <span>{g}</span>
                      {contentGoal === g && <Icon name="check" className="h-4 w-4 text-blue-400" />}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {isAdmin && (
            <label className="flex items-start gap-3 rounded-xl border border-white/8 bg-white/3 px-4 py-3 cursor-pointer">
              <input type="checkbox" checked={isShared} onChange={(e) => setIsShared(e.target.checked)} className="mt-0.5 accent-blue-500" />
              <span>
                <span className="block text-sm font-semibold text-white">Share with the team</span>
                <span className="block text-xs text-gray-500">Every account can see this brief and write posts for it. Only admins can edit it.</span>
              </span>
            </label>
          )}
          </fieldset>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-white/5">
            {canEdit && (
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg py-3 px-7 text-sm font-semibold text-white whitespace-nowrap transition-colors disabled:opacity-50 flex items-center gap-2 bg-blue-600 hover:bg-blue-500"
            >
              {isSubmitting ? (
                <>
                  <span className="inline-block w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Saving…
                </>
              ) : existingBrief ? 'Update brief' : 'Save brief'}
            </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="text-sm text-gray-500 hover:text-gray-300 px-4 py-3 transition-colors"
            >
              Cancel
            </button>

            {existingBrief && canEdit && (
              <div className="ml-auto flex items-center gap-2">
                {confirmDelete ? (
                  <>
                    <span className="text-xs text-rose-400">Delete brief?</span>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={handleDelete}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors"
                    >
                      {isDeleting ? 'Deleting…' : 'Yes, delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-2.5 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="-mr-3 px-3 py-2 rounded-xl text-xs font-semibold text-rose-400/80 hover:text-rose-300 hover:bg-rose-500/10 whitespace-nowrap transition-colors"
                  >
                    Delete brief
                  </button>
                )}
              </div>
            )}
          </div>
        </form>
    </PageShell>
  );
}
