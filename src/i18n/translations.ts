import type { SupportedLanguage } from '../types/client.ts';

export const TRANSLATIONS: Record<
  SupportedLanguage,
  {
    navLauncher: string;
    navProfiles: string;
    navModBrowser: string;
    navClientMods: string;
    navHudEditor: string;
    navKeybinds: string;
    navPerformance: string;
    navServer: string;
    navSettings: string;
    launchGame: string;
    launching: string;
    activeProfile: string;
    signIn: string;
    installedMods: string;
    activeModules: string;
    ramAllocation: string;
    renderDistance: string;
  }
> = {
  en: {
    navLauncher: 'Launcher',
    navProfiles: 'Profiles',
    navModBrowser: 'Mod Browser',
    navClientMods: 'Client Mods',
    navHudEditor: 'HUD Editor',
    navKeybinds: 'Keybinds',
    navPerformance: 'Performance',
    navServer: 'Launch Server',
    navSettings: 'Settings',
    launchGame: 'Launch Client',
    launching: 'Preparing Launch...',
    activeProfile: 'Active Profile',
    signIn: 'Sign In',
    installedMods: 'Installed Mods',
    activeModules: 'Active Modules',
    ramAllocation: 'Memory Allocation',
    renderDistance: 'Render Distance',
  },
  es: {
    navLauncher: 'Lanzador',
    navProfiles: 'Perfiles',
    navModBrowser: 'Explorar Mods',
    navClientMods: 'Módulos Cliente',
    navHudEditor: 'Editor HUD',
    navKeybinds: 'Controles',
    navPerformance: 'Rendimiento',
    navServer: 'Lanzar Servidor',
    navSettings: 'Ajustes',
    launchGame: 'Iniciar Cliente',
    launching: 'Preparando...',
    activeProfile: 'Perfil Activo',
    signIn: 'Iniciar Sesión',
    installedMods: 'Mods Instalados',
    activeModules: 'Módulos Activos',
    ramAllocation: 'Memoria Asignada',
    renderDistance: 'Distancia de Render',
  },
  fr: {
    navLauncher: 'Lanceur',
    navProfiles: 'Profils',
    navModBrowser: 'Catalogue Mods',
    navClientMods: 'Modules Client',
    navHudEditor: 'Éditeur HUD',
    navKeybinds: 'Raccourcis',
    navPerformance: 'Performance',
    navServer: 'Lancer Serveur',
    navSettings: 'Paramètres',
    launchGame: 'Lancer le Client',
    launching: 'Préparation...',
    activeProfile: 'Profil Actif',
    signIn: 'Connexion',
    installedMods: 'Mods Installés',
    activeModules: 'Modules Actifs',
    ramAllocation: 'Allocation RAM',
    renderDistance: 'Distance d’affichage',
  },
  de: {
    navLauncher: 'Launcher',
    navProfiles: 'Profile',
    navModBrowser: 'Mod-Browser',
    navClientMods: 'Client-Module',
    navHudEditor: 'HUD-Editor',
    navKeybinds: 'Tastenbelegung',
    navPerformance: 'Leistung',
    navServer: 'Server Starten',
    navSettings: 'Einstellungen',
    launchGame: 'Client Starten',
    launching: 'Startet...',
    activeProfile: 'Aktives Profil',
    signIn: 'Anmelden',
    installedMods: 'Installierte Mods',
    activeModules: 'Aktive Module',
    ramAllocation: 'RAM-Zuweisung',
    renderDistance: 'Sichtweite',
  },
  ja: {
    navLauncher: 'ランチャー',
    navProfiles: 'プロファイル',
    navModBrowser: 'Mod検索',
    navClientMods: 'クライアントMod',
    navHudEditor: 'HUDエディタ',
    navKeybinds: 'キー設定',
    navPerformance: 'パフォーマンス',
    navServer: 'サーバー起動',
    navSettings: '設定',
    launchGame: 'クライアント起動',
    launching: '起動準備中...',
    activeProfile: '選択中のプロファイル',
    signIn: 'サインイン',
    installedMods: '導入済みMod',
    activeModules: '有効モジュール',
    ramAllocation: 'メモリ割り当て',
    renderDistance: '描画距離',
  },
};
