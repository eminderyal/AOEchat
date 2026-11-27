import { useCallback, useEffect, useState } from "react";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import { ArrowLeft, Menu } from "lucide-react";
import { ChatRoomView } from "./components/ChatRoomView";
import { Sidebar } from "./components/Sidebar";
import { auth, googleProvider } from "./lib/firebase";
import {
  ensureUserProfile,
  subscribeToHostedRooms,
  subscribeToJoinedRoomRefs,
} from "./lib/firestoreRooms";
import type { ChatRoom, JoinedRoomRef } from "./types/voice";

const THEME_STORAGE_KEY = "cadence_studio_theme_v1";

export default function App() {
  const [initialRoomCode, setInitialRoomCode] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const roomParam = params.get("room");
      return roomParam && roomParam.trim()
        ? roomParam.trim().toUpperCase()
        : null;
    } catch {
      return null;
    }
  });
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === "dark";
    } catch {
      return false;
    }
  });

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [hostedRooms, setHostedRooms] = useState<ChatRoom[]>([]);
  const [joinedRefs, setJoinedRefs] = useState<JoinedRoomRef[]>([]);
  const [activeRoomCode, setActiveRoomCode] = useState<string | null>(null);
  const [activeRoom, setActiveRoom] = useState<ChatRoom | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  if (fatalError) {
    throw fatalError;
  }

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [isDark]);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  // Ensure user profile and subscribe to hosted & joined rooms when signed in
  useEffect(() => {
    if (!authReady || !user) {
      setHostedRooms([]);
      setJoinedRefs([]);
      setActiveRoomCode(null);
      setActiveRoom(null);
      return;
    }

    let unsubHosted: (() => void) | undefined;
    let unsubJoined: (() => void) | undefined;

    const init = async () => {
      try {
        await ensureUserProfile(user.uid, user.displayName || user.email);
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
        return;
      }

      try {
        unsubHosted = subscribeToHostedRooms(user.uid, setHostedRooms);
        unsubJoined = subscribeToJoinedRoomRefs(user.uid, setJoinedRefs);
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
    };

    void init();

    return () => {
      unsubHosted?.();
      unsubJoined?.();
    };
  }, [authReady, user]);

  const handleSignIn = useCallback(async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : "Google sign-in failed."
      );
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    try {
      await signOut(auth);
      setActiveRoomCode(null);
      setActiveRoom(null);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : "Failed to sign out."
      );
    }
  }, []);

  const handleClearInitialRoomCode = useCallback(() => {
    setInitialRoomCode(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("room");
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore history errors
    }
  }, []);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      <Sidebar
        hostedRooms={hostedRooms}
        joinedRefs={joinedRefs}
        activeRoomCode={activeRoomCode}
        isDark={isDark}
        isOpenMobile={isMobileSidebarOpen}
        user={user}
        authReady={authReady}
        isSigningIn={isSigningIn}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
        onSelectRoom={setActiveRoomCode}
        onToggleTheme={() => setIsDark((prev) => !prev)}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Open navigation"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 lg:hidden dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="font-medium text-slate-500 whitespace-nowrap dark:text-slate-400">
                Chat Rooms
              </span>
              {activeRoom && (
                <>
                  <span
                    className="text-slate-300 dark:text-slate-700"
                    aria-hidden="true"
                  >
                    /
                  </span>
                  <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                    {activeRoom.name}
                  </span>
                </>
              )}
            </div>
          </div>

          {activeRoomCode && (
            <button
              type="button"
              onClick={() => setActiveRoomCode(null)}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>All Rooms</span>
            </button>
          )}
        </header>

        {authError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-4 border-b border-red-200 bg-red-50 px-6 py-2 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
          >
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError(null)}
              className="font-medium underline hover:no-underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <ChatRoomView
          user={user}
          authReady={authReady}
          isSigningIn={isSigningIn}
          hostedRooms={hostedRooms}
          joinedRefs={joinedRefs}
          activeRoomCode={activeRoomCode}
          onSelectRoomCode={setActiveRoomCode}
          onActiveRoomChange={setActiveRoom}
          initialRoomCode={initialRoomCode}
          onClearInitialRoomCode={handleClearInitialRoomCode}
          onSignIn={handleSignIn}
          onFatalError={setFatalError}
        />
      </div>
    </div>
  );
}
