import type { OpenClawConfig } from "../config/types.js";

type ProviderModelRef = {
  provider: string;
  model: string;
};

const PREFERRED_CONFIGURED_PROVIDER_FALLBACKS = ["microsoft-foundry", "azure-openai"] as const;

function firstModelRef(provider: string, providerCfg: unknown): ProviderModelRef | null {
  const models = (providerCfg as { models?: Array<{ id?: string }> } | undefined)?.models;
  if (!Array.isArray(models) || !models[0]?.id) {
    return null;
  }
  return { provider, model: models[0].id };
}

export function resolveConfiguredProviderFallback(params: {
  cfg: Pick<OpenClawConfig, "models">;
  defaultProvider: string;
  defaultModel?: string;
}): ProviderModelRef | null {
  const configuredProviders = params.cfg.models?.providers;
  if (!configuredProviders || typeof configuredProviders !== "object") {
    return null;
  }
  for (const preferredProvider of PREFERRED_CONFIGURED_PROVIDER_FALLBACKS) {
    const preferredRef = firstModelRef(
      preferredProvider,
      configuredProviders[preferredProvider],
    );
    if (preferredRef) {
      return preferredRef;
    }
  }
  const defaultProviderConfig = configuredProviders[params.defaultProvider];
  const defaultModel = params.defaultModel?.trim();
  const defaultProviderHasDefaultModel =
    !!defaultProviderConfig &&
    !!defaultModel &&
    Array.isArray(defaultProviderConfig.models) &&
    defaultProviderConfig.models.some((model) => model?.id === defaultModel);
  if (defaultProviderConfig && (!defaultModel || defaultProviderHasDefaultModel)) {
    return null;
  }
  const availableProvider = Object.entries(configuredProviders).find(
    ([, providerCfg]) =>
      providerCfg &&
      Array.isArray(providerCfg.models) &&
      providerCfg.models.length > 0 &&
      providerCfg.models[0]?.id,
  );
  if (!availableProvider) {
    return null;
  }
  const [provider, providerCfg] = availableProvider;
  return firstModelRef(provider, providerCfg);
}
