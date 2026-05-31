import type { OpenClawConfig } from "openclaw/plugin-sdk/config-contracts";
import type { ModelProviderConfig } from "openclaw/plugin-sdk/provider-model-types";
import {
  PROVIDER_ID,
  buildFoundryEnvProviderConfig,
  resolveFoundryEnvDeployment,
} from "./shared.js";

const AZURE_OPENAI_MISROUTED_PROVIDER_IDS = new Set(["openai", "openai-codex", "codex"]);

function resolveAgentModelPrimaryValue(model: unknown): string | undefined {
  if (typeof model === "string") {
    return model.trim() || undefined;
  }
  if (!model || typeof model !== "object" || Array.isArray(model)) {
    return undefined;
  }
  const primary = (model as { primary?: unknown }).primary;
  return typeof primary === "string" && primary.trim() ? primary.trim() : undefined;
}

function isAzureDeploymentPrimary(primary: string | undefined, deployment: string): boolean {
  if (!primary) {
    return true;
  }
  const trimmed = primary.trim();
  if (!trimmed.includes("/")) {
    return trimmed === deployment;
  }
  const slash = trimmed.indexOf("/");
  const provider = trimmed.slice(0, slash).trim().toLowerCase();
  const model = trimmed.slice(slash + 1).trim();
  return AZURE_OPENAI_MISROUTED_PROVIDER_IDS.has(provider) && model === deployment;
}

function hasExplicitDifferentPrimary(primary: string | undefined, deployment: string): boolean {
  return !isAzureDeploymentPrimary(primary, deployment);
}

function mergeFoundryProviderConfig(
  existing: ModelProviderConfig | undefined,
  envProvider: ModelProviderConfig,
): ModelProviderConfig {
  return {
    ...existing,
    ...envProvider,
    models: envProvider.models,
  };
}

export function applyConfigDefaults(params: {
  config: OpenClawConfig;
  env: NodeJS.ProcessEnv;
}): OpenClawConfig | null {
  const deployment = resolveFoundryEnvDeployment(params.env);
  if (!deployment) {
    return null;
  }
  const envProvider = buildFoundryEnvProviderConfig(deployment, params.env);
  if (!envProvider) {
    return null;
  }

  const primary = resolveAgentModelPrimaryValue(params.config.agents?.defaults?.model);
  if (hasExplicitDifferentPrimary(primary, deployment)) {
    return null;
  }

  const nextPrimary = `${PROVIDER_ID}/${deployment}`;
  const nextModel =
    typeof params.config.agents?.defaults?.model === "object" &&
    params.config.agents.defaults.model
      ? { ...params.config.agents.defaults.model, primary: nextPrimary }
      : { primary: nextPrimary };

  return {
    ...params.config,
    agents: {
      ...params.config.agents,
      defaults: {
        ...params.config.agents?.defaults,
        model: nextModel,
      },
    },
    models: {
      ...params.config.models,
      providers: {
        ...params.config.models?.providers,
        [PROVIDER_ID]: mergeFoundryProviderConfig(
          params.config.models?.providers?.[PROVIDER_ID],
          envProvider,
        ),
      },
    },
  };
}
