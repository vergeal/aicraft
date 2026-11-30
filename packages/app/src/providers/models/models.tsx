import { mutate } from "@aicraft/ui/state";
/** @jsxImportSource react */
import { useMemo } from "react";
import { Accessor } from "@aicraft/ui/react";
import { useStore } from "@aicraft/ui/state/react";
import { createSimpleContext } from "@aicraft/ui/context";
import { useProviders } from "@/providers/catalog/providers";
import { useGlobal } from "@/runtime/server/runtime";
type ModelKey = {
  providerID: string;
  modelID: string;
};
type Visibility = "show" | "hide";
const RECENT_LIMIT = 5;

// luxon's diffNow().as("months") used an average month; keep the same window.
const sixMonths = 6 * 30.436875 * 24 * 60 * 60 * 1000;
function modelKey(model: ModelKey) {
  return `${model.providerID}:${model.modelID}`;
}
export const isFreeModel = (model: {
  provider: {
    id: string;
  };
  cost?: {
    input: number;
  };
}) => model.provider.id === "opencode" && (!model.cost || model.cost.input === 0);

// The newest release of each family per provider. A free model shares its family and release date with its paid twin,
// so the two are grouped apart. A tie keeps the first model listed.
export function latestModels<T extends {
  id: string;
  provider: {
    id: string;
  };
  family?: string;
  release_date: string;
}>(models: T[]) {
  return [...Map.groupBy(models, x => x.provider.id).values()].flatMap(provider => [...Map.groupBy(provider, x => `${x.family}:${isFreeModel(x)}`).values()].map(group => {
    const first = group.reduce((best, x) => x.release_date > best.release_date ? x : best);
    return {
      modelID: first.id,
      providerID: first.provider.id
    };
  }));
}
export function uniqueModels(models: ModelKey[]) {
  const seen = new Set<string>();
  return models.filter(model => {
    const key = modelKey(model);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
const createModelsController = (directory: Accessor<string | undefined>) => {
  const providers = useProviders(() => directory());
  const models = useGlobal().models;
  const store = models.store;
  // Read during render: the provider catalog arrives after mount, so a memo froze the empty list and the picker
  // never listed a model.
  const available = providers.connected().flatMap(p => Object.values(p.models).map(m => ({
    ...m,
    provider: p
  })));

  // Release dates as epoch ms; an unparseable date is NaN and never counts as recent.
  const release = useMemo(() => new Map(available.map(model => [modelKey({
    providerID: model.provider.id,
    modelID: model.id
  }), Date.parse(model.release_date)] as const)), [available]);
  const latest = useMemo(() => latestModels(available.filter(x => {
    const released = release.get(modelKey({
      providerID: x.provider.id,
      modelID: x.id
    })) ?? NaN;
    return Math.abs(Date.now() - released) < sixMonths;
  })), [available, release]);
  const latestSet = useMemo(() => new Set(latest.map(x => modelKey(x))), [latest]);

  // AI Craft's free models (Big Pickle) stay on offer long after release, so they are listed regardless of age or a
  // newer free model in the same family.
  const freeSet = useMemo(() => new Set(available.filter(isFreeModel).map(x => modelKey({
    providerID: x.provider.id,
    modelID: x.id
  }))), [available]);
  // Read during render: visibility is written through `mutate`, and the subscription is what re-renders this
  // provider so a toggle reaches the lists; a memo kept the first (empty) map and every model stayed at its default.
  const user = useStore(store, state => state.user);
  const visibility = (() => {
    const map = new Map<string, Visibility>();
    for (const item of user) map.set(`${item.providerID}:${item.modelID}`, item.visibility);
    return map;
  })();
  const list = useMemo(() => available.map(m => ({
    ...m,
    name: m.name.replace("(latest)", "").trim(),
    latest: m.name.includes("(latest)")
  })), [available]);
  const find = (key: ModelKey) => list.find(m => m.id === key.modelID && m.provider.id === key.providerID);
  function update(model: ModelKey, state: Visibility) {
    const index = store.user.findIndex(x => x.modelID === model.modelID && x.providerID === model.providerID);
    if (index >= 0) {
      mutate(store, d => {
        d.user[index] = { ...d.user[index], visibility: state };
      });
      return;
    }
    mutate(store, d => {
      d.user.push({
        ...model,
        visibility: state
      });
    });
  }
  const visible = (model: ModelKey) => {
    const key = modelKey(model);
    const state = visibility.get(key);
    if (state === "hide") return false;
    if (state === "show") return true;
    if (latestSet.has(key) || freeSet.has(key)) return true;

    // Models without a parseable release date stay visible.
    return !Number.isFinite(release.get(key) ?? NaN);
  };
  const setVisibility = (model: ModelKey, state: boolean) => {
    update(model, state ? "show" : "hide");
  };
  const push = (model: ModelKey) => {
    const uniq = uniqueModels([model, ...store.recent]);
    if (uniq.length > RECENT_LIMIT) uniq.pop();
    mutate(store, d => {
      d.recent = uniq;
    });
  };

  // Newest favorite first, as in the TUI.
  const toggleFavorite = (model: ModelKey) => {
    const key = modelKey(model);
    const rest = store.favorite.filter(item => modelKey(item) !== key);
    mutate(store, d => {
      d.favorite = rest.length === store.favorite.length ? [{
        providerID: model.providerID,
        modelID: model.modelID
      }, ...rest] : rest;
    });
  };
  const variantKey = (model: ModelKey) => `${model.providerID}/${model.modelID}`;
  const getVariant = (model: ModelKey) => store.variant?.[variantKey(model)];
  const setVariant = (model: ModelKey, value: string | undefined) => {
    const key = variantKey(model);
    if (!store.variant) {
      mutate(store, d => {
        d.variant = {
          [key]: value ?? "default"
        };
      });
      return;
    }
    mutate(store, d => {
      d.variant[key] = value ?? "default";
    });
  };
  return {
    ready: models.ready,
    list,
    find,
    visible,
    setVisibility,
    recent: {
      list: models.recent,
      push
    },
    favorite: {
      list: models.favorite,
      toggle: toggleFavorite
    },
    variant: {
      get: getVariant,
      set: setVariant
    }
  };
};
export const {
  use: useModels,
  provider: ModelsProvider
} = createSimpleContext({
  name: "Models",
  gate: false,
  init: (props: {
    directory?: string;
  } = {}) => {
    return createModelsController(() => props.directory);
  }
});