import { useState } from "react";
import type { User } from "firebase/auth";
import {
  AudioLines,
  Cloud,
  LogIn,
  LogOut,
  Mic,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import type { VoiceSessionRecord } from "../types/voice";
import { formatDuration, formatRelativeDate } from "../lib/audio";

export type StudioView = "studio" | "voices";

interface SidebarProps {
  sessions: VoiceSessionRecord[];
  activeSessionId: string;
  activeView: StudioView;
  isDark: boolean;
  isOpenMobile: boolean;
  user: User | null;
  authReady: boolean;
  isSigningIn: boolean;
  onCloseMobile: () => void;
  onSelectView: (view: StudioView) => void;
  onSelectSession: (id: string) => void;
  onCreateSession: () => void;
  onDeleteSession: (id: string) => void;
  onToggleTheme: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function Sidebar({
  sessions,
  activeSessionId,
  activeView,
  isDark,
  isOpenMobile,
  user,
  authReady,
  isSigningIn,
  onCloseMobile,
  onSelectView,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
  onToggleTheme,
  onSignIn,
  onSignOut,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState("");

  const filteredSessions = sessions.filter((session) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      session.title.toLowerCase().includes(q) ||
      session.personaName.toLowerCase().includes(q) ||
      session.voiceName.toLowerCase().includes(q)
    );
  });

  const sidebarBody = (
    <div className="flex h-full w-[264px] flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
        <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap dark:text-slate-100">
          Cadence
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="p-3">
        <button
          type="button"
          onClick={() => {
            onCreateSession();
            onSelectView("studio");
            onCloseMobile();
          }}
          className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Voice Session</span>
        </button>

        <nav className="mt-3 space-y-1" aria-label="Workspace sections">
          <button
            type="button"
            onClick={() => {
              onSelectView("studio");
              onCloseMobile();
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              activeView === "studio"
                ? "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
            }`}
          >
            <Mic className="h-3.5 w-3.5 shrink-0" />
            <span>Voice Studio</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectView("voices");
              onCloseMobile();
            }}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
              activeView === "voices"
                ? "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                : "text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
            }`}
          >
            <AudioLines className="h-3.5 w-3.5 shrink-0" />
            <span>Voice Library</span>
          </button>
        </nav>
      </div>

      <div className="border-t border-slate-200 px-3 pt-3 dark:border-slate-800">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter sessions..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
        </div>
      </div>

      <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <div className="flex items-center justify-between px-1.5 py-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
          <span>{user ? "Cloud Sessions" : "Local Sessions"}</span>
          {user && (
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <Cloud className="h-3 w-3" />
              <span>Synced</span>
            </span>
          )}
        </div>

        {filteredSessions.length === 0 ? (
          <p className="px-2 py-4 text-xs text-slate-500 dark:text-slate-400">
            No matching sessions.
          </p>
        ) : (
          <div className="space-y-1">
            {filteredSessions.map((session) => {
              const isSelected =
                session.id === activeSessionId && activeView === "studio";
              return (
                <div
                  key={session.id}
                  className={`group flex items-start justify-between gap-2 rounded-lg px-2.5 py-2 transition-colors ${
                    isSelected
                      ? "bg-blue-50/80 text-slate-900 dark:bg-blue-950/40 dark:text-slate-100"
                      : "text-slate-700 hover:bg-slate-100/70 dark:text-slate-300 dark:hover:bg-slate-800/60"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSession(session.id);
                      onSelectView("studio");
                      onCloseMobile();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-xs font-medium">
                      {session.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{session.voiceName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">
                        {formatDuration(session.durationSeconds)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeDate(session.updatedAt)}</span>
                    </div>
                  </button>

                  {sessions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteSession(session.id)}
                      aria-label={`Delete ${session.title}`}
                      className="mt-0.5 shrink-0 rounded p-1 text-slate-400 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-slate-200 hover:text-red-600 focus:opacity-100 dark:hover:bg-slate-700 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
        <div className="p-3">
          {!authReady ? (
            <div className="px-3 py-2 text-xs text-slate-400 dark:text-slate-500">
              Checking account...
            </div>
          ) : user ? (
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex min-w-0 items-center gap-2.5">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || "Account avatar"}
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {(user.displayName || user.email || "U")
                      .charAt(0)
                      .toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">
                    {user.displayName || "Google Account"}
                  </div>
                  <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {user.email}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onSignOut}
                title="Sign out"
                aria-label="Sign out"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isSigningIn}
              onClick={onSignIn}
              className="flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{isSigningIn ? "Signing in..." : "Sign in to sync"}</span>
            </button>
          )}
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <span>{isDark ? "Light Studio" : "Dark Booth"}</span>
            {isDark ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div className="hidden h-full shrink-0 lg:block">{sidebarBody}</div>
      {isOpenMobile && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-50 h-full">{sidebarBody}</div>
        </div>
      )}
    </>
  );
}
