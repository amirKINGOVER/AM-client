import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  FolderGit2,
  Gamepad2,
  GitBranch,
  GitFork,
  Languages,
  Layers,
  MonitorDown,
  Package,
  RefreshCw,
  Star,
} from 'lucide-react';
import { clientApi } from '../api/clientApi.ts';
import { APP_VERSION } from '../utils/version.ts';
import type { GitHubRepoInfo, MinecraftVersion } from '../types/client.ts';
import heroBackdropImg from '../assets/images/am_client_hero_backdrop_1796711611791.jpg';
import cavernBannerImg from '../assets/images/am_client_cavern_banner_1796711612709.jpg';
import emblemImg from '../assets/images/am_client_emblem_1796711610331.jpg';

interface WebsitePageProps {
  onOpenLauncher: () => void;
}

const GITHUB_URL = 'https://github.com/amirKINGOVER/AM-client';
const GITHUB_CLONE_URL = 'https://github.com/amirKINGOVER/AM-client.git';
const GITHUB_ZIP_URL = 'https://github.com/amirKINGOVER/AM-client/archive/refs/heads/main.zip';
const GITHUB_RELEASES_URL = 'https://github.com/amirKINGOVER/AM-client/releases';

const FALLBACK_VERSIONS: MinecraftVersion[] = [
  { id: '26.4', type: 'release', url: '', releaseTime: '2026-12-08T09:55:40Z', sha1: '' },
  { id: '26.3', type: 'release', url: '', releaseTime: '2026-10-15T00:00:00Z', sha1: '' },
  { id: '1.21.4', type: 'release', url: '', releaseTime: '2024-12-03T00:00:00Z', sha1: '' },
  { id: '1.21.1', type: 'release', url: '', releaseTime: '2024-08-08T00:00:00Z', sha1: '' },
  { id: '1.20.4', type: 'release', url: '', releaseTime: '2023-12-07T00:00:00Z', sha1: '' },
  { id: '1.19.4', type: 'release', url: '', releaseTime: '2023-03-14T00:00:00Z', sha1: '' },
];

const COPY = {
  en: {
    navFeatures: 'Features',
    navGuide: 'Instructions',
    navDownload: 'Download',
    navOpenSource: 'Open Source',
    openLauncher: 'Open Web Launcher',
    viewReleasesNav: 'GitHub Releases',
    heroKicker: `v${APP_VERSION} · Minecraft Java 1.19.4 – 26.4 · Windows & Linux · Open Source`,
    heroTitle: 'Direct Minecraft Java Launcher, Built for Speed and Control',
    heroDesc:
      `AM CLIENT 2.0 (v${APP_VERSION}) launches Minecraft Java Edition & local servers directly on Windows and Linux—with Launch Server (localhost, playit.gg & PlayHosting), Sandboxing Beta mod screening, Modpack Gear settings, and in-app auto-updates.`,
    downloadExeCta: 'Download Windows .exe',
    downloadBuilderCta: 'Download .EXE Builder (.zip)',
    viewGithubCta: 'View on GitHub',
    langSwitch: 'العربية',
    capHeading: 'Engineered Architecture',
    capSub: 'Core systems built for fast execution, local servers, mod safety, and cross-platform play.',
    caps: [
      {
        title: '01. Launch Server (Localhost & External)',
        body: 'Start a Fabric or Vanilla server right on localhost with live console logs, or export a ready-to-upload server pack for playit.gg, PlayHosting, and Aternos.',
      },
      {
        title: '02. Modpack Gear Settings & Sandboxing Beta',
        body: 'Configure every modpack from a dedicated gear modal—and enable Sandboxing Beta to automatically scan and quarantine suspicious .jar mods with false-positive trust overrides.',
      },
      {
        title: '03. Modrinth, CurseForge & Custom .JAR',
        body: 'Switch seamlessly between Modrinth and CurseForge, upload custom .jar mods, and preserve your options.txt, resource packs, and keybinds across updates.',
      },
      {
        title: '04. Windows & Linux Desktop Releases',
        body: 'Available natively for Windows (.exe Setup & Portable) and Linux (.AppImage & .deb) with organized settings and Discord-style Windows in-app updates.',
      },
    ],
    guideHeading: 'Setup & Usage Instructions',
    guideSub: 'Get playing in under two minutes on Windows 10/11 (x64).',
    guideSteps: [
      {
        step: 'Step 01',
        title: 'Download & Run Installer',
        body: 'Download AM-CLIENT-2.0-Setup.exe (recommended) or the Portable .exe. If Windows SmartScreen asks, click "More info" then "Run anyway".',
      },
      {
        step: 'Step 02',
        title: 'Add Your Account',
        body: 'Click the Account button at the bottom-left and sign in with Official Microsoft (Xbox Live), Offline username, or Modrinth. You can save multiple accounts and switch anytime.',
      },
      {
        step: 'Step 03',
        title: 'Pick Version or Modpack & Play',
        body: 'Choose a profile or install a Modrinth modpack (.mrpack / .zip), then click Launch Client. Required Java & Fabric runtimes provision automatically while keeping your in-game settings and resource packs.',
      },
      {
        step: 'Step 04',
        title: 'Automatic In-App Updates',
        body: 'Enable Auto-update in Settings or click Update Now when a new release banner appears—AM CLIENT downloads, installs, and restarts itself automatically without opening a browser.',
      },
    ],
    bentoCardEyebrow: 'Mods · Modpacks · Desktop Installer',
    bentoCardTitle: 'Modpack & Optimization Suite',
    bentoCardBody:
      'Install Fabric modpacks or upload custom .mrpack / .zip archives straight into ready-to-run Desktop Installer bundles.',
    dlHeading: 'Download for Windows (.exe)',
    dlSub:
      'Install the standalone desktop client on Windows 10/11 (x64) or clone and compile directly from the open-source repository.',
    dlAvailableTitle: 'Windows Executable & Releases',
    dlNoReleaseNote:
      'No compiled .exe is uploaded to GitHub Releases yet. Use the automated GitHub Actions release workflow included in the repo or download the one-click Windows .EXE Builder package below.',
    dlLatestTag: 'Release',
    dlDirectBtn: 'Download .exe Installer',
    dlReleasesBtn: 'Open GitHub Releases',
    dlBuilderBtn: 'Download Windows .EXE Builder (.zip)',
    dlNetlifyBtn: 'Download Static Site for Netlify (.zip)',
    dlDownloadingNetlify: 'Building & Downloading Netlify .zip...',
    dlDownloadingBuilder: 'Packaging Builder .zip...',
    dlBuilderHint: 'For Windows .exe: extract and run Build-Windows-EXE.bat. For Netlify: drop AM-CLIENT-2.0-Netlify-Site.zip onto app.netlify.com/drop.',
    verHeading: 'Live Supported Releases',
    verSub: 'Synced directly from Mojang Version Manifest v2.',
    ghHeading: 'Open Source on GitHub',
    ghSub:
      'Explore the full launcher source code, Electron desktop wrapper, direct Java launcher engine, and automated Windows release workflow.',
    ghStars: 'Stars',
    ghForks: 'Forks',
    ghBranch: 'Branch',
    ghLicense: 'License',
    ghCloneLabel: 'Clone Repository',
    ghCopy: 'Copy',
    ghCopied: 'Copied',
    ghOpenRepo: 'Open GitHub Repository',
    ghOpenReleases: 'Releases & .exe Builds',
    footerNote: 'Open-source Minecraft Java Edition launcher & Fabric suite.',
  },
  ar: {
    navFeatures: 'المميزات',
    navGuide: 'التعليمات',
    navDownload: 'التحميل',
    navOpenSource: 'مفتوح المصدر',
    openLauncher: 'فتح اللانشر بالمتصفح',
    viewReleasesNav: 'إصدارات GitHub',
    heroKicker: `الإصدار ${APP_VERSION} · ماينكرافت جافا 1.19.4 – 26.4 · ويندوز ولينكس · مفتوح المصدر`,
    heroTitle: 'لانشر ماينكرافت جافا مباشر، مصمم للسرعة والتحكم الكامل',
    heroDesc:
      `يشغّل AM CLIENT 2.0 (v${APP_VERSION}) اللعبة والسيرفرات المحلية مباشرةً على ويندوز ولينكس—مع ميزة Launch Server (localhost و playit.gg و PlayHosting)، و Sandboxing Beta لفحص المودات، وإعدادات المودباك الكاملة.`,
    downloadExeCta: 'تحميل ملف Windows .exe',
    downloadBuilderCta: 'تحميل حزمة بناء .EXE (.zip)',
    viewGithubCta: 'مشاهدة المشروع على GitHub',
    langSwitch: 'English',
    capHeading: 'البنية الهندسية للانشر',
    capSub: 'أنظمة متكاملة للتشغيل السريع، استضافة السيرفرات، حماية المودات، ودعم ويندوز ولينكس.',
    caps: [
      {
        title: '01. Launch Server (محلي وخارجي)',
        body: 'شغّل سيرفر Fabric أو Vanilla مباشرة على localhost مع كونسول مباشر، أو صدّر حزمة سيرفر جاهزة لـ playit.gg و PlayHosting و Aternos.',
      },
      {
        title: '02. إعدادات المودباك و Sandboxing Beta',
        body: 'زر ترس مخصص لكل مودباك يجمع جميع إعداداته—مع وضع Sandboxing Beta لحظر المودات المشبوهة تلقائياً وإمكانية استثناء المودات الموثوقة.',
      },
      {
        title: '03. Modrinth و CurseForge ورفع .JAR',
        body: 'تبديل فوري بين Modrinth و CurseForge ورفع ملفات .jar يدوياً مع الحفاظ الكامل على إعدادات اللعبة والريسورس باك.',
      },
      {
        title: '04. نسختان لويندوز ولينكس',
        body: 'متوفر بنسخة Windows (.exe) ونسخة Linux (.AppImage و .deb) مع إعدادات منظمة بأقسام وتحديث تلقائي داخل التطبيق.',
      },
    ],
    guideHeading: 'تعليمات التثبيت والاستخدام',
    guideSub: 'ابدأ اللعب خلال دقيقتين على ويندوز 10 و11 (x64).',
    guideSteps: [
      {
        step: 'الخطوة 01',
        title: 'تحميل وتشغيل المثبت',
        body: 'حمّل ملف Setup.exe (موصى به) أو Portable.exe. إذا ظهرت رسالة حماية ويندوز SmartScreen اضغط "More info / مزيد من المعلومات" ثم "Run anyway / التشغيل على أي حال".',
      },
      {
        step: 'الخطوة 02',
        title: 'تسجيل الدخول بالحساب',
        body: 'اضغط على خانة الحساب أسفل اليسار وسجّل بحساب Microsoft الأصلي أو اسم Offline أو Modrinth، ويمكنك حفظ عدة حسابات والتبديل بينها في أي وقت.',
      },
      {
        step: 'الخطوة 03',
        title: 'اختر الإصدار أو المودباك واضغط Play',
        body: 'حدد البروفايل أو حمّل حزمة Modpack من Modrinth أو ملفك الخاص (.mrpack / .zip) ثم اضغط Launch Client. سيتثبت Java وFabric تلقائياً وتُحفظ إعداداتك دائماً.',
      },
      {
        step: 'الخطوة 04',
        title: 'التحديث التلقائي داخل التطبيق',
        body: 'فعّل التحديث التلقائي من الإعدادات أو اضغط Update Now عند ظهور إشعار التحديث، وسيُحمَّل التحديث ويُثبَّت ويعيد اللانشر تشغيل نفسه دون أي تحميل يدوي.',
      },
    ],
    bentoCardEyebrow: 'مودات · Modpacks · مثبّت سطح المكتب',
    bentoCardTitle: 'منظومة Modpack والأداء العالي',
    bentoCardBody:
      'تثبيت حزم Fabric مباشرة من Modrinth أو رفع ملفات .mrpack / .zip من جهازك وتصديرها في حزمة التثبيت بضغطة واحدة.',
    dlHeading: 'تحميل اللانشر لنظام ويندوز (.exe)',
    dlSub:
      'ثبّت تطبيق سطح المكتب على ويندوز 10/11 (x64) أو استعرض الكود وقم ببناء ملف .exe بنفسك من GitHub.',
    dlAvailableTitle: 'ملف التشغيل .exe والإصدارات',
    dlNoReleaseNote:
      'لا يوجد ملف .exe مرفوع على GitHub Releases حالياً. يمكنك تشغيل GitHub Actions المرفق في المستودع لإصدار ملف .exe تلقائياً، أو تحميل حزمة البناء السريع لويندوز بالأسفل.',
    dlLatestTag: 'الإصدار',
    dlDirectBtn: 'تحميل المثبت .exe',
    dlReleasesBtn: 'صفحة إصدارات GitHub',
    dlBuilderBtn: 'تحميل حزمة بناء Windows .EXE (.zip)',
    dlNetlifyBtn: 'تحميل نسخة الموقع للاستضافة على Netlify (.zip)',
    dlDownloadingNetlify: 'جاري تجهيز وتحميل ملف Netlify .zip...',
    dlDownloadingBuilder: 'جاري تجهيز حزمة البناء .zip...',
    dlBuilderHint: 'لبناء .exe على ويندوز: فك الضغط وشغّل Build-Windows-EXE.bat. للاستضافة على Netlify: ارفع ملف AM-CLIENT-2.0-Netlify-Site.zip مباشرة في app.netlify.com/drop.',
    verHeading: 'الإصدارات المدعومة مباشرةً',
    verSub: 'محدّثة مباشرة من خوادم Mojang الرسمية.',
    ghHeading: 'مشروع مفتوح المصدر على GitHub',
    ghSub:
      'استعرض الكود المصدري الكامل للانشر وتطبيق Electron ومحرك التشغيل المباشر ومسار البناء التلقائي لملف .exe.',
    ghStars: 'النجوم',
    ghForks: 'التفريعات',
    ghBranch: 'الفرع',
    ghLicense: 'الرخصة',
    ghCloneLabel: 'نسخ رابط المستودع',
    ghCopy: 'نسخ',
    ghCopied: 'تم النسخ',
    ghOpenRepo: 'الانتقال إلى GitHub',
    ghOpenReleases: 'الإصدارات وملفات .exe',
    footerNote: 'لانشر Minecraft Java Edition مفتوح المصدر.',
  },
} as const;

async function fetchGitHubPublicFallback(): Promise<GitHubRepoInfo> {
  const info: GitHubRepoInfo = {
    repoUrl: GITHUB_URL,
    cloneUrl: GITHUB_CLONE_URL,
    releasesUrl: GITHUB_RELEASES_URL,
    stars: 0,
    forks: 0,
    openIssues: 0,
    defaultBranch: 'main',
    license: 'Open Source',
    latestReleaseTag: null,
    exeAssets: [],
    linuxAssets: [],
    localExeAvailable: false,
    localExeName: null,
  };

  try {
    const [repoRes, relRes] = await Promise.all([
      fetch('https://api.github.com/repos/amirKINGOVER/AM-client'),
      fetch('https://api.github.com/repos/amirKINGOVER/AM-client/releases'),
    ]);

    if (repoRes.ok) {
      const repoJson = (await repoRes.json()) as {
        stargazers_count?: number;
        forks_count?: number;
        open_issues_count?: number;
        default_branch?: string;
        license?: { spdx_id?: string } | null;
      };
      info.stars = repoJson.stargazers_count ?? 0;
      info.forks = repoJson.forks_count ?? 0;
      info.openIssues = repoJson.open_issues_count ?? 0;
      info.defaultBranch = repoJson.default_branch || 'main';
      if (repoJson.license?.spdx_id && repoJson.license.spdx_id !== 'NOASSERTION') {
        info.license = repoJson.license.spdx_id;
      }
    }

    if (relRes.ok) {
      const releases = (await relRes.json()) as Array<{
        tag_name: string;
        assets?: Array<{
          name: string;
          size: number;
          browser_download_url: string;
          download_count: number;
        }>;
      }>;
      for (const rel of releases) {
        const exes = (rel.assets || []).filter((a) =>
          a.name.toLowerCase().endsWith('.exe')
        );
        if (exes.length > 0) {
          info.latestReleaseTag = rel.tag_name;
          info.exeAssets = exes.map((a) => ({
            name: a.name,
            size: a.size,
            downloadUrl: a.browser_download_url,
            downloads: a.download_count || 0,
          }));
          break;
        }
      }
    }
  } catch {
    // ignore public rate limit errors
  }

  return info;
}

export const WebsitePage: React.FC<WebsitePageProps> = ({ onOpenLauncher }) => {
  const [lang, setLang] = useState<'en' | 'ar'>('en');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [cavernImgFailed, setCavernImgFailed] = useState(false);
  const [hasLocalBackend, setHasLocalBackend] = useState(false);
  const [githubInfo, setGithubInfo] = useState<GitHubRepoInfo | null>(null);
  const [mcVersions, setMcVersions] = useState<MinecraftVersion[]>(FALLBACK_VERSIONS);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [copiedClone, setCopiedClone] = useState(false);
  const [downloadingKind, setDownloadingKind] = useState<'netlify' | 'builder' | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const t = COPY[lang];
  const isRtl = lang === 'ar';

  const loadSiteData = async (refresh = false) => {
    setLoadingVersions(true);
    try {
      let backendLive = false;
      try {
        const [gh, versions] = await Promise.all([
          clientApi.getGitHubInfo(refresh),
          clientApi.getMinecraftVersions(false, refresh),
        ]);
        backendLive = true;
        setHasLocalBackend(true);
        setGithubInfo(gh);
        if (Array.isArray(versions) && versions.length > 0) {
          setMcVersions(versions.slice(0, 8));
        }
      } catch {
        backendLive = false;
        setHasLocalBackend(false);
      }

      if (!backendLive) {
        const [gh, mojangRes] = await Promise.all([
          fetchGitHubPublicFallback(),
          fetch('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json').catch(() => null),
        ]);
        setGithubInfo(gh);
        if (mojangRes && mojangRes.ok) {
          try {
            const manifest = (await mojangRes.json()) as {
              versions?: MinecraftVersion[];
            };
            const releases = (manifest.versions || []).filter(
              (v) => v.type === 'release'
            );
            if (releases.length > 0) {
              setMcVersions(releases.slice(0, 8));
            }
          } catch {
            // keep fallback releases
          }
        }
      }
    } finally {
      setLoadingVersions(false);
    }
  };

  useEffect(() => {
    loadSiteData(false);
  }, []);

  const handleCopyClone = async () => {
    try {
      await navigator.clipboard.writeText(`git clone ${GITHUB_CLONE_URL}`);
      setCopiedClone(true);
      window.setTimeout(() => setCopiedClone(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleDownloadZip = async (
    url: string,
    filename: string,
    kind: 'netlify' | 'builder'
  ) => {
    setDownloadError(null);
    setDownloadingKind(kind);
    try {
      const res = await fetch(url);
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(text || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Download failed');
    } finally {
      setDownloadingKind(null);
    }
  };

  const primaryExeAsset = githubInfo?.exeAssets?.[0] || null;
  const hasDirectExe = Boolean(primaryExeAsset || githubInfo?.localExeAvailable);
  const directExeHref = primaryExeAsset
    ? primaryExeAsset.downloadUrl
    : hasLocalBackend
      ? clientApi.getExeDownloadUrl()
      : GITHUB_RELEASES_URL;
  const builderHref = hasLocalBackend
    ? clientApi.getWindowsBuilderUrl()
    : GITHUB_ZIP_URL;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#080A0F] text-[#F1F5F9]">
      {/* Strict 3-Zone Top Bar */}
      <header className="h-16 border-b border-white/8 bg-[#080A0F]/90 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-[1200px] mx-auto h-full px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <a
            href="#top"
            className="font-display font-bold text-lg tracking-tight text-white whitespace-nowrap shrink-0"
          >
            AM CLIENT
          </a>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
            <a
              href="#features"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              {t.navFeatures}
            </a>
            <a
              href="#guide"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              {t.navGuide}
            </a>
            <a
              href="#download"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              {t.navDownload}
            </a>
            <a
              href="#open-source"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              {t.navOpenSource}
            </a>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center gap-3 shrink-0">
            {hasLocalBackend ? (
              <button
                onClick={onOpenLauncher}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-violet-600 hover:bg-violet-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t.openLauncher}
              </button>
            ) : (
              <a
                href={directExeHref}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-cyan-600 hover:bg-cyan-500 transition-colors whitespace-nowrap shrink-0"
              >
                {t.downloadExeCta}
              </a>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="max-w-[1200px] mx-auto px-6 py-10 sm:py-14 space-y-20">
        {/* Hero Section */}
        <section className="relative rounded-xl overflow-hidden border border-white/10 bg-[#0E1119] min-h-[460px] flex flex-col justify-end">
          {!heroImgFailed ? (
            <img
              src={heroBackdropImg}
              alt="AM CLIENT 2.0 Minecraft Java Client Landscape"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover opacity-55"
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-[#131826] via-[#0E1119] to-[#080A0F]" />
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-[#080A0F] via-[#080A0F]/70 to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#080A0F]/95 via-[#080A0F]/55 to-transparent" />

          <div className="relative z-10 p-8 sm:p-12 space-y-6 max-w-3xl">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-xs font-medium text-cyan-300">
                {t.heroKicker}
              </p>
              <button
                onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Languages className="w-3.5 h-3.5 text-cyan-400" />
                {t.langSwitch}
              </button>
            </div>

            <div className="flex items-start sm:items-center gap-4">
              <img
                src={emblemImg}
                alt="AM CLIENT 2.0 App Icon"
                referrerPolicy="no-referrer"
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-xl object-cover border border-white/15 shrink-0 hidden sm:block"
              />
              <h1
                className="font-display font-bold tracking-tight text-white leading-[1.1] [text-wrap:balance]"
                style={{ fontSize: 'clamp(2.25rem, 4vw, 3.5rem)' }}
              >
                {t.heroTitle}
              </h1>
            </div>

            <p className="text-base text-slate-300 leading-relaxed max-w-2xl">
              {t.heroDesc}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href={hasDirectExe ? directExeHref : builderHref}
                target={primaryExeAsset || !hasLocalBackend ? '_blank' : undefined}
                rel={primaryExeAsset || !hasLocalBackend ? 'noreferrer' : undefined}
                className="inline-flex items-center gap-2.5 px-6 py-3 rounded-lg text-sm font-semibold text-white bg-cyan-600 hover:bg-cyan-500 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                {hasDirectExe ? t.downloadExeCta : t.downloadBuilderCta}
              </a>

              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-medium text-slate-200 bg-[#141926]/90 hover:bg-[#1C2233] border border-white/15 transition-colors whitespace-nowrap shrink-0"
              >
                <FolderGit2 className="w-4 h-4 text-violet-400" />
                {t.viewGithubCta}
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </a>

              {hasLocalBackend && (
                <button
                  onClick={onOpenLauncher}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Gamepad2 className="w-4 h-4 text-cyan-400" />
                  {t.openLauncher}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Core Capabilities Bento Grid */}
        <section id="features" className="space-y-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold text-white [text-wrap:balance]">
              {t.capHeading}
            </h2>
            <p className="text-sm sm:text-base text-slate-400">{t.capSub}</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {t.caps.map((cap) => (
                <article
                  key={cap.title}
                  className="p-6 rounded-xl bg-[#0E1119] border border-white/8 space-y-2.5"
                >
                  <h3 className="text-base font-semibold text-white">
                    {cap.title}
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    {cap.body}
                  </p>
                </article>
              ))}
            </div>

            <div className="rounded-xl overflow-hidden border border-white/8 bg-[#0E1119] flex flex-col justify-end relative min-h-[280px]">
              {!cavernImgFailed ? (
                <img
                  src={cavernBannerImg}
                  alt="Minecraft Cavern Lighting and Shaders"
                  referrerPolicy="no-referrer"
                  onError={() => setCavernImgFailed(true)}
                  className="absolute inset-0 w-full h-full object-cover opacity-70 lg:h-full"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-violet-950/60 via-[#0E1119] to-cyan-950/40" />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#080A0F] via-[#080A0F]/45 to-transparent" />
              <div className="relative z-10 p-6 space-y-1.5">
                <div className="text-xs font-mono text-cyan-300">
                  {t.bentoCardEyebrow}
                </div>
                <div className="text-lg font-semibold text-white">
                  {t.bentoCardTitle}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {t.bentoCardBody}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Download Windows .EXE & Supported Versions */}
        <section
          id="download"
          className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch"
        >
          {/* Left: Windows .EXE Download */}
          <div className="p-7 rounded-xl bg-[#0E1119] border border-white/10 flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-xl font-bold text-white">{t.dlHeading}</h2>
                <MonitorDown className="w-5 h-5 text-cyan-400 shrink-0" />
              </div>
              <p className="text-sm text-slate-400 leading-relaxed">{t.dlSub}</p>

              <div className="p-4 rounded-lg bg-[#090C12] border border-white/8 space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="font-medium text-slate-200">
                    {t.dlAvailableTitle}
                  </span>
                  {githubInfo?.latestReleaseTag && (
                    <span className="font-mono text-cyan-300 tabular-nums">
                      {t.dlLatestTag}: {githubInfo.latestReleaseTag}
                    </span>
                  )}
                </div>

                {githubInfo?.exeAssets && githubInfo.exeAssets.length > 0 ? (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-slate-400">
                      Windows (x64)
                    </div>
                    {githubInfo.exeAssets.map((asset) => (
                      <a
                        key={asset.name}
                        href={asset.downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-cyan-600/15 hover:bg-cyan-600/25 border border-cyan-500/30 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate font-mono">
                            {asset.name}
                          </div>
                          <div className="text-xs text-slate-400 font-mono tabular-nums">
                            {(asset.size / (1024 * 1024)).toFixed(1)} MB ·{' '}
                            {asset.downloads.toLocaleString()} downloads
                          </div>
                        </div>
                        <Download className="w-4 h-4 text-cyan-300 shrink-0" />
                      </a>
                    ))}
                  </div>
                ) : githubInfo?.localExeAvailable ? (
                  <a
                    href={clientApi.getExeDownloadUrl()}
                    className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white transition-colors"
                  >
                    <span className="text-sm font-semibold font-mono truncate">
                      {githubInfo.localExeName || t.dlDirectBtn}
                    </span>
                    <Download className="w-4 h-4 shrink-0" />
                  </a>
                ) : (
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {t.dlNoReleaseNote}
                  </p>
                )}

                {githubInfo?.linuxAssets && githubInfo.linuxAssets.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-white/8">
                    <div className="text-[11px] font-semibold text-slate-400">
                      Linux (x64 — AppImage &amp; .deb)
                    </div>
                    {githubInfo.linuxAssets.map((asset) => (
                      <a
                        key={asset.name}
                        href={asset.downloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-emerald-600/12 hover:bg-emerald-600/20 border border-emerald-500/30 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate font-mono">
                            {asset.name}
                          </div>
                          <div className="text-xs text-slate-400 font-mono tabular-nums">
                            {(asset.size / (1024 * 1024)).toFixed(1)} MB ·{' '}
                            {asset.downloads.toLocaleString()} downloads
                          </div>
                        </div>
                        <Download className="w-4 h-4 text-emerald-300 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-white/8">
              <div className="flex flex-wrap gap-3">
                {hasLocalBackend ? (
                  <button
                    type="button"
                    disabled={downloadingKind !== null}
                    onClick={() =>
                      handleDownloadZip(
                        clientApi.getWindowsBuilderUrl(),
                        'AM-CLIENT-2.0-Windows-EXE-Builder.zip',
                        'builder'
                      )
                    }
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold text-white bg-cyan-600 hover:bg-cyan-500 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {downloadingKind === 'builder' ? t.dlDownloadingBuilder : t.dlBuilderBtn}
                  </button>
                ) : (
                  <a
                    href={builderHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold text-white bg-cyan-600 hover:bg-cyan-500 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {t.dlBuilderBtn}
                  </a>
                )}
                <a
                  href={GITHUB_RELEASES_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium text-slate-200 bg-[#141926] hover:bg-[#1C2233] border border-white/10 transition-colors whitespace-nowrap shrink-0"
                >
                  <Package className="w-3.5 h-3.5 text-violet-400" />
                  {t.dlReleasesBtn}
                  <ExternalLink className="w-3 h-3 text-slate-400" />
                </a>
                {hasLocalBackend && (
                  <button
                    type="button"
                    disabled={downloadingKind !== null}
                    onClick={() =>
                      handleDownloadZip(
                        clientApi.getNetlifyBundleUrl(),
                        'AM-CLIENT-2.0-Netlify-Site.zip',
                        'netlify'
                      )
                    }
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium text-cyan-200 bg-[#141926] hover:bg-[#1C2233] disabled:opacity-60 border border-cyan-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-cyan-400" />
                    {downloadingKind === 'netlify' ? t.dlDownloadingNetlify : t.dlNetlifyBtn}
                  </button>
                )}
              </div>
              {downloadError && (
                <p className="text-xs text-rose-400">{downloadError}</p>
              )}
              <p className="text-xs text-slate-500">{t.dlBuilderHint}</p>
            </div>
          </div>

          {/* Right: Live Supported Minecraft Releases */}
          <div
            id="versions"
            className="p-7 rounded-xl bg-[#0E1119] border border-white/10 flex flex-col justify-between space-y-5"
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-white">{t.verHeading}</h2>
                  <p className="text-xs text-slate-400 mt-1">{t.verSub}</p>
                </div>
                {hasLocalBackend && (
                  <button
                    onClick={() => loadSiteData(true)}
                    disabled={loadingVersions}
                    aria-label="Refresh Minecraft versions"
                    className="p-2 rounded-lg text-slate-400 hover:text-white bg-[#141926] border border-white/8 transition-colors cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${loadingVersions ? 'animate-spin' : ''}`}
                    />
                  </button>
                )}
              </div>

              <div className="divide-y divide-white/6 rounded-lg border border-white/8 bg-[#090C12]">
                {mcVersions.map((v, idx) => {
                  const majorNum = parseInt(v.id.split('.')[0] || '1', 10);
                  const javaTag = majorNum >= 26 ? 'Java 25' : 'Java 21';
                  return (
                    <div
                      key={v.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-4 text-xs"
                    >
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-semibold text-white tabular-nums">
                          Minecraft {v.id}
                        </span>
                        {idx === 0 && (
                          <span className="text-cyan-300 font-medium">Latest</span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-slate-400 font-mono tabular-nums">
                        <span>{javaTag}</span>
                        <span aria-hidden="true">·</span>
                        <span>Fabric</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-white/8">
              <span>Auto-provisions required Mojang Java runtime on launch</span>
              <Layers className="w-4 h-4 text-violet-400 shrink-0" />
            </div>
          </div>
        </section>

        {/* Step-by-Step Setup & Usage Instructions */}
        <section id="guide" className="space-y-6">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold text-white [text-wrap:balance]">
              {t.guideHeading}
            </h2>
            <p className="text-sm sm:text-base text-slate-400">{t.guideSub}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {t.guideSteps.map((item) => (
              <article
                key={item.step}
                className="p-6 rounded-xl bg-[#0E1119] border border-white/8 space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <span className="text-xs font-mono font-semibold text-cyan-400">
                    {item.step}
                  </span>
                  <h3 className="text-base font-semibold text-white">
                    {item.title}
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    {item.body}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Open Source GitHub Section */}
        <section
          id="open-source"
          className="p-8 sm:p-10 rounded-xl bg-[#0E1119] border border-white/10 space-y-6"
        >
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="text-xs font-mono text-violet-300">
                amirKINGOVER / AM-client
              </div>
              <h2 className="text-2xl font-bold text-white">{t.ghHeading}</h2>
              <p className="text-sm text-slate-400 leading-relaxed">{t.ghSub}</p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold text-white bg-violet-600 hover:bg-violet-500 transition-colors whitespace-nowrap shrink-0"
              >
                <FolderGit2 className="w-4 h-4" />
                {t.ghOpenRepo}
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href={GITHUB_RELEASES_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium text-slate-200 bg-[#141926] hover:bg-[#1C2233] border border-white/10 transition-colors whitespace-nowrap shrink-0"
              >
                {t.ghOpenReleases}
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </a>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-2">
            <div className="p-4 rounded-lg bg-[#090C12] border border-white/6 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>{t.ghStars}</span>
                <Star className="w-3.5 h-3.5 text-amber-400" />
              </div>
              <div className="text-xl font-semibold font-mono text-white tabular-nums">
                {githubInfo?.stars ?? 0}
              </div>
            </div>

            <div className="p-4 rounded-lg bg-[#090C12] border border-white/6 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>{t.ghForks}</span>
                <GitFork className="w-3.5 h-3.5 text-cyan-400" />
              </div>
              <div className="text-xl font-semibold font-mono text-white tabular-nums">
                {githubInfo?.forks ?? 0}
              </div>
            </div>

            <div className="p-4 rounded-lg bg-[#090C12] border border-white/6 space-y-1">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>{t.ghBranch}</span>
                <GitBranch className="w-3.5 h-3.5 text-violet-400" />
              </div>
              <div className="text-xl font-semibold font-mono text-white">
                {githubInfo?.defaultBranch || 'main'}
              </div>
            </div>

            <div className="p-4 rounded-lg bg-[#090C12] border border-white/6 space-y-1">
              <div className="text-xs text-slate-400">{t.ghLicense}</div>
              <div className="text-xl font-semibold font-mono text-white">
                {githubInfo?.license || 'Open Source'}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs text-slate-400">{t.ghCloneLabel}</div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <code
                dir="ltr"
                className="flex-1 px-4 py-2.5 rounded-lg bg-[#07090D] border border-white/8 text-xs font-mono text-cyan-200 overflow-x-auto"
              >
                git clone {GITHUB_CLONE_URL}
              </code>
              <button
                onClick={handleCopyClone}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium text-slate-200 bg-[#141926] hover:bg-[#1C2233] border border-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedClone ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    {t.ghCopied}
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                    {t.ghCopy}
                  </>
                )}
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-white/8 mt-12">
        <div className="max-w-[1200px] mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span className="font-display font-bold text-slate-300">AM CLIENT</span>
            <span aria-hidden="true">·</span>
            <span>{t.footerNote}</span>
          </div>
          <div className="flex items-center gap-6">
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="hover:text-slate-300 transition-colors"
            >
              GitHub
            </a>
            <a
              href={GITHUB_RELEASES_URL}
              target="_blank"
              rel="noreferrer"
              className="hover:text-slate-300 transition-colors"
            >
              Releases
            </a>
            {hasLocalBackend && (
              <button
                onClick={onOpenLauncher}
                className="hover:text-slate-300 transition-colors cursor-pointer"
              >
                {t.openLauncher}
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
};
