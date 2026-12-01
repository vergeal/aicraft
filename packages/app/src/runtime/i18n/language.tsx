/** @jsxImportSource react */
import { JSX, useEffect, useState, ReactNode } from "react";
import { Option, Schema, SchemaGetter } from "effect";
import { createSimpleContext } from "@aicraft/ui/context";
import { I18nProvider, type UiI18n, pluralCategory, resolveTemplate, type UiI18nPluralLookupKey, type UiI18nPluralKey, type UiPluralCategory } from "@aicraft/ui/context/i18n";
import { useStore } from "@aicraft/ui/state/react";
import { Persist, usePersisted } from "@/runtime/persistence/storage";
import { Persistence } from "@/runtime/persistence/schema";
import en from "@/runtime/i18n/en";
import { dict } from "@aicraft/ui/i18n/en";
import { createDesktopNativeBundle, detectDesktopNativeLocale, DESKTOP_NATIVE_ENGLISH, DESKTOP_NATIVE_LABELS, DESKTOP_NATIVE_LOCALES, DESKTOP_NATIVE_LOCALE_TAGS, type DesktopNativeBundle, type DesktopNativeLocale } from "@/runtime/i18n/desktop-native";

export type Locale = DesktopNativeLocale;

export type Direction = "ltr" | "rtl";

const RTL_LOCALES: ReadonlySet<Locale> = new Set(["ar", "he", "ur", "pa", "fa", "dv"]);

function localeDirection(locale: Locale): Direction {
  return RTL_LOCALES.has(locale) ? "rtl" : "ltr";
}

type RawDictionary = typeof en & typeof dict;

type Dictionary = RawDictionary;

type AppI18nKey = Extract<keyof typeof en, string>;

type AppI18nPluralKey = { [Key in AppI18nKey]: Key extends `${infer Base}.other` ? (`${Base}.one` extends AppI18nKey ? Base : never) : never }[AppI18nKey];

type PluralKey = AppI18nPluralKey | UiI18nPluralKey;

type AppI18nPluralLookupKey = `${AppI18nPluralKey}.${UiPluralCategory}`;

type TranslationKey<Key extends Extract<keyof Dictionary, string>> = Key extends AppI18nPluralLookupKey | UiI18nPluralLookupKey ? never : Key;

type Source = {
  dict: Record<string, string>;
};

export function richTemplateParts<Value>(template: string, params: Record<string, Value>) {
  return template.split(/({{\s*[^}]+?\s*}})/g).filter(Boolean).map(part => {
    const match = part.match(/^{{\s*([^}]+?)\s*}}$/);

    if (!match) return part;

    return params[match[1]] ?? "";
  });
}

export function localizedListParts<Value>(locale: string, items: readonly Value[]) {
  return new Intl.ListFormat(locale, {
    style: "long",
    type: "conjunction"
  }).formatToParts(items.map((_, index) => String(index))).map(part => part.type === "element" ? items[Number(part.value)] : part.value);
}

function cookie(locale: Locale) {
  return `oc_locale=${encodeURIComponent(locale)}; Path=/; Max-Age=31536000; SameSite=Lax`;
}

const LOCALES: readonly Locale[] = DESKTOP_NATIVE_LOCALES;

const LocaleSchema = Schema.Literals(DESKTOP_NATIVE_LOCALES);

const StoredLocaleSchema = Schema.Struct({
  locale: Schema.String.pipe(Schema.decodeTo(LocaleSchema, {
    decode: SchemaGetter.transform(normalizeLocale),
    encode: SchemaGetter.transform(locale => locale)
  }))
});

const INTL = DESKTOP_NATIVE_LOCALE_TAGS;

const base: Dictionary = {
  ...en,
  ...dict
};

const dicts = new Map<Locale, Dictionary>([["en", base]]);

const merge = (app: Promise<Source>, ui: Promise<Source>) =>
// SAFETY: a locale module exports a flat string map for the keys of the English dictionaries (`language.test.ts`).
Promise.all([app, ui]).then(([a, b]) => ({
  ...base,
  ...a.dict,
  ...b.dict
}) as Dictionary);

const loaders: Record<Exclude<Locale, "en">, () => Promise<Dictionary>> = {
  zh: () => merge(import("@/runtime/i18n/zh"), import("@aicraft/ui/i18n/zh")),
  zht: () => merge(import("@/runtime/i18n/zht"), import("@aicraft/ui/i18n/zht")),
  ko: () => merge(import("@/runtime/i18n/ko"), import("@aicraft/ui/i18n/ko")),
  de: () => merge(import("@/runtime/i18n/de"), import("@aicraft/ui/i18n/de")),
  es: () => merge(import("@/runtime/i18n/es"), import("@aicraft/ui/i18n/es")),
  fr: () => merge(import("@/runtime/i18n/fr"), import("@aicraft/ui/i18n/fr")),
  da: () => merge(import("@/runtime/i18n/da"), import("@aicraft/ui/i18n/da")),
  ja: () => merge(import("@/runtime/i18n/ja"), import("@aicraft/ui/i18n/ja")),
  pl: () => merge(import("@/runtime/i18n/pl"), import("@aicraft/ui/i18n/pl")),
  ru: () => merge(import("@/runtime/i18n/ru"), import("@aicraft/ui/i18n/ru")),
  uk: () => merge(import("@/runtime/i18n/uk"), import("@aicraft/ui/i18n/uk")),
  ar: () => merge(import("@/runtime/i18n/ar"), import("@aicraft/ui/i18n/ar")),
  he: () => merge(import("@/runtime/i18n/he"), import("@aicraft/ui/i18n/he")),
  no: () => merge(import("@/runtime/i18n/no"), import("@aicraft/ui/i18n/no")),
  br: () => merge(import("@/runtime/i18n/br"), import("@aicraft/ui/i18n/br")),
  th: () => merge(import("@/runtime/i18n/th"), import("@aicraft/ui/i18n/th")),
  bs: () => merge(import("@/runtime/i18n/bs"), import("@aicraft/ui/i18n/bs")),
  tr: () => merge(import("@/runtime/i18n/tr"), import("@aicraft/ui/i18n/tr")),
  hi: () => merge(import("@/runtime/i18n/hi"), import("@aicraft/ui/i18n/hi")),
  nl: () => merge(import("@/runtime/i18n/nl"), import("@aicraft/ui/i18n/nl")),
  id: () => merge(import("@/runtime/i18n/id"), import("@aicraft/ui/i18n/id")),
  vi: () => merge(import("@/runtime/i18n/vi"), import("@aicraft/ui/i18n/vi")),
  it: () => merge(import("@/runtime/i18n/it"), import("@aicraft/ui/i18n/it")),
  ur: () => merge(import("@/runtime/i18n/ur"), import("@aicraft/ui/i18n/ur")),
  pa: () => merge(import("@/runtime/i18n/pa"), import("@aicraft/ui/i18n/pa")),
  az: () => merge(import("@/runtime/i18n/az"), import("@aicraft/ui/i18n/az")),
  fi: () => merge(import("@/runtime/i18n/fi"), import("@aicraft/ui/i18n/fi")),
  sv: () => merge(import("@/runtime/i18n/sv"), import("@aicraft/ui/i18n/sv")),
  am: () => merge(import("@/runtime/i18n/am"), import("@aicraft/ui/i18n/am")),
  bg: () => merge(import("@/runtime/i18n/bg"), import("@aicraft/ui/i18n/bg")),
  bn: () => merge(import("@/runtime/i18n/bn"), import("@aicraft/ui/i18n/bn")),
  ca: () => merge(import("@/runtime/i18n/ca"), import("@aicraft/ui/i18n/ca")),
  cs: () => merge(import("@/runtime/i18n/cs"), import("@aicraft/ui/i18n/cs")),
  dv: () => merge(import("@/runtime/i18n/dv"), import("@aicraft/ui/i18n/dv")),
  dz: () => merge(import("@/runtime/i18n/dz"), import("@aicraft/ui/i18n/dz")),
  el: () => merge(import("@/runtime/i18n/el"), import("@aicraft/ui/i18n/el")),
  et: () => merge(import("@/runtime/i18n/et"), import("@aicraft/ui/i18n/et")),
  fa: () => merge(import("@/runtime/i18n/fa"), import("@aicraft/ui/i18n/fa")),
  fo: () => merge(import("@/runtime/i18n/fo"), import("@aicraft/ui/i18n/fo")),
  hr: () => merge(import("@/runtime/i18n/hr"), import("@aicraft/ui/i18n/hr")),
  hu: () => merge(import("@/runtime/i18n/hu"), import("@aicraft/ui/i18n/hu")),
  hy: () => merge(import("@/runtime/i18n/hy"), import("@aicraft/ui/i18n/hy")),
  is: () => merge(import("@/runtime/i18n/is"), import("@aicraft/ui/i18n/is")),
  ka: () => merge(import("@/runtime/i18n/ka"), import("@aicraft/ui/i18n/ka")),
  km: () => merge(import("@/runtime/i18n/km"), import("@aicraft/ui/i18n/km")),
  lo: () => merge(import("@/runtime/i18n/lo"), import("@aicraft/ui/i18n/lo")),
  lt: () => merge(import("@/runtime/i18n/lt"), import("@aicraft/ui/i18n/lt")),
  lv: () => merge(import("@/runtime/i18n/lv"), import("@aicraft/ui/i18n/lv")),
  mk: () => merge(import("@/runtime/i18n/mk"), import("@aicraft/ui/i18n/mk")),
  mn: () => merge(import("@/runtime/i18n/mn"), import("@aicraft/ui/i18n/mn")),
  ms: () => merge(import("@/runtime/i18n/ms"), import("@aicraft/ui/i18n/ms")),
  my: () => merge(import("@/runtime/i18n/my"), import("@aicraft/ui/i18n/my")),
  ne: () => merge(import("@/runtime/i18n/ne"), import("@aicraft/ui/i18n/ne")),
  ro: () => merge(import("@/runtime/i18n/ro"), import("@aicraft/ui/i18n/ro")),
  si: () => merge(import("@/runtime/i18n/si"), import("@aicraft/ui/i18n/si")),
  sk: () => merge(import("@/runtime/i18n/sk"), import("@aicraft/ui/i18n/sk")),
  sl: () => merge(import("@/runtime/i18n/sl"), import("@aicraft/ui/i18n/sl")),
  sq: () => merge(import("@/runtime/i18n/sq"), import("@aicraft/ui/i18n/sq")),
  sr: () => merge(import("@/runtime/i18n/sr"), import("@aicraft/ui/i18n/sr")),
  tg: () => merge(import("@/runtime/i18n/tg"), import("@aicraft/ui/i18n/tg")),
  tk: () => merge(import("@/runtime/i18n/tk"), import("@aicraft/ui/i18n/tk")),
  uz: () => merge(import("@/runtime/i18n/uz"), import("@aicraft/ui/i18n/uz"))
};

function loadDict(locale: Locale) {
  const hit = dicts.get(locale);

  if (hit) return Promise.resolve(hit);

  if (locale === "en") return Promise.resolve(base);
  const load = loaders[locale];

  return load().then((next: Dictionary) => {
    dicts.set(locale, next);

    return next;
  });
}

export function loadLocaleDict(locale: Locale) {
  return loadDict(locale).then(() => undefined);
}

function detectLocale(): Locale {
  // Chinese is the product's first language: with no stored choice the UI starts in Simplified
  // Chinese, and only a system that explicitly asks for Traditional Chinese overrides it.
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- probing for a browser global
  if (typeof navigator !== "object") return "zh";
  const languages = navigator.languages?.length ? navigator.languages : [navigator.language];

  return detectDesktopNativeLocale(languages) === "zht" ? "zht" : "zh";
}

export function normalizeLocale(value: string): Locale {
  return Option.getOrElse(Schema.decodeUnknownOption(LocaleSchema)(value), () => "en");
}

export const languageSchema = Persistence.struct({
  locale: StoredLocaleSchema.fields.locale
});

function readStoredLocale() {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- probing for a browser global
  if (typeof localStorage !== "object") return;

  try {
    const raw = localStorage.getItem("aicraft.global.dat:language");

    if (!raw) return;
    const next = Schema.decodeUnknownOption(Schema.fromJsonString(StoredLocaleSchema))(raw);

    if (Option.isNone(next)) return;

    return next.value.locale;
  } catch {
    return;
  }
}

const warm = readStoredLocale() ?? detectLocale();

const initialLocale = warm === "en" ? Promise.resolve(warm) : loadDict(warm).then(() => warm, () => "en" as const);

export function loadInitialLocale() {
  return initialLocale;
}

export const {
  use: useLanguage,
  provider: LanguageProvider
} = createSimpleContext({
  name: "Language",
  gate: false,
  init: (props: {
    locale?: Locale;
    onNativeTranslations?: (bundle: DesktopNativeBundle) => void;
  }) => {
    const initial = props.locale ?? readStoredLocale() ?? detectLocale();

    const [store, setStore, _, ready] = usePersisted(Persist.global("language"), languageSchema, {
      locale: initial
    });

    // The live view never subscribes, so the stored locale has to be read through `useStore`: a pick made in
    // Settings must re-render the provider (and every consumer) instead of waiting for the next reload.
    const locale = useStore(store, (state) => state.locale);
    const intl = INTL[locale];

    // The document direction the user picked, when it differs from the locale's own.
    const [directionOverride, setDirectionOverride] = useState<Direction | undefined>(undefined);
    const direction = directionOverride ?? localeDirection(locale);

    // A menu library derives its reading direction from a locale rather than taking an
    // override, so an override is expressed as the locale that carries that direction.
    const layoutLocale = directionOverride === undefined ? intl : directionOverride === "rtl" ? "ar" : "en";

    // The dictionary the UI paints with, and the locale it was loaded for. Storing the locale beside it keeps
    // `loading` a fact about which language is on screen. Comparing the dictionary object against `dicts` by
    // identity went stale the moment a concurrent `loadDict` replaced the map's entry with its own merge, which
    // left `t` on the painted dictionary while `plural` and `rich` fell back to English for good.
    const [translation, setTranslation] = useState<{ locale: Locale; dictionary: Dictionary }>(() => ({
      locale,
      dictionary: dicts.get(locale) ?? base
    }));

    const dictionary = translation.dictionary;
    const loading = translation.locale !== locale;
    useEffect(() => {
      const settle = (next: Dictionary) => setTranslation(current => current.locale === locale && current.dictionary === next ? current : {
        locale,
        dictionary: next
      });

      const cached = dicts.get(locale);

      if (cached) {
        settle(cached);

        return;
      }

      if (locale === "en") {
        settle(base);

        return;
      }

      let cancelled = false;
      void loadDict(locale).then((next) => {
        if (!cancelled) settle(next);
      });

      return () => {
        cancelled = true;
      };
    }, [locale]);

    // `Dictionary` is typed wide enough to accept any string, so a missing key is only visible at runtime. Fall back to
    // the English base, then to the key itself, rather than handing `resolveTemplate` an undefined template (which
    // blanks the page when a call passes parameters).
    const t = <Key extends Extract<keyof Dictionary, string>,>(
      key: TranslationKey<Key>,
      params?: Record<string, string | number | boolean>,
    ) =>
      resolveTemplate(
        Object.hasOwn(dictionary, key) ? dictionary[key] : Object.hasOwn(base, key) ? base[key] : key,
        params,
      );

    const pluralForm = (key: PluralKey, category: UiPluralCategory, params?: Record<string, string | number | boolean>) => {
      // SAFETY: every dictionary value is a string (`language.test.ts`).
      const current = (loading ? base : dictionary) as Record<string, string>;
      const candidate = `${key}.${category}`;
      const fallback = `${key}.other`;

      return resolveTemplate(current[candidate] ?? current[fallback] ?? fallback, params);
    };

    const plural = (key: PluralKey, count: number, params?: Record<string, string | number | boolean>) => pluralForm(key, pluralCategory(intl, count), {
      ...params,
      count
    });

    // "2 subagents · 1 shell", or one group alone, as the iOS app's background-work capsule reads.
    const activitySummary = (counts: {
      subagents: number;
      shells: number;
    }) => {
      const subagents = counts.subagents ? plural("session.activity.subagents", counts.subagents) : undefined;
      const shells = counts.shells ? plural("session.activity.shells", counts.shells) : undefined;

      if (subagents && shells) return t("session.activity.summary", {
        subagents,
        shells
      });

      return subagents ?? shells ?? "";
    };

    const tDynamic = <Key extends Extract<keyof Dictionary, string>,>(key: TranslationKey<Key>, source: string, params?: Record<string, string | number | boolean>) => intl.toLowerCase().split("-")[0] === "en" ? resolveTemplate(source, params) : t(key, params);

    const rich = <Key extends Extract<keyof Dictionary, string>,>(key: TranslationKey<Key>, params: Record<string, ReactNode>) => {
      // SAFETY: every dictionary value is a string (`language.test.ts`).
      const current = (loading ? base : dictionary) as Record<string, string>;

      return richTemplateParts(current[key] ?? key, params);
    };

    const activitySummaryRich = (counts: {
      subagents: number;
      shells: number;
    }, render: (label: string) => JSX.Element) => {
      if (!counts.subagents || !counts.shells) return render(activitySummary(counts));

      return rich("session.activity.summary", {
        subagents: render(activitySummary({
          subagents: counts.subagents,
          shells: 0
        })),
        shells: render(activitySummary({
          subagents: 0,
          shells: counts.shells
        }))
      });
    };

    const list = (items: readonly ReactNode[]) => localizedListParts(intl, items);
    const label = (value: Locale) => DESKTOP_NATIVE_LABELS[value];
    useEffect(() => {
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- probing for a browser global
      if (typeof document !== "object") return;
      const value = locale;
      document.documentElement.lang = intl;
      document.documentElement.dir = direction;
      document.cookie = cookie(value);
    }, [locale, intl, direction]);
    useEffect(() => {
      if (!props.onNativeTranslations || loading) return;
      props.onNativeTranslations(
        createDesktopNativeBundle(locale, (key) => dictionary[key] ?? DESKTOP_NATIVE_ENGLISH[key]),
      );
    }, [locale, dictionary, loading, props.onNativeTranslations]);

    return {
      ready,
      locale,
      intl,
      direction,
      layoutLocale,
      locales: LOCALES,
      label,
      t,
      tDynamic,
      plural,
      pluralForm,
      activitySummary,
      activitySummaryRich,
      rich,
      list,
      setLocale(next: Locale) {
        setStore("locale", normalizeLocale(next));
      },
      setDirection(next: Direction) {
        setDirectionOverride(next === localeDirection(locale) ? undefined : next);
      }
    };
  }
});

export function UiI18nBridge(props: {
  children?: ReactNode;
}) {
  const language = useLanguage();

  // The UI package's i18n contract takes accessors, so the bridge hands it reads of
  // the values this provider already holds.
  return <I18nProvider value={{
    locale: () => language.intl,
    layoutLocale: () => language.layoutLocale,
    // SAFETY: `t` accepts the UI keys, which are a subset of the app dictionary.
    t: language.t as UiI18n["t"],
    plural: language.plural,
    pluralForm: language.pluralForm
  }}>
      {props.children}
    </I18nProvider>;
}