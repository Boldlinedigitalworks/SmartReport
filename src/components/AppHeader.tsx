import React from 'react';
import {
  Bell,
  LogOut,
  Menu,
  RefreshCw,
  ShieldCheck,
  UserCircle2,
} from 'lucide-react';
import { isSafeDataImageUrl } from '../utils/security';
import { formatPersonName } from '../utils/formatting';

interface AppHeaderProps {
  brandLogoUrl?: string;
  brandTitle: string;
  brandSubtitle?: string;
  currentModuleTitle: string;
  displayName: string;
  roleLabel: string;
  unreadCount?: number;
  showNotifications?: boolean;
  onOpenMobileMenu?: () => void;
  onNotificationsClick?: () => void;
  onProfileClick?: () => void;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  onSignOut: () => void;
  rightExtra?: React.ReactNode;
  badgeText?: string;
  badgeTone?: 'amber' | 'emerald' | 'slate';
}

export function AppHeader({
  brandLogoUrl,
  brandTitle,
  brandSubtitle,
  currentModuleTitle,
  displayName,
  roleLabel,
  unreadCount = 0,
  showNotifications = true,
  onOpenMobileMenu,
  onNotificationsClick,
  onProfileClick,
  onRefresh,
  isRefreshing = false,
  onSignOut,
  rightExtra,
  badgeText,
  badgeTone = 'slate',
}: AppHeaderProps) {
  const safeName = formatPersonName(displayName) || displayName;
  const badgeClasses =
    badgeTone === 'amber'
      ? 'bg-amber-100 text-amber-900 border-amber-300'
      : badgeTone === 'emerald'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : 'bg-slate-100 text-slate-700 border-slate-200';

  return (
    <header className="sticky top-0 z-30 safe-top bg-white border-b border-slate-200 shrink-0 print:hidden">
      <div className="h-14 px-2.5 sm:px-5 flex items-center justify-between gap-2 sm:gap-3 min-w-0">
      <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 shrink-0"
            aria-label="Open navigation menu"
          >
            <Menu className="w-4 h-4" />
          </button>
        )}

        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
          {isSafeDataImageUrl(brandLogoUrl) ||
          (brandLogoUrl && brandLogoUrl.startsWith('/') && !brandLogoUrl.startsWith('//')) ? (
            <img
              src={brandLogoUrl}
              alt={`${brandTitle} logo`}
              className="w-8 h-8 rounded-lg object-contain border border-slate-200 bg-white shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                {currentModuleTitle}
              </span>
              {badgeText && (
                <span
                  className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-bold uppercase tracking-wide shrink-0 ${badgeClasses}`}
                >
                  {badgeText}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 truncate">
              {brandTitle}
              {brandSubtitle ? ` · ${brandSubtitle}` : ''}
            </p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {rightExtra}

        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center justify-center gap-1.5 w-9 sm:w-auto sm:px-2.5 h-9 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-60 disabled:cursor-not-allowed transition-colors shrink-0"
            title="Refresh"
            aria-label="Refresh"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 shrink-0 ${isRefreshing ? 'animate-spin text-blue-900' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        )}

        {showNotifications && onNotificationsClick && (
          <button
            type="button"
            onClick={onNotificationsClick}
            className="relative inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition-colors"
            title="Notifications"
            aria-label={
              unreadCount > 0
                ? `Notifications (${unreadCount} unread)`
                : 'Notifications'
            }
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span
                className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold leading-none flex items-center justify-center shadow-sm"
                data-testid="header-unread-badge"
              >
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>
        )}

        {onProfileClick ? (
          <button
            type="button"
            onClick={onProfileClick}
            className="hidden sm:flex items-center gap-2 pl-2 pr-3 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 transition-colors max-w-[230px]"
            title="Open My Profile"
          >
            <UserCircle2 className="w-5 h-5 text-slate-500 shrink-0" />
            <div className="text-left min-w-0 leading-tight">
              <div className="text-xs font-semibold text-slate-900 truncate">
                {safeName}
              </div>
              <div className="text-[10px] text-emerald-700 font-medium truncate">
                {roleLabel}
              </div>
            </div>
          </button>
        ) : (
          <div className="hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 max-w-[230px]">
            <UserCircle2 className="w-5 h-5 text-slate-500 shrink-0" />
            <div className="text-left min-w-0 leading-tight">
              <div className="text-xs font-semibold text-slate-900 truncate">
                {safeName}
              </div>
              <div className="text-[10px] text-emerald-700 font-medium truncate">
                {roleLabel}
              </div>
            </div>
          </div>
        )}

        {onProfileClick && (
          <button
            type="button"
            onClick={onProfileClick}
            className="sm:hidden inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            aria-label="Open My Profile"
          >
            <UserCircle2 className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:text-rose-700 hover:border-rose-200 hover:bg-rose-50 transition-colors"
          title="Sign Out"
          aria-label="Sign Out"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Sign Out</span>
        </button>
      </div>
      </div>
    </header>
  );
}
