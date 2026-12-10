'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { 
  Leaf, Calendar, Users, ArrowRight,
  HelpCircle, ChevronDown, ChevronUp, ExternalLink, 
  UserPlus as UserPlusIcon
} from 'lucide-react';
import { getDictionary } from '@/lib/get-dictionary';
import { supabase } from '@/lib/supabase';
import dynamic from 'next/dynamic';
import CountdownWidget from './components/CountdownWidget';
import NewsletterForm from '../components/NewsletterForm';
import TestimonialsSlider from './components/TestimonialsSlider';
import InstagramFeedGrid from './components/InstagramFeedGrid';

const PollComponent = dynamic(() => import('./components/PollComponent'), {
  loading: () => <div className="h-48 rounded-[2.5rem] border-2 border-black bg-white animate-pulse dark:border-white dark:bg-black" />,
  ssr: false
});
const passthroughLoader = ({ src }: { src: string }) => src;

interface HomePageClientProps {
  lang: string;
  initialDict?: any;
  initialHome?: any;
  initialHeroBg?: string;
}

export default function HomePageClient({ lang, initialDict = null, initialHome = null, initialHeroBg = "" }: HomePageClientProps) {

  const isSafeImageSrc = (value: unknown) => {
    if (typeof value !== 'string') return false;
    if (!value) return false;
    if (value.startsWith('/')) return true;
    return /^https?:\/\//.test(value);
  };

  const [openFaq, setOpenFaq] = useState<string | null>(null);
  const [dict, setDict] = useState<any>(initialDict);
  const [homeCfg, setHomeCfg] = useState<any>(initialHome);
  const [faqs, setFaqs] = useState<any[]>([]);
  const [partners, setPartners] = useState<any[]>([]);
  const [posts, setPosts] = useState<any[]>([]);
  const [nextEvent, setNextEvent] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [heroBg, setHeroBg] = useState<string>(initialHeroBg);
  // Příspěvky, jejichž obrázek se nepodařilo načíst → zobrazí se náhradní grafika místo prázdného boxu.
  const [brokenPostImages, setBrokenPostImages] = useState<Record<string, true>>({});
  const markPostImageBroken = (id: unknown) => setBrokenPostImages((prev) => ({ ...prev, [String(id)]: true }));

  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        // Slovník normálně přichází z SSR; načítáme ho jen jako zálohu.
        if (!initialDict) {
          const d = await getDictionary(lang);
          setDict(d.homePage);
        }

        const today = new Date().toISOString().split('T')[0];
        const nowIso = new Date().toISOString();

        let cfgRes: any = null;
        try {
          cfgRes = await fetch('/api/site-config', { cache: 'no-store' }).then((r) => r.json());
        } catch {}

        let faqRes: any = { data: [] };
        try {
          faqRes = await supabase.from('faqs').select('*').eq('is_public', true).order('sort_order', { ascending: true });
        } catch {}

        let partnerRes: any = { data: [] };
        try {
          partnerRes = await supabase.from('partners').select('*').order('sort_order', { ascending: true });
        } catch {}

        let postsRes: any = { data: [] };
        try {
          postsRes = await supabase
            .from('posts')
            .select('*')
            .not('published_at', 'is', null)
            .lte('published_at', nowIso)
            .order('published_at', { ascending: false })
            .limit(6);
        } catch {}

        let nextEventRes: any = { data: null };
        try {
          nextEventRes = await supabase
            .from('events')
            .select('*')
            .not('published_at', 'is', null)
            .lte('published_at', nowIso)
            .gte('date', today)
            .order('date', { ascending: true })
            .limit(1)
            .maybeSingle();
        } catch {}

        setHomeCfg(cfgRes?.config?.home || initialHome || null);
        setFaqs(faqRes?.data || []);
        setPartners(partnerRes?.data || []);
        // Jen platné položky: bez titulku by karta zůstala prázdná.
        const validPosts = (Array.isArray(postsRes?.data) ? postsRes.data : []).filter(
          (p: any) => p && p.id != null && String(p.title || p.title_en || '').trim(),
        );
        setPosts(validPosts.slice(0, 2));
        setNextEvent(nextEventRes?.data || null);

        const hero = cfgRes?.config?.home?.hero || {};
        const legacyBgRaw = hero?.backgrounds;
        const abEnabled = hero?.ab?.enabled === true;
        const splitRaw = Number(hero?.ab?.split);
        const split = Number.isFinite(splitRaw) ? Math.min(90, Math.max(10, Math.round(splitRaw))) : 50;
        const backgroundsA = Array.isArray(hero?.backgroundsA) ? hero.backgroundsA : [];
        const backgroundsB = Array.isArray(hero?.backgroundsB) ? hero.backgroundsB : [];

        const chooseFromPool = (pool: any[], seed: string) => {
          const arr = pool.filter(isSafeImageSrc).map(String);
          if (!arr.length) return '';
          let h = 0;
          for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
          return arr[h % arr.length] || '';
        };

        let heroBgUrl = '';
        if (abEnabled && backgroundsA.length && backgroundsB.length) {
          let v = '';
          try {
            v = String(window.localStorage.getItem('pupen_hero_ab') || '');
          } catch {}
          if (v !== 'a' && v !== 'b') {
            v = Math.random() * 100 < split ? 'a' : 'b';
            try {
              window.localStorage.setItem('pupen_hero_ab', v);
            } catch {}
          }
          const dateKey = new Date().toISOString().slice(0, 10);
          heroBgUrl = chooseFromPool(v === 'a' ? backgroundsA : backgroundsB, `${v}|${dateKey}`);
        }

        // Bez A/B testu ponecháme pozadí vybrané na serveru (žádná výměna fotky po hydrataci).
        if (!heroBgUrl && initialHeroBg) heroBgUrl = initialHeroBg;
        if (!heroBgUrl && !initialHome) {
          if (Array.isArray(legacyBgRaw) && legacyBgRaw.length > 0) {
            const randomIndex = Math.floor(Math.random() * legacyBgRaw.length);
            heroBgUrl = isSafeImageSrc(legacyBgRaw[randomIndex]) ? String(legacyBgRaw[randomIndex]) : '';
          } else if (isSafeImageSrc(legacyBgRaw)) {
            heroBgUrl = String(legacyBgRaw);
          }
        }

        setHeroBg(heroBgUrl);
      } catch {
        if (!initialHome) setHomeCfg(null);
        setFaqs([]);
        setPartners([]);
        setPosts([]);
        setNextEvent(null);
      } finally {
        setLoading(false);
      }
    }
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const toggleFaq = (id: string) => {
    setOpenFaq(openFaq === id ? null : id);
  };

  if (!dict) {
    return (
      <div className="min-h-screen bg-white dark:bg-black text-black dark:text-white font-sans selection:bg-green-100 selection:text-green-900">
        <div className="max-w-5xl mx-auto px-6 pt-16 pb-28">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-white dark:bg-black text-black dark:text-white rounded-full text-[10px] font-black uppercase tracking-widest border-2 border-black dark:border-white">
            <Leaf size={12} className="text-green-600 dark:text-green-400" /> Pupen
          </div>
          <h1 className="mt-6 text-4xl md:text-6xl font-black tracking-tight">
            {lang === 'en' ? 'Studentský spolek Pupen, z.s.' : 'Studentský spolek Pupen, z.s.'}
          </h1>
          <p className="mt-4 text-stone-500 dark:text-stone-400 font-medium leading-relaxed max-w-3xl">
            {lang === 'en'
              ? 'We connect students, science and fun at our faculty. This website provides public information and member features.'
              : 'Propojujeme studenty, vědu a zábavu na naší fakultě. Web obsahuje veřejné informace a členské funkce.'}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-bold text-stone-500 dark:text-stone-400">
            <Link href={`/${lang}/ochrana-soukromi`} className="hover:text-green-700 dark:hover:text-green-400 underline underline-offset-4 decoration-green-200">
              {lang === 'en' ? 'Privacy policy' : 'Ochrana soukromí'}
            </Link>
            <span className="text-stone-300">•</span>
            <Link href={`/${lang}/tos`} className="hover:text-green-700 dark:hover:text-green-400 underline underline-offset-4 decoration-green-200">
              {lang === 'en' ? 'Terms of service' : 'Obchodní podmínky'}
            </Link>
            <span className="text-stone-300">•</span>
            <Link href={`/${lang}/login`} className="hover:text-green-700 dark:hover:text-green-400 underline underline-offset-4 decoration-green-200">
              {lang === 'en' ? 'Member login' : 'Přihlášení členů'}
            </Link>
          </div>
          <div className="mt-10 h-10 w-64 bg-white dark:bg-black rounded-2xl border-2 border-black dark:border-white animate-pulse" />
        </div>
      </div>
    );
  }

  const widgets = (homeCfg?.widgets && typeof homeCfg.widgets === 'object' ? homeCfg.widgets : {}) as any;
  const ctaCfg = homeCfg?.cta && typeof homeCfg.cta === 'object' ? homeCfg.cta : {};
  const testimonialsCfg = homeCfg?.testimonials && typeof homeCfg.testimonials === 'object' ? homeCfg.testimonials : {};
  const testimonialsHtml = String(lang) === 'en' ? String((testimonialsCfg as any).html_en || '') : String((testimonialsCfg as any).html_cs || '');

  return (
    <div className="min-h-screen bg-white dark:bg-black text-black dark:text-white font-sans selection:bg-green-100 selection:text-green-900">
      
      {/* --- 1. HERO SECTION --- */}
      {widgets.hero !== false && (
      <header className="relative min-h-[70vh] sm:min-h-[85vh] lg:min-h-[90vh] flex items-center justify-center text-center px-4 overflow-visible bg-black">
        <div className="absolute inset-0 z-0">
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/20 to-black/40 z-10" />
          <Image 
            src={heroBg ? String(heroBg) : '/img/prezentace_pupen.jpg'} 
            alt="Students" 
            fill
            priority
            sizes="100vw"
            className="object-cover blur-sm transition-all duration-700"
            onError={() => setHeroBg('/img/prezentace_pupen.jpg')}
            onLoad={(e) => e.currentTarget.classList.remove('blur-sm')}
          />
        </div>
        
        <div className="relative z-20 w-full max-w-5xl mx-auto -mt-10 sm:-mt-20">
          <h1 className="text-4xl sm:text-6xl md:text-7xl lg:text-8xl font-extrabold mb-4 leading-tight tracking-tighter text-white drop-shadow-2xl px-2">
            {dict.heroTitleStart} <span className="text-green-400">{dict.heroTitleGreen}</span>.
          </h1>
          <p className="text-sm sm:text-xl lg:text-2xl mb-8 text-stone-100/90 max-w-2xl mx-auto font-medium px-6">
            {dict.heroSub}
          </p>
        </div>
      </header>
      )}

      {/* --- 2. RYCHLÝ PŘEHLED --- */}
      <section className="relative z-40 px-4 sm:px-6 max-w-6xl mx-auto -mt-24 sm:-mt-34">
        {widgets.countdown !== false && nextEvent && (
          <div className="mb-8">
            <CountdownWidget 
              targetDate={`${nextEvent.date}T${nextEvent.time}`} 
              title={nextEvent.title} 
              lang={lang} 
            />
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
          {[
            { Icon: Users, title: dict.feat1Title, text: dict.feat1Text },
            { Icon: Calendar, title: dict.feat2Title, text: dict.feat2Text },
            { Icon: Leaf, title: dict.feat3Title, text: dict.feat3Text }
          ].map((item, i) => (
            <div 
              key={i} 
              className="group rounded-[2rem] border-2 border-black bg-white p-8 text-center transition-all duration-300 hover:-translate-y-2 hover:border-green-600 hover:bg-green-50 dark:border-white dark:bg-black dark:hover:border-green-500 dark:hover:bg-green-950"
            >
              <div>
                <div className="w-14 h-14 mx-auto bg-white dark:bg-black rounded-2xl flex items-center justify-center mb-6 group-hover:scale-110 group-hover:bg-green-600 dark:group-hover:bg-green-600 transition-all duration-500 border-2 border-black dark:border-white group-hover:border-green-600 dark:group-hover:border-green-600">
                  <item.Icon className="w-7 h-7 text-green-600 dark:text-green-400 group-hover:text-white dark:group-hover:text-white transition-colors duration-500" />
                </div>
                <h3 className="text-xl font-bold mb-3 text-black dark:text-white tracking-tight">{item.title}</h3>
                <p className="text-black dark:text-white text-sm leading-relaxed px-2">{item.text}</p>
                <div className="w-0 h-1 bg-green-500 mx-auto mt-6 rounded-full group-hover:w-12 transition-all duration-500" />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* --- 3. O NÁS --- */}
      <section className="py-20 sm:py-16 px-6 max-w-6xl mx-auto overflow-hidden">
        <div className="grid lg:grid-cols-2 gap-12 lg:gap-20 items-center">
          <div className="order-2 lg:order-1">
            <span className="text-green-600 dark:text-green-400 font-bold uppercase tracking-widest text-xs sm:text-sm mb-3 block">{dict.aboutBadge}</span>
            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-black dark:text-white mb-6 leading-tight">
              {dict.aboutTitleStart} <span className="text-green-600 dark:text-green-400 underline decoration-4 decoration-green-200">{dict.aboutTitleUnderline}</span>.
            </h2>
            <div className="space-y-5 text-base sm:text-lg text-stone-500 dark:text-stone-400 leading-relaxed">
              <p>{dict.aboutP1}</p>
              <p>{dict.aboutP2}</p>
            </div>
            <div className="mt-10">
              <Link href={`/${lang}/o-nas#pribeh`} className="inline-flex items-center gap-2 text-lg font-bold text-green-700 dark:text-green-400 hover:text-green-800 dark:hover:text-green-300 transition-colors group">
                {dict.aboutLink} <ArrowRight className="group-hover:translate-x-1 transition-transform" size={20} />
              </Link>
            </div>
          </div>
          <div className="relative order-1 lg:order-2 px-4 sm:px-0">
            <div className="absolute -inset-4 bg-green-50 dark:bg-green-950 rounded-3xl rotate-2 -z-10 hidden sm:block border-2 border-green-600 dark:border-green-400"></div>
            <Image 
              src="/img/listopad_pupen.jpg" 
              alt="Pupen" 
              width={800}
              height={550}
              className="rounded-2xl border-2 border-black dark:border-white w-full aspect-[4/3] lg:aspect-auto object-cover h-auto lg:h-[550px] blur-sm transition-all duration-700"
              style={{ objectPosition: '50% 25%' }}
              onLoad={(e) => e.currentTarget.classList.remove('blur-sm')}
            />
          </div>
        </div>
      </section>

      {/* --- 4. NOVINKY A ANKETA --- */}
      <section className="py-20 sm:py-32 px-6 max-w-6xl mx-auto overflow-hidden">
        <div className="grid lg:grid-cols-3 gap-12">
          <div className="lg:col-span-2 space-y-12">
            <header className="flex items-center justify-between gap-4 mb-12">
              <h2 className="text-3xl sm:text-5xl font-black text-black dark:text-white tracking-tighter leading-none">
                {dict.newsTitle}
              </h2>
              <Link href={`/${lang}/novinky`} className="flex shrink-0 items-center gap-2 py-2 text-sm sm:text-base text-green-600 dark:text-green-400 font-bold hover:gap-3 transition-all">
                {dict.allNews} <ArrowRight size={20} />
              </Link>
            </header>
            
            <div className="grid sm:grid-cols-2 gap-8">
               {posts.length > 0 ? (
                 posts.map((post) => (
                   <article key={post.id} className="relative bg-white dark:bg-black p-6 rounded-[2.5rem] border-2 border-black dark:border-white transition-all duration-500 group">
                      <div className="h-48 bg-white dark:bg-black rounded-[2rem] mb-6 overflow-hidden relative border-2 border-black dark:border-white">
                         {isSafeImageSrc(String(post.image_url ?? '')) && !brokenPostImages[String(post.id)] ? (
                           <Image
                             {...(String(post.image_url).startsWith('http') ? { loader: passthroughLoader, unoptimized: true, referrerPolicy: 'no-referrer' as const } : {})}
                             src={String(post.image_url)}
                             alt={(lang === 'en' && post.title_en ? post.title_en : post.title) || ''}
                             fill
                             className="object-cover group-hover:scale-105 transition duration-500"
                             sizes="(max-width: 640px) 100vw, 50vw"
                             onError={() => markPostImageBroken(post.id)}
                           />
                         ) : (
                           <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-green-50 text-green-600 dark:bg-green-950 dark:text-green-400" aria-hidden="true">
                             <Leaf size={44} />
                             <span className="text-[10px] font-black uppercase tracking-[0.3em]">Pupen</span>
                           </div>
                         )}
                      </div>
                      <span className="text-[10px] font-black uppercase tracking-widest text-green-600 dark:text-green-400 mb-2 block">
                        {post.category || (lang === 'en' ? 'News' : 'Novinka')} • {new Date(post.published_at || post.created_at).toLocaleDateString(lang === 'cs' ? 'cs-CZ' : 'en-US')}
                      </span>
                      <h3 className="text-xl font-bold text-black dark:text-white mb-4 group-hover:text-green-600 dark:group-hover:text-green-400 transition-colors line-clamp-2">
                        {lang === 'en' && post.title_en ? post.title_en : post.title}
                      </h3>
                      {(lang === 'en' && post.excerpt_en ? post.excerpt_en : post.excerpt) ? (
                        <p className="text-stone-500 dark:text-stone-400 text-sm mb-6 line-clamp-2">
                          {lang === 'en' && post.excerpt_en ? post.excerpt_en : post.excerpt}
                        </p>
                      ) : null}
                      <Link href={`/${lang}/novinky/${post.id}`} className="inline-flex items-center gap-2 text-black dark:text-white font-black uppercase tracking-widest text-[10px] hover:text-green-600 dark:hover:text-green-400 transition after:absolute after:inset-0 after:rounded-[2.5rem] after:content-['']">
                         {dict.readMore} <ArrowRight size={14} />
                      </Link>
                   </article>
                 ))
               ) : loading ? (
                 [1, 2].map((i) => (
                   <div key={i} className="bg-white dark:bg-black p-6 rounded-[2.5rem] border-2 border-black dark:border-white animate-pulse">
                     <div className="h-48 bg-stone-100 dark:bg-stone-900 rounded-[2rem] mb-6" />
                     <div className="h-4 w-24 bg-stone-100 dark:bg-stone-900 rounded mb-4" />
                     <div className="h-6 w-full bg-stone-100 dark:bg-stone-900 rounded mb-4" />
                     <div className="h-12 w-full bg-stone-100 dark:bg-stone-900 rounded" />
                   </div>
                 ))
               ) : (
                 <div className="sm:col-span-2 rounded-[2.5rem] border-2 border-dashed border-black/30 dark:border-white/30 px-6 py-12 text-center">
                   <Leaf className="mx-auto mb-4 text-green-600 dark:text-green-400" size={32} aria-hidden="true" />
                   <p className="font-medium text-stone-500 dark:text-stone-400">{dict.newsEmpty}</p>
                   <Link href={`/${lang}/akce`} className="mt-6 inline-flex items-center gap-2 rounded-xl border-2 border-black dark:border-white px-5 py-3 text-[10px] font-black uppercase tracking-widest text-black dark:text-white hover:border-green-600 hover:text-green-600 dark:hover:border-green-400 dark:hover:text-green-400 transition">
                     {dict.ctaBtnEvents} <ArrowRight size={14} />
                   </Link>
                 </div>
               )}
            </div>
          </div>

          <div className="space-y-8">
            <PollComponent lang={lang} />
            
            <div className="bg-black dark:bg-[#0d0d0d] p-10 rounded-[2.5rem] text-white relative overflow-hidden group border-2 border-black dark:border-white/80">
               <div className="absolute top-0 right-0 p-8 text-white/5 opacity-20 group-hover:opacity-40 transition-opacity">
                  <UserPlusIcon size={120} />
               </div>
               <h3 className="text-2xl font-black mb-4 leading-tight relative z-10">{dict.ctaJoinTitle}</h3>
               <p className="text-white/80 text-sm mb-8 relative z-10 leading-relaxed">{dict.ctaJoinSub}</p>
               <Link href={`/${lang}/kontakt`} className="inline-flex items-center gap-2 bg-green-600 text-white px-6 py-4 rounded-2xl font-black uppercase tracking-widest text-[10px] hover:bg-green-700 transition relative z-10 border-2 border-green-600 hover:border-green-700">
                  {dict.ctaJoinBtn} <ArrowRight size={16} />
               </Link>
            </div>
          </div>
        </div>
      </section>

      {/* --- 5. FAQ --- */}
      {faqs.length > 0 && (
        <section className="py-20 sm:py-32 px-6 max-w-3xl mx-auto bg-white dark:bg-black">
          <h2 className="text-3xl sm:text-4xl font-bold text-center mb-12 sm:mb-16 flex items-center justify-center gap-3 text-black dark:text-white">
            <HelpCircle className="text-green-600 flex-shrink-0" /> {dict.faqTitle}
          </h2>
          
          <div className="space-y-4">
            {faqs.map((faq) => {
              const isOpen = openFaq === faq.id;
              const question = lang === 'en' && faq.question_en ? faq.question_en : faq.question;
              const answer = lang === 'en' && faq.answer_en ? faq.answer_en : faq.answer;
              return (
                <div key={faq.id} className={`bg-white dark:bg-black border-2 rounded-xl overflow-hidden transition-all duration-300 ${isOpen ? 'border-green-600 dark:border-green-500' : 'border-black dark:border-white'}`}>
                  <button onClick={() => toggleFaq(faq.id)} className="w-full flex justify-between items-center p-5 sm:p-6 text-left font-bold text-black dark:text-white hover:bg-green-50 dark:hover:bg-green-950 transition-colors">
                    <span className="text-base sm:text-lg pr-6">{question}</span>
                    <div className="flex-shrink-0">{isOpen ? <ChevronUp className="text-green-600" /> : <ChevronDown className="text-stone-400 dark:text-stone-500" />}</div>
                  </button>
                  <div className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
                    <div className="overflow-hidden">
                      <div className="p-5 sm:p-6 pt-0 text-stone-600 dark:text-stone-400 leading-relaxed border-t border-black/20 dark:border-white/20 text-sm sm:text-base whitespace-pre-wrap">
                        {answer}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {widgets.testimonials !== false &&
        (testimonialsHtml ? (
          <section className="py-20 px-6 max-w-6xl mx-auto bg-white dark:bg-black">
            <div className="bg-white dark:bg-black border-2 border-black dark:border-white rounded-[3rem] p-10 md:p-16 prose prose-stone max-w-none" dangerouslySetInnerHTML={{ __html: testimonialsHtml }} />
          </section>
        ) : (
          <TestimonialsSlider lang={lang} />
        ))}
      {widgets.instagram !== false && (
        <InstagramFeedGrid url={homeCfg?.instagram?.url} handle={homeCfg?.instagram?.handle} posts={homeCfg?.instagram?.posts} />
      )}

      {/* --- 5.5 PARTNEŘI --- */}
      {widgets.partners !== false && partners.length > 0 && (
        <section className="py-20 bg-white dark:bg-black border-y-2 border-black dark:border-white">
          <div className="max-w-6xl mx-auto px-6">
            <h2 className="text-center text-[10px] font-black uppercase tracking-[0.3em] text-stone-500 dark:text-white/70 mb-12">Spolupracujeme s</h2>
            {(() => {
              const renderPartner = (p: any, key: string) => (
                <a
                  key={key}
                  href={p.link_url || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="partner-card group relative shrink-0"
                >
                  {p.logo_url ? (
                    <div className="relative w-40 h-20 md:w-48 md:h-24">
                      <Image src={p.logo_url} alt={p.name} fill sizes="192px" className="object-contain" />
                    </div>
                  ) : (
                    <span className="font-black text-2xl text-stone-500 dark:text-black group-hover:text-green-600 transition">{p.name}</span>
                  )}
                  {p.link_url && (
                    <ExternalLink
                      size={12}
                      className="absolute top-1 right-1 text-stone-400 opacity-0 group-hover:opacity-100 transition"
                    />
                  )}
                </a>
              );
              return partners.length > 3 ? (
                <div className="partner-marquee-wrap relative overflow-hidden py-4">
                  <div className="pointer-events-none absolute inset-y-0 left-0 w-16 md:w-28 bg-gradient-to-r from-white dark:from-black to-transparent z-10" />
                  <div className="pointer-events-none absolute inset-y-0 right-0 w-16 md:w-28 bg-gradient-to-l from-white dark:from-black to-transparent z-10" />
                  <div className="partner-marquee flex items-center gap-12 md:gap-16 w-max pr-12 md:pr-16">
                    {[...partners, ...partners].map((p, i) => renderPartner(p, `${p.id}-${i}`))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap justify-center items-center gap-10 md:gap-16 py-4">
                  {partners.map((p) => renderPartner(p, String(p.id)))}
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {/* --- 5.6 NEWSLETTER --- */}
      {widgets.newsletter !== false && (
        <section className="py-20 px-6 max-w-4xl mx-auto bg-white dark:bg-black">
          <NewsletterForm lang={lang} />
        </section>
      )}

      {/* --- 6. CTA --- */}
      {widgets.cta !== false && (
      <section className="py-24 sm:py-32 px-6 text-center bg-white dark:bg-black relative overflow-hidden border-t-2 border-black dark:border-white">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-full bg-[radial-gradient(circle_at_center,rgba(22,163,74,0.08)_0%,transparent_70%)] pointer-events-none" />
        <div className="relative z-10 max-w-4xl mx-auto">
          <span className="block text-green-600 dark:text-green-400 font-bold uppercase tracking-widest text-xs sm:text-sm mb-4">
            {(lang === 'en' ? (ctaCfg as any).badge_en : (ctaCfg as any).badge_cs) || dict.ctaBadge}
          </span>
          <h2 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold text-black dark:text-white mb-8 leading-tight tracking-tight">
            {(lang === 'en' ? (ctaCfg as any).title_en : (ctaCfg as any).title_cs) || dict.ctaTitle}
          </h2>
          <p className="text-stone-500 dark:text-stone-400 text-base sm:text-xl mb-12 leading-relaxed max-w-2xl mx-auto px-4 font-light">
            {(lang === 'en' ? (ctaCfg as any).sub_en : (ctaCfg as any).sub_cs) || dict.ctaSub}
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center items-center px-6">
            <Link 
              href={String(((ctaCfg as any).primary_href || '').trim()) ? String((ctaCfg as any).primary_href).trim() : `/${lang}/kontakt`} 
              className="bg-green-600 text-white px-10 py-4 rounded-xl font-bold hover:bg-green-700 transition-all flex items-center justify-center gap-2 group hover:scale-105 active:scale-95 w-full sm:w-auto border-2 border-green-600 hover:border-green-700"
            >
              {(lang === 'en' ? (ctaCfg as any).primary_label_en : (ctaCfg as any).primary_label_cs) || dict.ctaBtnJoin}{' '}
              <ArrowRight className="group-hover:translate-x-1 transition-transform" size={20} />
            </Link>
            <Link 
              href={String(((ctaCfg as any).secondary_href || '').trim()) ? String((ctaCfg as any).secondary_href).trim() : `/${lang}/akce`} 
              className="bg-white dark:bg-black border-2 border-black dark:border-white text-black dark:text-white px-10 py-4 rounded-xl font-bold hover:border-green-600 dark:hover:border-green-400 hover:text-green-600 dark:hover:text-green-400 hover:bg-green-50 dark:hover:bg-green-950 transition-all flex items-center justify-center hover:scale-105 active:scale-95 w-full sm:w-auto"
            >
              {(lang === 'en' ? (ctaCfg as any).secondary_label_en : (ctaCfg as any).secondary_label_cs) || dict.ctaBtnEvents}
            </Link>
          </div>
        </div>
      </section>
      )}
    </div>
  );
}
