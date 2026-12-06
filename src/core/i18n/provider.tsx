"use client";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { Locale, MessageLocale } from "./locale";
import { localeOf, messageLocale } from "./locale";
import {
  resolveMessage,
  translate,
  type CustomTranslations,
  type MessageScope,
} from "./messages";
import {
  activeLanguage,
  initialCatalog,
  type LanguageCatalog,
} from "./catalog";

const CatalogContext = createContext<LanguageCatalog>(initialCatalog);
export const LanguageCatalogProvider = CatalogContext.Provider;
export function useLanguageCatalog() {
  return useContext(CatalogContext);
}

const LocaleContext = createContext<{
  locale: Locale;
  uiLocale: MessageLocale;
  preferred: Locale;
  scope: MessageScope;
  translations: CustomTranslations;
  change: (locale: Locale, uiLocale?: MessageLocale) => void;
}>({
  locale: "zh-CN",
  uiLocale: "zh-CN",
  preferred: "zh-CN",
  scope: "public",
  translations: {},
  change: () => {},
});
export function LocaleProvider({
  initial,
  privateUI,
  initialUI,
  catalog = initialCatalog,
  translations = {},
  children,
}: {
  initial: Locale;
  privateUI: boolean;
  initialUI?: MessageLocale;
  catalog?: LanguageCatalog;
  translations?: CustomTranslations;
  children: ReactNode;
}) {
  const [locale, setLocale] = useState(initial);
  const [uiLocale, setUI] = useState(initialUI ?? messageLocale(initial));
  const sessionPreference = useRef<Locale | null>(null);
  // Public SSR follows the URL; cookie preferences are restored after hydration.
  const cookieName = privateUI
    ? "everunfold-admin-locale"
    : "everunfold-locale";
  const preferred = useSyncExternalStore(
    subscribeLocale,
    () => sessionPreference.current ?? readLocaleCookie(cookieName) ?? initial,
    () => initial,
  );
  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dataset.uiLocale = uiLocale;
  }, [locale, uiLocale]);
  return (
    <LanguageCatalogProvider value={catalog}>
      <LocaleContext
        value={{
          locale,
          uiLocale,
          preferred,
          scope: privateUI ? "admin" : "public",
          translations,
          change: (value, fallback) => {
            if (privateUI) {
              setLocale(value);
              setUI(fallback ?? messageLocale(value));
              writeLocaleCookie(
                "everunfold-admin-ui",
                fallback ?? messageLocale(value),
              );
            }
            writeLocaleCookie(cookieName, value);
            // Opaque frames and restrictive browser settings can discard a write.
            sessionPreference.current =
              readLocaleCookie(cookieName) === value ? null : value;
            window.dispatchEvent(new Event("everunfold-locale-change"));
          },
        }}
      >
        {children}
      </LocaleContext>
    </LanguageCatalogProvider>
  );
}
export function useLocale() {
  return useContext(LocaleContext);
}

/** Code-owned pages adapt to the reader without creating a separate authored translation. */
export function useRegisteredPageLocale() {
  const { locale, preferred } = useLocale();
  const catalog = useLanguageCatalog();
  const language = activeLanguage(catalog, preferred || locale);
  return { locale: language.code, uiLocale: language.ui_locale };
}

export function RegisteredPageLocale({ children }: { children: ReactNode }) {
  const context = useLocale();
  const language = useRegisteredPageLocale();
  return (
    <LocaleContext value={{ ...context, ...language }}>
      {children}
    </LocaleContext>
  );
}
function readLocaleCookie(name: string) {
  try {
    const value = document.cookie
      .split(";")
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith(name + "="));
    return value ? localeOf(value.slice(name.length + 1)) : null;
  } catch {
    return null;
  }
}

function writeLocaleCookie(name: string, value: Locale) {
  try {
    document.cookie = `${name}=${localeOf(value)}; Path=/; Max-Age=31536000; SameSite=Lax`;
  } catch {
    // The current document can still update its language without persistence.
  }
}

function subscribeLocale(listener: () => void) {
  window.addEventListener("everunfold-locale-change", listener);
  window.addEventListener("focus", listener);
  return () => {
    window.removeEventListener("everunfold-locale-change", listener);
    window.removeEventListener("focus", listener);
  };
}
export function UiText({
  text,
  values,
  as: Element,
}: {
  text: string;
  as?: "p";
  values?: Record<string, string | number>;
}) {
  const { locale, uiLocale, scope, translations } = useLocale();
  const message = resolveMessage(
    text,
    uiLocale,
    values,
    translations,
    scope,
    locale,
  );
  return Element ? (
    <Element lang={message.locale}>{message.text}</Element>
  ) : (
    message.text
  );
}
export function useT() {
  const { locale, uiLocale, scope, translations } = useLocale();
  return (text: string, values?: Record<string, string | number>) =>
    translate(text, uiLocale, values, translations, scope, locale);
}
